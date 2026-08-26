/**
 * LINE Messaging API クライアント(共通モジュール・line-webhook / line-relay 共用)。
 *
 * - verifySignature: webhook の X-Line-Signature(HMAC-SHA256 / base64)を検証する純関数。
 * - pushMessage:     push message API(/v2/bot/message/push)へ送信する。
 *
 * 依存: node:crypto のみ(Node.js 22 の global fetch を使用。外部ライブラリ不使用)。
 * 認証情報(channel secret / access token)は Secrets Manager 経由(secrets.mjs)。
 */
import { createHmac, timingSafeEqual } from "node:crypto";

/** LINE push message エンドポイント */
export const LINE_PUSH_URL = "https://api.line.me/v2/bot/message/push";

/** LINE ローディングアニメーション開始エンドポイント */
export const LINE_LOADING_URL = "https://api.line.me/v2/bot/chat/loading/start";

/** push 時の fetch タイムアウト(ms)。Lambda のハードタイムアウトより十分手前で打ち切る */
export const LINE_FETCH_TIMEOUT_MS = 8000;

/**
 * LINE webhook の署名を検証する(純関数)。
 *
 * LINE は request body 全体を channel secret を鍵に HMAC-SHA256 で署名し、base64 を
 * X-Line-Signature ヘッダで送る。改竄・なりすまし検知のため必ず検証する。
 *
 * @param {string|Buffer} rawBody 受信した生のリクエストボディ(パース前のまま)
 * @param {string|undefined} signatureHeader X-Line-Signature ヘッダ値(base64)
 * @param {string|undefined} channelSecret LINE チャネルシークレット
 * @returns {boolean} 署名が一致すれば true
 */
export function verifySignature(rawBody, signatureHeader, channelSecret) {
  if (typeof signatureHeader !== "string" || signatureHeader.length === 0) return false;
  if (typeof channelSecret !== "string" || channelSecret.length === 0) return false;

  const expected = createHmac("sha256", channelSecret).update(rawBody ?? "").digest();
  let received;
  try {
    received = Buffer.from(signatureHeader, "base64");
  } catch {
    return false;
  }
  // 長さが違うと timingSafeEqual が throw するため先に弾く(不一致=改竄)
  if (received.length !== expected.length) return false;
  return timingSafeEqual(received, expected);
}

/**
 * LINE push message を送信する。
 *
 * reply token(30 秒)に依存せず push を基本にする(AI 応答は数秒かかり非同期のため)。
 *
 * @param {{ to: string, messages: Array<object> }} payload 宛先 userId とメッセージ配列
 * @param {string} accessToken LINE チャネルアクセストークン
 * @param {{ fetchImpl?: typeof fetch }} [deps] テスト用に fetch を注入可能
 * @returns {Promise<void>}
 */
export async function pushMessage({ to, messages }, accessToken, { fetchImpl = fetch } = {}) {
  if (!to) throw new Error("pushMessage: 'to'(LINE userId)が必要です");
  if (!accessToken) throw new Error("pushMessage: accessToken が必要です");
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("pushMessage: messages(非空配列)が必要です");
  }

  const response = await fetchImpl(LINE_PUSH_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ to, messages }),
    signal: AbortSignal.timeout(LINE_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`LINE push failed (${response.status}): ${body}`);
  }
}

/**
 * ローディングアニメーション(「入力中…」表示)を開始する。
 * 応答 push 到達で自動的に消える。演出目的のためベストエフォート(失敗しても会話は継続)。
 *
 * @param {{ userId: string, loadingSeconds?: number }} params loadingSeconds は 5〜60 の 5 の倍数
 * @param {string} accessToken LINE チャネルアクセストークン
 * @param {{ fetchImpl?: typeof fetch }} [deps]
 * @returns {Promise<void>}
 */
export async function startLoadingAnimation({ userId, loadingSeconds = 20 }, accessToken, { fetchImpl = fetch } = {}) {
  if (!userId || !accessToken) return; // 演出なので前提が欠ければ黙って何もしない
  // API 制約: 5〜60 の 5 の倍数
  const seconds = Math.min(60, Math.max(5, Math.round(loadingSeconds / 5) * 5));
  const response = await fetchImpl(LINE_LOADING_URL, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ chatId: userId, loadingSeconds: seconds }),
    signal: AbortSignal.timeout(LINE_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`LINE loading start failed (${response.status}): ${body}`);
  }
}
