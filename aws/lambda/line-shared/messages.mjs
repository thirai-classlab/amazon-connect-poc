/**
 * LINE 向けの定型メッセージとクイックリプライ(共通モジュール)。
 *
 * webhook(follow/postback/非対応)と worker(応答・フォールバック・終了)で共有し、
 * 文言・ボタン構成の一貫性を保つ。クイックリプライは LINE の message/postback アクション。
 */

/** ポストバックの制御アクション(解決/終了・メニュー) */
export const CONTROL_ACTIONS = { END: "end", MENU: "menu" };

/** 応答不能時のフォールバック文言(沈黙を出さない) */
export const FALLBACK_TEXT =
  "申し訳ございません。ただいまうまく応答できませんでした。恐れ入りますが、もう一度お送りください。";

/** 会話終了(解決)時の締め文言 */
export const CLOSING_TEXT =
  "ご利用ありがとうございました。またご不明な点がございましたら、いつでも下のメニューからお声がけください。";

/** 画像・スタンプ等の非対応メッセージへの案内 */
export const UNSUPPORTED_TEXT =
  "恐れ入ります。画像・スタンプ・音声などには現在対応しておりません。ご用件を文章でお送りください(例:「サンライズ渋谷101号室で台所が水漏れ」)。";

/** 友だち追加時のウェルカム */
export const WELCOME_TEXT = [
  "「デモ管理会社」LINE 窓口です。AI アシスタントが24時間ご対応します。",
  "",
  "【できること】",
  "・家賃/お支払い・更新・解約 などのFAQ",
  "・修繕・不具合の受付",
  "・家賃の引き落とし状況の確認",
  "・物件ルール、資料のご案内",
  "",
  "下のメニュー、または知りたいことをそのままお送りください(日本語・English・中文・한국어 対応)。",
].join("\n");

/** メニューの主要トピック(タップで定型文送信。リッチメニューと同一導線) */
const MENU_TOPICS = [
  { label: "家賃・お支払い", text: "家賃の支払日と支払方法を教えてください" },
  { label: "修繕・不具合", text: "設備の不具合で修繕を依頼したいです" },
  { label: "更新・解約", text: "契約の更新・解約の手続きを教えてください" },
  { label: "ルール・ゴミ出し", text: "ゴミ出しと物件のルールを教えてください" },
  { label: "引き落とし状況", text: "家賃の引き落とし状況を確認したいです" },
];

/** 応答に付ける標準クイックリプライ(✅解決しました=終了 / ≡メニュー) */
export function replyQuickReply() {
  return {
    items: [
      {
        type: "action",
        action: { type: "postback", label: "✅ 解決しました", data: `action=${CONTROL_ACTIONS.END}`, displayText: "解決しました" },
      },
      {
        type: "action",
        action: { type: "postback", label: "≡ メニュー", data: `action=${CONTROL_ACTIONS.MENU}`, displayText: "メニュー" },
      },
    ],
  };
}

/** メニュー(主要トピック)のクイックリプライ */
export function menuQuickReply() {
  return {
    items: MENU_TOPICS.map((t) => ({ type: "action", action: { type: "message", label: t.label, text: t.text } })),
  };
}

/** text メッセージオブジェクトを組み立てる(quickReply 任意) */
export function textMessage(text, quickReply) {
  const msg = { type: "text", text };
  if (quickReply) msg.quickReply = quickReply;
  return msg;
}

/** 応答本文から最初の URL を取り出す(純関数)。無ければ null */
export function extractUrl(text) {
  if (typeof text !== "string") return null;
  const m = text.match(/https?:\/\/[^\s]+/);
  return m ? m[0] : null;
}

/**
 * 資料リンクを含む応答を Flex カード(本文 + 「資料を見る」ボタン)にする。
 * 本文からは URL 行を除いて読みやすくし、ボタンの uri に URL を使う。
 * altText はプッシュ通知等のフォールバック表示。
 */
export function materialFlexMessage(text, url, quickReply) {
  const body = text.replace(url, "").replace(/[ \t]*[:：]?[ \t]*$/m, "").trim() || "ご依頼の資料はこちらです。";
  const msg = {
    type: "flex",
    altText: `${body}\n${url}`.slice(0, 400),
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        contents: [{ type: "text", text: body, wrap: true, size: "sm" }],
      },
      footer: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "button",
            style: "primary",
            color: "#1a73e8",
            action: { type: "uri", label: "資料を見る", uri: url },
          },
        ],
      },
    },
  };
  if (quickReply) msg.quickReply = quickReply;
  return msg;
}

/** postback の data("action=end" 等)から制御アクションを取り出す(純関数) */
export function parsePostbackAction(data) {
  if (typeof data !== "string") return null;
  const match = data.match(/(?:^|[&?])action=([a-z]+)/);
  return match ? match[1] : null;
}

export const welcomeMessages = () => [textMessage(WELCOME_TEXT, menuQuickReply())];
export const menuMessages = () => [textMessage("ご用件をお選びください。下のメニューからもどうぞ。", menuQuickReply())];
export const unsupportedMessages = () => [textMessage(UNSUPPORTED_TEXT, replyQuickReply())];
export const closingMessages = () => [textMessage(CLOSING_TEXT)];
export const fallbackMessages = (text = FALLBACK_TEXT) => [textMessage(text, replyQuickReply())];
