/**
 * LINE 認証情報(Secrets Manager)ローダ(共通モジュール)。
 *
 * Secrets Manager(既定 connect-poc/line)に格納された JSON を使う:
 * {
 *   "channelSecret":      "<Messaging API チャネルシークレット(署名検証)>",
 *   "channelAccessToken": "<Messaging API チャネルアクセストークン(push)>"
 * }
 *
 * 注意: シークレットが手動投入されるまではプレースホルダのため、実行時は認証エラーになる(設計どおり)。
 * 取得値はモジュールキャッシュするが、**TTL を持たせて定期的に再取得する**(channelSecret
 * ローテーション時にウォームな実行環境が古い値を使い続けないようにする。監査 M1 対応)。
 */

/** キャッシュの既定 TTL(ms)。ローテーション反映と Secrets Manager 呼び出し節約のバランス */
const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000;

/** secretArn -> { secrets, expiresAtMs } */
const cache = new Map();

/** 既定の getSecretValue: ランタイム同梱 SDK v3 を lazy import して取得する */
async function defaultGetSecretValue(secretArn) {
  const { SecretsManagerClient, GetSecretValueCommand } = await import(
    "@aws-sdk/client-secrets-manager"
  );
  const client = new SecretsManagerClient({});
  const result = await client.send(new GetSecretValueCommand({ SecretId: secretArn }));
  return result.SecretString;
}

/**
 * LINE の channelSecret / channelAccessToken を取得する(secretArn ごとにキャッシュ)。
 *
 * @param {string} secretArn Secrets Manager の ARN(または名前)
 * @param {{ getSecretValue?: (arn: string) => Promise<string> }} [deps] テスト用に注入可能
 * @returns {Promise<{ channelSecret: string, channelAccessToken: string }>}
 */
export async function loadLineSecrets(
  secretArn,
  { getSecretValue = defaultGetSecretValue, now = Date.now, ttlMs = DEFAULT_CACHE_TTL_MS } = {},
) {
  if (!secretArn) throw new Error("loadLineSecrets: secretArn が必要です");

  const cached = cache.get(secretArn);
  if (cached && cached.expiresAtMs > now()) return cached.secrets;

  const raw = await getSecretValue(secretArn);
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("loadLineSecrets: シークレットが有効な JSON ではありません");
  }
  const secrets = {
    channelSecret: parsed.channelSecret,
    channelAccessToken: parsed.channelAccessToken,
  };
  cache.set(secretArn, { secrets, expiresAtMs: now() + ttlMs });
  return secrets;
}

/** テスト用: キャッシュをクリアする */
export function clearLineSecretsCache() {
  cache.clear();
}
