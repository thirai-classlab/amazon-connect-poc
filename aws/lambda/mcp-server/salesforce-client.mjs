/**
 * Salesforce Apex REST /bot/* クライアント。
 *
 * - 認証は共有モジュール(../shared/salesforce-auth.mjs)の JWT Bearer フロー。
 *   シークレットは Secrets Manager(SALESFORCE_SECRET_ARN)から取得する
 * - トークンレスポンスの instance_url を Apex REST のベース URL に使う
 * - セッションはコンテナ生存中キャッシュ(TTL 10 分)し、401 の場合は 1 回だけ再認証してリトライ
 * - 各 fetch は SALESFORCE_FETCH_TIMEOUT_MS で打ち切り(callBotApi の fetchTimeoutMs オプションで
 *   ツール別に上書き可能。tools.mjs 側で読み取り系は 9 秒 + 1 回再試行、
 *   create-case は書き込み系のため 15 秒・再試行なしを指定する)
 * - Apex REST fetch のタイムアウトには salesforcePhase = "apexCall" をタグ付けする。
 *   リクエスト到達後の中断は Salesforce 側で処理が完了している可能性がある(起票二重化・
 *   不整合対策の判定材料)。トークン取得のタイムアウトはタグなしで伝播する(起票前で安全)
 * - AWS SDK は既定の getSecret 使用時のみ動的 import(ローカルテストでは不要)
 */
import {
  getSalesforceAccessToken,
  SALESFORCE_FETCH_TIMEOUT_MS,
} from "../shared/salesforce-auth.mjs";

/** Apex REST 呼び出し中のタイムアウトに付くフェーズタグ(SF 側で処理継続の可能性あり) */
export const SALESFORCE_APEX_CALL_PHASE = "apexCall";

const APEX_REST_BASE_PATH = "/services/apexrest/bot/";
const SESSION_TTL_MS = 10 * 60 * 1000;
const HTTP_UNAUTHORIZED = 401;
const ERROR_BODY_SNIPPET_LENGTH = 200;

async function defaultGetSecret() {
  const secretArn = process.env.SALESFORCE_SECRET_ARN;
  if (!secretArn) {
    throw new Error("Missing required environment variable: SALESFORCE_SECRET_ARN");
  }
  const { SecretsManagerClient, GetSecretValueCommand } = await import(
    "@aws-sdk/client-secrets-manager"
  );
  const secretsManager = new SecretsManagerClient({});
  const { SecretString } = await secretsManager.send(
    new GetSecretValueCommand({ SecretId: secretArn }),
  );
  if (!SecretString) {
    throw new Error("Salesforce JWT secret has no SecretString value");
  }
  return JSON.parse(SecretString);
}

/**
 * Apex REST クライアントを生成する。
 *
 * @param {{ getSecret?: () => Promise<object>, now?: () => number, createTimeoutSignal?: (timeoutMs: number) => AbortSignal }} [options]
 *   getSecret: Salesforce JWT シークレット取得(テストで注入可能)
 *   now: 現在時刻 ms(セッション TTL 判定用。テストで注入可能)
 *   createTimeoutSignal: Apex fetch 用タイムアウト signal 生成(テストで注入可能)
 * @returns {{ callBotApi: (action: string, payload: object, options?: { fetchTimeoutMs?: number }) => Promise<{ status: number, envelope: unknown }> }}
 */
export function createSalesforceClient({
  getSecret = defaultGetSecret,
  now = Date.now,
  createTimeoutSignal = (timeoutMs) => AbortSignal.timeout(timeoutMs),
} = {}) {
  let cachedSession = null;

  async function getSession(forceRefresh = false) {
    if (!forceRefresh && cachedSession && now() < cachedSession.expiresAt) {
      return cachedSession;
    }
    const secret = await getSecret();
    const { accessToken, instanceUrl } = await getSalesforceAccessToken(secret);
    cachedSession = { accessToken, instanceUrl, expiresAt: now() + SESSION_TTL_MS };
    return cachedSession;
  }

  async function postBotAction(session, action, payload, fetchTimeoutMs) {
    try {
      return await fetch(`${session.instanceUrl}${APEX_REST_BASE_PATH}${action}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          Authorization: `Bearer ${session.accessToken}`,
        },
        body: JSON.stringify(payload),
        signal: createTimeoutSignal(fetchTimeoutMs),
      });
    } catch (error) {
      if (error?.name !== "TimeoutError") {
        throw error;
      }
      // リクエスト送出後の中断: Salesforce 側では処理が完了している可能性がある
      const tagged = new Error(
        `Salesforce Apex REST /bot/${action} が ${fetchTimeoutMs}ms でタイムアウトしました`,
        { cause: error },
      );
      tagged.name = "TimeoutError";
      tagged.salesforcePhase = SALESFORCE_APEX_CALL_PHASE;
      throw tagged;
    }
  }

  /**
   * POST /services/apexrest/bot/{action} を呼び、HTTP ステータスとパース済みボディを返す。
   * ボディが JSON でない場合(メンテナンスページ等)は構造化エラーとして throw する。
   *
   * @param {string} action /bot/ 配下のアクション名
   * @param {object} payload リクエストボディ
   * @param {{ fetchTimeoutMs?: number }} [options] Apex fetch のタイムアウト上書き(既定 8 秒)
   */
  async function callBotApi(action, payload, { fetchTimeoutMs = SALESFORCE_FETCH_TIMEOUT_MS } = {}) {
    let session = await getSession();
    let response = await postBotAction(session, action, payload, fetchTimeoutMs);

    if (response.status === HTTP_UNAUTHORIZED) {
      session = await getSession(true);
      response = await postBotAction(session, action, payload, fetchTimeoutMs);
    }

    const rawBody = await response.text();
    let envelope;
    try {
      envelope = JSON.parse(rawBody);
    } catch {
      throw new Error(
        `Salesforce Apex REST が JSON 以外の応答を返しました(HTTP ${response.status}): ` +
          rawBody.slice(0, ERROR_BODY_SNIPPET_LENGTH),
      );
    }
    return { status: response.status, envelope };
  }

  return { callBotApi };
}
