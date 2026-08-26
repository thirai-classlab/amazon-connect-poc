/**
 * LINE webhook ボディのパース(純関数)。
 *
 * LINE は POST body に {events:[...]} を送る。webhook が扱う種別を正規化して返す:
 *   - text:        テキストメッセージ → Connect チャットへ中継(worker)
 *   - follow:      友だち追加 → ウェルカムを push
 *   - unfollow:    ブロック/退出 → セッション掃除
 *   - postback:    クイックリプライの制御(解決/終了・メニュー)
 *   - unsupported: 画像・スタンプ等の非テキストメッセージ → 案内を push
 * source.userId を持たないイベント(グループ等)は無視する。
 */

/**
 * webhook の生ボディからイベントを正規化して抽出する。
 *
 * @param {string|Buffer} rawBody
 * @returns {Array<{ type: 'text'|'follow'|'unfollow'|'postback'|'unsupported', lineUserId: string, replyToken?: string, text?: string, data?: string, messageType?: string }>}
 */
export function parseWebhookEvents(rawBody) {
  let body;
  try {
    body = JSON.parse(typeof rawBody === "string" ? rawBody : String(rawBody ?? ""));
  } catch {
    return [];
  }
  const events = Array.isArray(body?.events) ? body.events : [];

  const out = [];
  for (const e of events) {
    const lineUserId = e?.source?.userId;
    if (typeof lineUserId !== "string") continue; // グループ/ルーム等はスキップ
    const replyToken = e?.replyToken;

    if (e.type === "message") {
      if (e.message?.type === "text" && typeof e.message?.text === "string") {
        out.push({ type: "text", lineUserId, replyToken, text: e.message.text });
      } else {
        out.push({ type: "unsupported", lineUserId, replyToken, messageType: e.message?.type ?? "unknown" });
      }
    } else if (e.type === "follow") {
      out.push({ type: "follow", lineUserId, replyToken });
    } else if (e.type === "unfollow") {
      out.push({ type: "unfollow", lineUserId });
    } else if (e.type === "postback") {
      out.push({ type: "postback", lineUserId, replyToken, data: e.postback?.data ?? "" });
    }
    // それ以外(join/leave/beacon 等)は無視
  }
  return out;
}
