// @ts-nocheck
/**
 * Salesforce REST Query API クライアント(read-only)。
 *
 * - 認証は共有モジュール(../shared/salesforce-auth.mjs)の JWT Bearer フロー。
 *   シークレットは Secrets Manager(SALESFORCE_SECRET_ARN)から取得する
 * - セッション(accessToken / instanceUrl)はコンテナ生存中キャッシュ(TTL 10 分)。
 *   salesforce-client.mjs と同方針: 認証のキャッシュは可、データは一切キャッシュしない
 * - runQuery(soql): GET /services/data/vXX/query?q=<encoded> を Bearer で叩き records を返す。
 *   nextRecordsUrl があれば全件ページングして連結する
 * - 各 fetch は AbortSignal.timeout で打ち切る(Lambda ハードタイムアウトまでハングさせない)
 * - 401 は 1 回だけ再認証してリトライする
 * - AWS SDK は既定の getSecret 使用時のみ動的 import(ローカルテストでは不要)
 */
import {
  getSalesforceAccessToken,
  SALESFORCE_FETCH_TIMEOUT_MS,
} from "../shared/salesforce-auth.mjs";

const API_VERSION = "v60.0";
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
 * SF REST Query クライアントを生成する。
 *
 * @param {{
 *   getSecret?: () => Promise<object>,
 *   getAccessToken?: (secret: object) => Promise<{ accessToken: string, instanceUrl: string }>,
 *   now?: () => number,
 *   fetchImpl?: typeof fetch,
 *   createTimeoutSignal?: (timeoutMs: number) => AbortSignal,
 *   fetchTimeoutMs?: number,
 * }} [options] すべてテストで注入可能
 * @returns {{ runQuery: (soql: string) => Promise<Array<object>> }}
 */
export function createSfQueryClient({
  getSecret = defaultGetSecret,
  getAccessToken = getSalesforceAccessToken,
  now = Date.now,
  fetchImpl = fetch,
  createTimeoutSignal = (timeoutMs) => AbortSignal.timeout(timeoutMs),
  fetchTimeoutMs = SALESFORCE_FETCH_TIMEOUT_MS,
} = {}) {
  let cachedSession = null;

  async function getSession(forceRefresh = false) {
    if (!forceRefresh && cachedSession && now() < cachedSession.expiresAt) {
      return cachedSession;
    }
    const secret = await getSecret();
    const { accessToken, instanceUrl } = await getAccessToken(secret);
    cachedSession = { accessToken, instanceUrl, expiresAt: now() + SESSION_TTL_MS };
    return cachedSession;
  }

  /** instanceUrl 相対/絶対どちらの path でも GET し、パース済み JSON を返す */
  async function getJson(session, path) {
    const url = path.startsWith("http") ? path : `${session.instanceUrl}${path}`;
    const response = await fetchImpl(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${session.accessToken}`,
      },
      signal: createTimeoutSignal(fetchTimeoutMs),
    });
    return response;
  }

  /** 1 ページ分を取得しレスポンス(status 判定用)を返す。401 は呼び出し側で再認証する */
  async function fetchPage(path) {
    let session = await getSession();
    let response = await getJson(session, path);
    if (response.status === HTTP_UNAUTHORIZED) {
      session = await getSession(true);
      response = await getJson(session, path);
    }
    if (!response.ok) {
      const body = await response.text();
      throw new Error(
        `Salesforce query failed (HTTP ${response.status}): ` +
          body.slice(0, ERROR_BODY_SNIPPET_LENGTH),
      );
    }
    return response.json();
  }

  /**
   * SOQL を実行して records 全件を返す(nextRecordsUrl を辿ってページング連結する)。
   * @param {string} soql
   * @returns {Promise<Array<object>>}
   */
  async function runQuery(soql) {
    const records = [];
    let path = `/services/data/${API_VERSION}/query?q=${encodeURIComponent(soql)}`;
    // done=false かつ nextRecordsUrl がある限り追加ページを取得する
    for (;;) {
      const page = await fetchPage(path);
      if (Array.isArray(page?.records)) records.push(...page.records);
      if (page?.done === false && page?.nextRecordsUrl) {
        path = page.nextRecordsUrl;
        continue;
      }
      break;
    }
    return records;
  }

  return { runQuery };
}
