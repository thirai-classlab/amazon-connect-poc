/**
 * Salesforce JWT Bearer フロー認証(共通モジュール)。
 *
 * Secrets Manager(connect-poc/salesforce-jwt)に格納された JSON を使う:
 * {
 *   "client_id":   "<Connected App の Consumer Key>",
 *   "username":    "<インテグレーションユーザーの username>",
 *   "login_url":   "https://login.salesforce.com",  // sandbox は https://test.salesforce.com
 *   "private_key": "-----BEGIN PRIVATE KEY-----\n..."
 * }
 *
 * 注意: シークレットが手動投入されるまではプレースホルダのため、実行時は認証エラーになる(設計どおり)。
 * 依存: node:crypto のみ(外部ライブラリ不使用・Node.js 22 の global fetch を使用)。
 */
import { createSign } from "node:crypto";

const JWT_EXPIRY_SECONDS = 180;
const TOKEN_PATH = "/services/oauth2/token";

/**
 * Salesforce への各 fetch のタイムアウト(ms)。
 * undici 既定(headersTimeout 300 秒)に任せると Lambda のハードタイムアウトまでハングするため、
 * mcp-server の Lambda timeout(25 秒)より十分手前で打ち切り、構造化エラーを返せるようにする
 * (設計: docs/draft/mcp-agentcore-gateway-update.md §5-2 / §7)。
 * 超過時、fetch は name === "TimeoutError" の DOMException で reject する。
 */
export const SALESFORCE_FETCH_TIMEOUT_MS = 8000;

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * JWT アサーション(RS256)を構築する。
 *
 * @param {{ clientId: string, username: string, audience: string, privateKeyPem: string, nowEpochSeconds?: number }} params
 * @returns {string} 署名済み JWT
 */
export function buildJwtAssertion({ clientId, username, audience, privateKeyPem, nowEpochSeconds }) {
  if (!clientId || !username || !audience || !privateKeyPem) {
    throw new Error("buildJwtAssertion: clientId / username / audience / privateKeyPem are all required");
  }
  const now = nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: clientId,
      sub: username,
      aud: audience,
      exp: now + JWT_EXPIRY_SECONDS,
    }),
  );
  const signingInput = `${header}.${payload}`;

  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  const signature = signer
    .sign(privateKeyPem)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  return `${signingInput}.${signature}`;
}

/**
 * JWT Bearer フローでアクセストークンを取得する。
 *
 * @param {{ client_id: string, username: string, login_url: string, private_key: string }} secret
 * @returns {Promise<{ accessToken: string, instanceUrl: string }>}
 */
export async function getSalesforceAccessToken(secret) {
  const missing = ["client_id", "username", "login_url", "private_key"].filter(
    (key) => !secret?.[key],
  );
  if (missing.length > 0) {
    throw new Error(
      `Salesforce JWT secret is incomplete (missing: ${missing.join(", ")}). ` +
        "Put real values into Secrets Manager before running the sync.",
    );
  }

  const assertion = buildJwtAssertion({
    clientId: secret.client_id,
    username: secret.username,
    audience: secret.login_url,
    privateKeyPem: secret.private_key,
  });

  const response = await fetch(`${secret.login_url}${TOKEN_PATH}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    signal: AbortSignal.timeout(SALESFORCE_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Salesforce token request failed (${response.status}): ${body}`);
  }

  const json = await response.json();
  return { accessToken: json.access_token, instanceUrl: json.instance_url };
}
