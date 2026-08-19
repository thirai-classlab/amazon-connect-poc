// @ts-nocheck
/**
 * demo-data-api Lambda: デモページ(公開・Vercel)向けの SF ライブ読み取り公開 API。
 *
 * API Gateway HTTP API v2(GET /data/{domain})の統合ターゲット。
 * connect-poc org を固定ホワイトリスト SOQL で read-only 照会し、スナップショットと同一の
 * マスク(mask.mjs)を通した非 PII JSON だけを返す。完全ノーキャッシュ(cache-control: no-store)。
 *
 * セキュリティ大原則:
 *   - 返すのはマスク済み・非 PII のみ(builder は snapshot と共有)
 *   - 固定クエリのみ(ユーザ入力を SOQL に混ぜない)。domain は allowlist に限定し未知は 404
 *   - SF 認証情報は Secrets Manager のまま(sf-query.mjs 経由)。フロントには一切出さない
 *   - レスポンスは常に cache-control: no-store と CORS ヘッダを付与する
 *
 * 設計方針は viz/demo-site/scripts/snapshot/generate.mjs(スナップショット生成器)に準拠。
 */
import { createSfQueryClient } from "./sf-query.mjs";
import {
  PROPERTY_SOQL,
  UNIT_SOQL,
  PROPERTY_RULE_SOQL,
  FAQ_SOQL,
  RESERVATION_SOQL,
  CASE_SOQL,
  CASE_COUNT_BY_CATEGORY_SOQL,
  CASE_COUNT_BY_STATUS_SOQL,
  CASE_COUNT_BY_CHANNEL_SOQL,
  EMAIL_LOG_SOQL,
} from "./queries.mjs";
import {
  buildProperties,
  buildFaqs,
  buildReservations,
  buildInquiries,
  buildSummary,
  buildEmails,
} from "./mask.mjs";

/** 公開を許可するドメイン(allowlist)。ここに無い domain は 404 */
export const ALLOWED_DOMAINS = ["properties", "faqs", "reservations", "inquiries", "summary", "emails"];

/** すべての応答に付与する共通ヘッダ(完全ノーキャッシュ + CORS) */
const BASE_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  // CORS は Lambda Function URL の cors 設定が一元付与する(ここで付けると二重ヘッダで
  // ブラウザが CORS を拒否するため付けない)
};

const INTERNAL_ERROR_MESSAGE =
  "データ取得中にエラーが発生しました。時間をおいて再試行してください。";

function jsonResponse(statusCode, payload) {
  return {
    statusCode,
    headers: BASE_HEADERS,
    body: JSON.stringify(payload),
  };
}

/** COUNT 集計クエリの records を { key: count } へ整形する(generate.mjs の tallyAgg と同一) */
function tallyAgg(records, keyField) {
  const out = {};
  for (const r of records) out[r[keyField] ?? "不明"] = Number(r.c);
  return out;
}

/** 物件ドメイン: PROPERTY / UNIT / PROPERTY_RULE → buildProperties */
async function loadProperties(runQuery) {
  const [propertyRecords, unitRecords, ruleRecords] = await Promise.all([
    runQuery(PROPERTY_SOQL),
    runQuery(UNIT_SOQL),
    runQuery(PROPERTY_RULE_SOQL),
  ]);
  return buildProperties(propertyRecords, unitRecords, ruleRecords);
}

/** サマリドメイン: properties/reservations/faqs + 3 つの COUNT → buildSummary(generate.mjs と同形) */
async function loadSummary(runQuery) {
  const [
    properties,
    reservationRecords,
    faqRecords,
    byStatusRecords,
    byCategoryRecords,
    byChannelRecords,
  ] = await Promise.all([
    loadProperties(runQuery),
    runQuery(RESERVATION_SOQL),
    runQuery(FAQ_SOQL),
    runQuery(CASE_COUNT_BY_STATUS_SOQL),
    runQuery(CASE_COUNT_BY_CATEGORY_SOQL),
    runQuery(CASE_COUNT_BY_CHANNEL_SOQL),
  ]);
  const reservations = buildReservations(reservationRecords);
  const faqs = buildFaqs(faqRecords);
  const caseCounts = {
    total: byStatusRecords.reduce((n, r) => n + Number(r.c), 0),
    byCategory: tallyAgg(byCategoryRecords, "cat"),
    byStatus: tallyAgg(byStatusRecords, "st"),
    byChannel: tallyAgg(byChannelRecords, "ch"),
  };
  return buildSummary({ properties, reservations, faqs, caseCounts });
}

/** domain → 対応する SOQL 群 → builder の結線。allowlist の各キーだけを持つ */
async function loadDomain(domain, runQuery) {
  switch (domain) {
    case "properties":
      return loadProperties(runQuery);
    case "faqs":
      return buildFaqs(await runQuery(FAQ_SOQL));
    case "reservations":
      return buildReservations(await runQuery(RESERVATION_SOQL));
    case "inquiries":
      return buildInquiries(await runQuery(CASE_SOQL));
    case "emails":
      return buildEmails(await runQuery(EMAIL_LOG_SOQL));
    case "summary":
      return loadSummary(runQuery);
    default:
      return undefined;
  }
}

/**
 * ハンドラを生成する。テストでは runQuery を注入して SF 呼び出しをモックする。
 * @param {{ runQuery?: (soql: string) => Promise<Array<object>> }} [overrides]
 */
/**
 * イベントから domain を取り出す。
 * - API Gateway HTTP API(route /data/{domain}): event.pathParameters.domain
 * - Lambda Function URL(公開 HTTPS・API GW 不要): route template が無いため rawPath("/data/<domain>")から抽出
 */
function extractDomain(event) {
  if (event?.pathParameters?.domain) return event.pathParameters.domain;
  const rawPath = event?.rawPath ?? event?.requestContext?.http?.path ?? "";
  const matched = rawPath.match(/\/data\/([^/?]+)/);
  return matched ? decodeURIComponent(matched[1]) : undefined;
}

export function createHandler({ runQuery } = {}) {
  let defaultClient = null;
  const resolveRunQuery = () => {
    if (runQuery) return runQuery;
    defaultClient ??= createSfQueryClient();
    return defaultClient.runQuery;
  };

  return async (event) => {
    const domain = extractDomain(event);

    if (!ALLOWED_DOMAINS.includes(domain)) {
      return jsonResponse(404, { error: "not-found" });
    }

    try {
      const result = await loadDomain(domain, resolveRunQuery());
      return jsonResponse(200, result);
    } catch (error) {
      // 詳細(上流応答ボディ等)は CloudWatch にのみ残し、公開応答は固定文言に絞る
      console.error("demo-data-api error:", error);
      return jsonResponse(502, { error: INTERNAL_ERROR_MESSAGE });
    }
  };
}

export const handler = createHandler();
