/**
 * Salesforce Apex REST /bot/* クライアント。
 *
 * - 認証は共有モジュール(../shared/salesforce-auth.mjs)の JWT Bearer フロー。
 *   シークレットは Secrets Manager(SALESFORCE_SECRET_ARN)から取得する
 * - トークンレスポンスの instance_url を Apex REST のベース URL に使う
 * - セッションはコンテナ生存中キャッシュ(TTL 10 分)し、401 の場合は 1 回だけ再認証してリトライ
 * - 各 fetch は SALESFORCE_FETCH_TIMEOUT_MS で打ち切り(超過時は TimeoutError が伝播し、
 *   index.mjs が構造化エラー { errorType: "TimeoutError" } に変換する)
 * - AWS SDK は既定の getSecret 使用時のみ動的 import(ローカルテストでは不要)
 */
import {
  getSalesforceAccessToken,
  SALESFORCE_FETCH_TIMEOUT_MS,
} from "../shared/salesforce-auth.mjs";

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
 * @param {{ getSecret?: () => Promise<object>, now?: () => number }} [options]
 *   getSecret: Salesforce JWT シークレット取得(テストで注入可能)
 *   now: 現在時刻 ms(セッション TTL 判定用。テストで注入可能)
 * @returns {{ callBotApi: (action: string, payload: object) => Promise<{ status: number, envelope: unknown }> }}
 */
export function createSalesforceClient({ getSecret = defaultGetSecret, now = Date.now } = {}) {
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

  async function postBotAction(session, action, payload) {
    return fetch(`${session.instanceUrl}${APEX_REST_BASE_PATH}${action}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        Authorization: `Bearer ${session.accessToken}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(SALESFORCE_FETCH_TIMEOUT_MS),
    });
  }

  /**
   * POST /services/apexrest/bot/{action} を呼び、HTTP ステータスとパース済みボディを返す。
   * ボディが JSON でない場合(メンテナンスページ等)は構造化エラーとして throw する。
   */
  async function callBotApi(action, payload) {
    let session = await getSession();
    let response = await postBotAction(session, action, payload);

    if (response.status === HTTP_UNAUTHORIZED) {
      session = await getSession(true);
      response = await postBotAction(session, action, payload);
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
