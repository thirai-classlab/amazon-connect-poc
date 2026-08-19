// @ts-nocheck
/**
 * demo-data-api Lambda のテスト(node:test)
 *
 * 実行: node --test aws/lambda/demo-data-api/index.test.mjs
 *
 * 検証: runQuery を注入してモックし
 *   1. 各ドメインが正しい SOQL 群 → 対応 builder を呼び、その出力を返す
 *   2. 未知ドメインは 404
 *   3. runQuery が失敗する経路は 502(詳細を漏らさない)
 *   4. すべての応答に cache-control: no-store と CORS ヘッダが付く
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { createHandler, ALLOWED_DOMAINS } from "./index.mjs";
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

// --- フィクスチャ(非 PII のみ・ホワイトリスト SOQL の SELECT 列に対応) ---
const PROPERTY_RECORDS = [
  { Id: "P1", Name: "サンライズ渋谷", Address__c: "東京都渋谷区1-1", NearestStation__c: "渋谷", WalkMinutes__c: 5 },
];
const UNIT_RECORDS = [
  {
    Id: "U1", Property__c: "P1", RoomNumber__c: "101", Status__c: "空室",
    Layout__c: "1K", Rent__c: 95000, CommonFee__c: 5000, AvailableDate__c: "2026-09-01",
    MaisokuUrl__c: "https://sf.internal/x", ImageUrl__c: null, VrImageUrl__c: null,
  },
];
const RULE_RECORDS = [
  { Property__r: { Name: "サンライズ渋谷" }, Name: "ゴミ出し", RuleType__c: "ゴミ出し", Body__c: "月木は燃えるゴミ" },
];
const FAQ_RECORDS = [
  { Category__c: "修繕", Question__c: "水漏れ", Answer__c: "止水栓を閉めてください", Audience__c: "入居者" },
];
const RESERVATION_RECORDS = [
  {
    Id: "V1", ReservedAt__c: "2026-08-20T01:00:00.000Z", Status__c: "確定",
    Unit__r: { RoomNumber__c: "101", Property__r: { Name: "サンライズ渋谷" } },
    Case__r: { ReceiptNumber__c: "R-001" },
  },
];
const CASE_RECORDS = [
  {
    Id: "C1", CreatedDate: "2026-08-18T02:00:00.000Z", Channel__c: "チャット", Status: "Closed",
    EscalatedToHuman__c: false, ReceiptNumber__c: "R-002", RecordType: { Name: "修繕" },
    Unit__r: { Property__r: { Name: "サンライズ渋谷" } },
  },
];
const COUNT_BY_STATUS = [{ st: "Closed", c: 5 }, { st: "New", c: 3 }];
const COUNT_BY_CATEGORY = [{ cat: "修繕", c: 4 }, { cat: "家賃", c: 4 }];
const COUNT_BY_CHANNEL = [{ ch: "チャット", c: 6 }, { ch: "電話", c: 2 }];
const EMAIL_LOG_RECORDS = [
  {
    Name: "EL-00001", To__c: "okyakusama@example.com", Subject__c: "【デモ管理会社】ご依頼の資料のご案内",
    MaterialUrl__c: "https://pmc-poc-demo.vercel.app/u/a01XX0000001BBB", PropertyName__c: "サンライズ渋谷",
    SentAt__c: "2026-08-18T02:00:00.000Z", Status__c: "sent",
  },
];

/** SOQL 定数 → フィクスチャ の対応表 */
const FIXTURES = new Map([
  [PROPERTY_SOQL, PROPERTY_RECORDS],
  [UNIT_SOQL, UNIT_RECORDS],
  [PROPERTY_RULE_SOQL, RULE_RECORDS],
  [FAQ_SOQL, FAQ_RECORDS],
  [RESERVATION_SOQL, RESERVATION_RECORDS],
  [CASE_SOQL, CASE_RECORDS],
  [CASE_COUNT_BY_STATUS_SOQL, COUNT_BY_STATUS],
  [CASE_COUNT_BY_CATEGORY_SOQL, COUNT_BY_CATEGORY],
  [CASE_COUNT_BY_CHANNEL_SOQL, COUNT_BY_CHANNEL],
  [EMAIL_LOG_SOQL, EMAIL_LOG_RECORDS],
]);

/** 呼び出された SOQL を記録し、フィクスチャを返す runQuery モックを作る */
function makeRunQuery() {
  const calls = [];
  const runQuery = async (soql) => {
    calls.push(soql);
    if (!FIXTURES.has(soql)) throw new Error(`unexpected SOQL: ${soql}`);
    return FIXTURES.get(soql);
  };
  return { runQuery, calls };
}

function invoke(domain, overrides) {
  const handler = createHandler(overrides);
  return handler({ pathParameters: { domain } });
}

function assertResponseHeaders(response) {
  assert.equal(response.headers["cache-control"], "no-store", "no-store が必須");
  // CORS は Lambda Function URL(cors 設定)が一元付与する。Lambda 側で ACAO を付けると
  // Function URL の値と二重になりブラウザが CORS を拒否するため、Lambda では付けない。
  assert.equal(response.headers["access-control-allow-origin"], undefined, "Lambda 側では CORS を付けない");
  assert.match(response.headers["content-type"], /application\/json/);
}

describe("ドメイン → SOQL 群 → builder の結線", () => {
  test("properties: PROPERTY/UNIT/PROPERTY_RULE を引き buildProperties を返す", async () => {
    const { runQuery, calls } = makeRunQuery();
    const response = await invoke("properties", { runQuery });

    assert.equal(response.statusCode, 200);
    assertResponseHeaders(response);
    assert.deepEqual(
      [...calls].sort(),
      [PROPERTY_SOQL, UNIT_SOQL, PROPERTY_RULE_SOQL].sort(),
    );
    assert.deepEqual(
      JSON.parse(response.body),
      buildProperties(PROPERTY_RECORDS, UNIT_RECORDS, RULE_RECORDS),
    );
  });

  test("faqs: FAQ_SOQL を引き buildFaqs を返す", async () => {
    const { runQuery, calls } = makeRunQuery();
    const response = await invoke("faqs", { runQuery });

    assert.equal(response.statusCode, 200);
    assertResponseHeaders(response);
    assert.deepEqual(calls, [FAQ_SOQL]);
    assert.deepEqual(JSON.parse(response.body), buildFaqs(FAQ_RECORDS));
  });

  test("reservations: RESERVATION_SOQL を引き buildReservations を返す", async () => {
    const { runQuery, calls } = makeRunQuery();
    const response = await invoke("reservations", { runQuery });

    assert.equal(response.statusCode, 200);
    assertResponseHeaders(response);
    assert.deepEqual(calls, [RESERVATION_SOQL]);
    assert.deepEqual(JSON.parse(response.body), buildReservations(RESERVATION_RECORDS));
  });

  test("inquiries: CASE_SOQL を引き buildInquiries を返す", async () => {
    const { runQuery, calls } = makeRunQuery();
    const response = await invoke("inquiries", { runQuery });

    assert.equal(response.statusCode, 200);
    assertResponseHeaders(response);
    assert.deepEqual(calls, [CASE_SOQL]);
    assert.deepEqual(JSON.parse(response.body), buildInquiries(CASE_RECORDS));
  });

  test("emails: EMAIL_LOG_SOQL を引き buildEmails を返す(To はマスク)", async () => {
    const { runQuery, calls } = makeRunQuery();
    const response = await invoke("emails", { runQuery });

    assert.equal(response.statusCode, 200);
    assertResponseHeaders(response);
    assert.deepEqual(calls, [EMAIL_LOG_SOQL]);
    const body = JSON.parse(response.body);
    assert.deepEqual(body, buildEmails(EMAIL_LOG_RECORDS));
    // 生メールアドレスは出力に一切含まれない(To はマスク済み)
    assert.equal(body[0].to, "ok***@example.com");
    assert.ok(!JSON.stringify(body).includes("okyakusama@example.com"), "生アドレスを漏らさない");
  });

  test("summary: properties/reservations/faqs + 3 つの COUNT を引き buildSummary を返す(generate.mjs と同形)", async () => {
    const { runQuery, calls } = makeRunQuery();
    const response = await invoke("summary", { runQuery });

    assert.equal(response.statusCode, 200);
    assertResponseHeaders(response);
    assert.deepEqual(
      [...calls].sort(),
      [
        PROPERTY_SOQL, UNIT_SOQL, PROPERTY_RULE_SOQL,
        RESERVATION_SOQL, FAQ_SOQL,
        CASE_COUNT_BY_STATUS_SOQL, CASE_COUNT_BY_CATEGORY_SOQL, CASE_COUNT_BY_CHANNEL_SOQL,
      ].sort(),
    );

    const expected = buildSummary({
      properties: buildProperties(PROPERTY_RECORDS, UNIT_RECORDS, RULE_RECORDS),
      reservations: buildReservations(RESERVATION_RECORDS),
      faqs: buildFaqs(FAQ_RECORDS),
      caseCounts: {
        total: 8, // 5 + 3
        byCategory: { 修繕: 4, 家賃: 4 },
        byStatus: { Closed: 5, New: 3 },
        byChannel: { チャット: 6, 電話: 2 },
      },
    });
    assert.deepEqual(JSON.parse(response.body), expected);
  });
});

describe("allowlist と異常系", () => {
  test("未知ドメインは 404(SF を引かない)", async () => {
    const { runQuery, calls } = makeRunQuery();
    const response = await invoke("unknown", { runQuery });

    assert.equal(response.statusCode, 404);
    assertResponseHeaders(response);
    assert.equal(calls.length, 0);
    assert.equal(JSON.parse(response.body).error, "not-found");
  });

  test("domain 欠落(pathParameters なし)も 404", async () => {
    const handler = createHandler({ runQuery: async () => [] });
    const response = await handler({});
    assert.equal(response.statusCode, 404);
    assertResponseHeaders(response);
  });

  test("Function URL: rawPath /data/<domain> でも domain を解決する", async () => {
    const { runQuery, calls } = makeRunQuery();
    const handler = createHandler({ runQuery });
    const response = await handler({ rawPath: "/data/faqs" });

    assert.equal(response.statusCode, 200);
    assertResponseHeaders(response);
    assert.deepEqual([...calls], [FAQ_SOQL]);
  });

  test("runQuery が失敗する経路は 502 で固定文言(詳細を漏らさない)", async () => {
    const secretText = "instance.salesforce.com internal detail";
    const runQuery = async () => {
      throw new Error(secretText);
    };
    const response = await invoke("faqs", { runQuery });

    assert.equal(response.statusCode, 502);
    assertResponseHeaders(response);
    const body = JSON.parse(response.body);
    assert.equal(typeof body.error, "string");
    assert.ok(!body.error.includes(secretText), "上流エラー詳細を応答に含めない");
  });

  test("ALLOWED_DOMAINS は 6 ドメインちょうど", () => {
    assert.deepEqual(
      [...ALLOWED_DOMAINS].sort(),
      ["emails", "faqs", "inquiries", "properties", "reservations", "summary"].sort(),
    );
  });
});
