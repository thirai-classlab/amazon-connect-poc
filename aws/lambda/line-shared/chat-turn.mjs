// @ts-nocheck
/**
 * Amazon Connect チャット 1 ターンの実行(共通モジュール)。
 *
 * Connect のチャットフローは participant が WebSocket で aws/chat を subscribe して「参加」する
 * まで進行しない(検証済み: chat-regression ハーネスは WEBSOCKET+subscribe で動作、
 * CONNECTION_CREDENTIALS のみだとフローが CreateWisdomSession で停止)。
 * そこで本モジュールは 1 メッセージごとに:
 *   1. セッション解決(無ければ StartChatContact で新規コンタクト)
 *   2. CreateParticipantConnection(WEBSOCKET) → WS 接続 → aws/subscribe
 *   3. 新規時は greeting(最初の非 CUSTOMER メッセージ)到達を待ってから送信、
 *      継続時は短い待機後に送信
 *   4. SendMessage → 非 CUSTOMER(AI/システム)メッセージを quiet になるまで収集
 * を同期実行し、収集した AI 応答テキストの配列を返す。呼び出し側(worker)がそれを LINE へ push する。
 *
 * すべての外部依存(connect / participant / connectSocket / sessionStore / loadSecrets /
 * pushMessage / translate / now)は注入可能(テスト用)。既定は AWS SDK / Node 22 の global WebSocket。
 */
import { createSessionStore } from "./session-store.mjs";
import { loadLineSecrets } from "./secrets.mjs";
import { pushMessage as defaultPushMessage } from "./line-client.mjs";
import { textMessage, replyQuickReply, materialFlexMessage, extractUrl, FALLBACK_TEXT } from "./messages.mjs";

/** チャット送信で許可する本文の最大長(過大入力のコスト増幅防止) */
export const MAX_CONTENT_LENGTH = 2000;

/** StartChatContact で許可するメッセージ種別(ハーネスと同等) */
const SUPPORTED_CONTENT_TYPES = ["text/plain", "text/markdown"];

/** タイミング既定値(ms)。テストでは小さい値を注入する */
export const DEFAULT_TIMING = {
  // AI は「少々お待ちください」等のフィラー→(ツール呼び出し/KB 検索)→実回答と、数秒〜8秒程度
  // 空けて複数送る。送信後の最後のメッセージからこの時間新着が無ければ 1 ターン完了とみなす。
  // 短すぎるとフィラーだけ拾って実回答を取りこぼすため、間隔より十分長く取る(応答は届き次第
  // 逐次 push するので、この値を延ばしても体感レイテンシは増えない)。
  quietMs: 9000,
  maxWaitMs: 26000, // 1 ターンの最大待機(Lambda timeout 45s より手前)
  newSendDelayMs: 4000, // 新規コンタクトで greeting が来ない場合の送信フォールバック
  reuseSendDelayMs: 500, // 継続コンタクトの送信前 settle
};

/**
 * WS フレーム(文字列)を chat メッセージへパースする(純関数)。
 * @returns {{ role: string, content: string, contentType: string }|null}
 */
export function parseChatFrame(raw) {
  try {
    const outer = JSON.parse(typeof raw === "string" ? raw : String(raw ?? ""));
    if (outer?.topic !== "aws/chat") return null;
    const item = JSON.parse(outer.content);
    if (item?.Type !== "MESSAGE") return null;
    return { role: item.ParticipantRole, content: item.Content ?? "", contentType: item.ContentType };
  } catch {
    return null;
  }
}

/**
 * フロー内の Lex ボットがネイティブ対応する言語(この言語はそのまま Connect へ渡す)。
 * それ以外(中国語・韓国語等)は Amazon Translate で日本語に翻訳してから Connect へ渡し、
 * AI の日本語応答を元の言語へ翻訳して LINE へ返す(Lex の NLU 未対応言語での誤エスカレーション回避)。
 */
export const PASSTHROUGH_LANGS = new Set(["ja", "en"]);

/**
 * 簡体字専用文字(日本語の漢字・繁体字には現れない)。1 つでも含めば中国語(簡体)と判定する。
 * 漢字のみ(日中共通字)の文は日本語として扱う(誤判定回避)ため、この明確なシグナルのみ zh とする。
 * 共通字(国・条・双・済 等)は含めない。
 */
const SIMPLIFIED_ONLY =
  /[请说时东过这们对无发见电车门问语给让还实现图书银课试识认师质页顺鱼鸟饭诉缴纳华汉买卖单头边远进观觉谁讲论证议话记设计谢织经结绍继维绿红级纪约纸况张]/;

/**
 * 言語の明確なシグナル(仮名/ハングル/簡体字専用字)を含むか(純関数)。
 * これがあれば検出言語を「権威」として扱い、無ければ弱いシグナル(数字/ラテン/日中共通漢字のみ)として
 * セッション言語を優先する。
 */
export function hasStrongLangSignal(text) {
  return (
    typeof text === "string" &&
    (/[가-힣]/.test(text) || /[぀-ヿ]/.test(text) || SIMPLIFIED_ONLY.test(text))
  );
}

/**
 * テキストの言語をスクリプトから簡易判定する(純関数・ja/en/zh/ko を主対象)。
 * ハングル=ko / 仮名=ja / 簡体字専用字=zh / それ以外の漢字(日中共通)=ja(既定・誤判定回避)/ ラテン等=en。
 */
export function detectLang(text) {
  if (typeof text !== "string" || text.length === 0) return "en";
  if (/[가-힣]/.test(text)) return "ko";
  if (/[぀-ヿ]/.test(text)) return "ja"; // 仮名 → 日本語で確定
  if (SIMPLIFIED_ONLY.test(text)) return "zh"; // 簡体字専用字 → 中国語
  if (/[一-鿿]/.test(text)) return "ja"; // 漢字のみ(日中共通)は既定で日本語
  return "en";
}

/**
 * 会話の言語を解決する(純関数)。明確なシグナルがあれば検出言語、無ければセッション言語を優先する。
 * 例: 中国語会話中の「101」「好的」等(弱いシグナル)でも zh を維持する。
 * @param {string} text 受信テキスト
 * @param {string|undefined} sessionLang 直前までの会話言語
 */
export function resolveUserLang(text, sessionLang) {
  const detected = detectLang(text);
  if (hasStrongLangSignal(text)) return detected;
  return sessionLang || detected;
}

/** 翻訳時にそのまま残す部分文字列(URL・受付番号 R+数字)。翻訳での破壊・欠落を防ぐ */
const PROTECT_REGEX = /https?:\/\/[^\s]+|R\d{6,}[-\w]*/g;

/**
 * URL・受付番号を保全しつつ翻訳する(P1-6)。保護対象を境界に分割し、保護対象はそのまま、
 * それ以外の区間だけ翻訳して連結する。プレースホルダを使わないため翻訳での取りこぼしがない。
 * @param {(t:string,s:string,d:string)=>Promise<string>} translate 注入された翻訳関数
 */
export async function translatePreserving(text, source, target, translate) {
  if (typeof text !== "string" || text.length === 0) return text;
  const parts = [];
  let last = 0;
  let m;
  PROTECT_REGEX.lastIndex = 0;
  while ((m = PROTECT_REGEX.exec(text)) !== null) {
    if (m.index > last) parts.push({ t: text.slice(last, m.index), keep: false });
    parts.push({ t: m[0], keep: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ t: text.slice(last), keep: false });
  if (parts.length === 0) return await translate(text, source, target);
  const out = [];
  for (const p of parts) {
    out.push(p.keep || !p.t.trim() ? p.t : await translate(p.t, source, target));
  }
  return out.join("");
}

let translateClient = null;

/** 既定の翻訳関数(Amazon Translate)。source/target は言語コード(ja/en/zh/ko 等) */
async function defaultTranslate(text, source, target) {
  const { TranslateClient, TranslateTextCommand } = await import("@aws-sdk/client-translate");
  translateClient ??= new TranslateClient({});
  const result = await translateClient.send(
    new TranslateTextCommand({ Text: text, SourceLanguageCode: source, TargetLanguageCode: target }),
  );
  return result.TranslatedText;
}

/**
 * LINE 表示用にテキストを整形する(純関数)。
 * AI 応答は先頭に空行が入る・末尾に余分な空行が付く・空行が連続することがあり LINE で読みにくいため、
 * 先頭/末尾の空白を除去し、連続する空行を最大 1 行に圧縮し、各行の行末空白を落とす。
 * 文章構造(段落の区切り=1 行の空行)は残す。
 */
export function formatReplyText(text) {
  if (typeof text !== "string") return "";
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * 待機フィラー(「少々お待ちください」等)か判定する(純関数)。
 * AI は汎用フィラー→具体フィラーと複数の待機メッセージを送ることがあり、LINE では重複して見える。
 * 翻訳前の日本語で判定する。
 */
export function isFiller(text) {
  return typeof text === "string" && /お待ちください/.test(text);
}

/**
 * エスカレーション時に AI が返す「(オペレーター/担当者に)おつなぎします」系の前置きか(純関数)。
 * LINE では転送しない(フローが channel=line で受付+折り返し文言に差し替える)ため、この前置きは
 * 矛盾・二重になる。LINE 向けには push しない。フローの折り返し文言は「おつなぎ」を含まないので安全。
 */
export function isEscalationChatter(text) {
  return typeof text === "string" && /おつなぎ/.test(text);
}

/** AI/システム(=非 CUSTOMER)の実テキストメッセージか(純関数) */
export function isBotMessage(frame) {
  return Boolean(
    frame &&
      typeof frame.role === "string" &&
      frame.role !== "CUSTOMER" &&
      typeof frame.content === "string" &&
      frame.content.length > 0,
  );
}

/** WebSocket open の最大待機(ms)。超過時は reject して新規コンタクトで開き直す(45s ハング回避) */
export const WS_OPEN_TIMEOUT_MS = 8000;

/** 既定の WebSocket ファクトリ(Node 22 global WebSocket)。open するまで待って抽象を返す */
async function defaultConnectSocket(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch {
        /* noop */
      }
      reject(new Error(`WebSocket open timeout (${WS_OPEN_TIMEOUT_MS}ms)`));
    }, WS_OPEN_TIMEOUT_MS);
    ws.onopen = () => {
      clearTimeout(timer);
      resolve();
    };
    ws.onerror = (e) => {
      clearTimeout(timer);
      reject(new Error(`WebSocket open failed: ${e?.message ?? "error"}`));
    };
  });
  return {
    send: (data) => ws.send(data),
    onMessage: (cb) => {
      ws.onmessage = (event) => cb(typeof event.data === "string" ? event.data : String(event.data));
    },
    close: () => {
      try {
        ws.close();
      } catch {
        /* noop */
      }
    },
  };
}

/**
 * WS で subscribe 済みのソケットからメッセージを送り、AI 応答を quiet まで収集する。
 * 各 AI/システムメッセージは届いた順に onReply(text) で即座に処理する(LINE へ逐次 push)。
 *
 * quiet タイマーは「送信後に到着したメッセージ」でのみ arm する(送信直後に arm すると、
 * 実回答が来る前の思考時間で打ち切ってしまうため)。送信後に何も来なければ maxTimer で終了。
 *
 * @returns {Promise<void>} すべての onReply(push)の完了を待って解決する
 */
function collectReplies({ socket, participant, connectionToken, text, isNew, timing, onReply }) {
  return new Promise((resolve) => {
    let finished = false;
    let sent = false;
    let quietTimer = null;
    const pending = [];

    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(quietTimer);
      clearTimeout(maxTimer);
      clearTimeout(sendTimer);
      resolve(Promise.allSettled(pending));
    };
    const armQuiet = () => {
      clearTimeout(quietTimer);
      quietTimer = setTimeout(finish, timing.quietMs);
    };
    const doSend = () => {
      if (sent) return;
      sent = true;
      participant.sendMessage({
        ConnectionToken: connectionToken,
        ContentType: "text/plain",
        Content: text.slice(0, MAX_CONTENT_LENGTH),
      });
    };

    socket.onMessage((raw) => {
      if (finished) return;
      const frame = parseChatFrame(raw);
      if (!isBotMessage(frame)) return;
      if (sent) {
        // 送信後に届いた AI 応答だけを LINE へ push(フィラー→実回答の連鎖を待つ)
        pending.push(Promise.resolve(onReply(frame.content)).catch((e) => console.error("chat-turn: push 失敗:", e)));
        armQuiet();
      } else if (isNew) {
        // 送信前に届くのはフローの greeting(長い日英併記)。LINE では冗長なので push せず、
        // 送信のトリガーとしてのみ使う(リッチメニューが実質の歓迎表示)。
        doSend();
      }
    });

    const maxTimer = setTimeout(finish, timing.maxWaitMs);
    const sendTimer = setTimeout(doSend, isNew ? timing.newSendDelayMs : timing.reuseSendDelayMs);
  });
}

/**
 * 1 メッセージ分のチャットターンを実行する。
 *
 * @param {object} deps 注入依存(connect, participant, connectSocket, sessionStore,
 *   loadSecrets, pushMessage, translate, config, now, timing)
 * @param {{ lineUserId: string, text: string }} msg
 * @returns {Promise<string[]>} LINE へ push した AI 応答テキスト
 */
export async function runChatTurn(deps, msg) {
  const {
    connect,
    participant,
    connectSocket = defaultConnectSocket,
    pushMessage = defaultPushMessage,
    config,
    now = () => Math.floor(Date.now() / 1000),
    timing = DEFAULT_TIMING,
  } = deps;
  const sessionStore = deps.sessionStore ?? createSessionStore({ tableName: config.tableName });
  const loadSecrets = deps.loadSecrets ?? ((arn) => loadLineSecrets(arn));
  const translate = deps.translate ?? defaultTranslate;

  const startNew = async () => {
    const chat = await connect.startChatContact({
      InstanceId: config.instanceId,
      ContactFlowId: config.contactFlowId,
      ParticipantDetails: { DisplayName: "LINE User" },
      SupportedMessagingContentTypes: SUPPORTED_CONTENT_TYPES,
      Attributes: { channel: "line", lineUserId: msg.lineUserId },
    });
    return { contactId: chat.ContactId, participantToken: chat.ParticipantToken };
  };

  const nowS = now();
  const existing = await sessionStore.getSessionByUserId(msg.lineUserId);
  let isNew = !existing || Number(existing.expiresAt) <= nowS;
  let contactId = isNew ? null : existing.contactId;
  let participantToken = isNew ? null : existing.participantToken;

  if (isNew) ({ contactId, participantToken } = await startNew());

  // 多言語: 会話言語を解決(弱いシグナルはセッション言語を維持)。Lex 未対応言語(zh/ko 等)は
  // 受信を日本語へ翻訳して Connect へ渡し、AI の日本語応答を元言語へ翻訳して返す(ja/en は passthrough)。
  const userLang = resolveUserLang(msg.text, existing?.lang);
  const needTranslate = !PASSTHROUGH_LANGS.has(userLang);
  const textForConnect = needTranslate ? await translate(msg.text, userLang, "ja") : msg.text;

  // push に使うトークンは収集前に取得(応答は届いた順に逐次 push するため)
  const { channelAccessToken } = await loadSecrets(config.secretArn);
  const replies = [];
  let fillerPushed = false;
  const onReply = async (rawText) => {
    // LINE では転送しないため、AI の「(オペレーターに)おつなぎします」前置きは push しない(翻訳前判定)
    if (isEscalationChatter(rawText)) return;
    // 待機フィラーは 1 ターンにつき 1 つまで(2 つ目以降の「少々お待ちください」を抑制)。翻訳前に判定
    if (isFiller(rawText)) {
      if (fillerPushed) return;
      fillerPushed = true;
    }
    // zh/ko(needTranslate)は常に翻訳。en でも本文が日本語(フロー固定文・AI の日本語滑り)なら翻訳(P1-7)。
    const shouldLocalize = userLang !== "ja" && (needTranslate || detectLang(rawText) === "ja");
    const localized = shouldLocalize ? await translatePreserving(rawText, "ja", userLang, translate) : rawText;
    const text = formatReplyText(localized);
    if (!text) return; // 整形後に空になったら送らない
    replies.push(text);
    // URL(資料リンク等)を含む応答は Flex カード化(本文+「資料を見る」ボタン)。無ければ text。
    // いずれも「解決/終了・メニュー」クイックリプライを付与(LINE は最新メッセージの分だけ表示)
    const url = extractUrl(text);
    const message = url
      ? materialFlexMessage(text, url, replyQuickReply())
      : textMessage(text, replyQuickReply());
    await pushMessage({ to: msg.lineUserId, messages: [message] }, channelAccessToken);
  };

  /** 沈黙を出さないためのフォールバック(例外時・全リトライ後 0 件時)。元言語へ翻訳して push */
  const pushFallback = async () => {
    let text = FALLBACK_TEXT;
    if (userLang !== "ja") {
      try {
        text = await translate(FALLBACK_TEXT, "ja", userLang);
      } catch {
        text = FALLBACK_TEXT;
      }
    }
    try {
      await pushMessage(
        { to: msg.lineUserId, messages: [textMessage(text, replyQuickReply())] },
        channelAccessToken,
      );
    } catch (e) {
      console.error("chat-turn: フォールバック push 失敗:", e);
    }
  };

  let connectionToken;
  const connectAndCollect = async () => {
    const conn = await participant.createParticipantConnection({
      Type: ["WEBSOCKET", "CONNECTION_CREDENTIALS"],
      ParticipantToken: participantToken,
    });
    connectionToken = conn.ConnectionCredentials.ConnectionToken;
    const socket = await connectSocket(conn.Websocket.Url);
    try {
      socket.send(JSON.stringify({ topic: "aws/subscribe", content: { topics: ["aws/chat"] } }));
      await collectReplies({ socket, participant, connectionToken, text: textForConnect, isNew, timing, onReply });
    } finally {
      socket.close();
    }
  };

  // 接続〜収集を try でくくり、いかなる失敗でもユーザーに沈黙を返さない(P0-1)。
  try {
    // 1 回目(継続 or 新規)。継続コンタクトが失効して接続に失敗したら新規で開き直す。
    try {
      await connectAndCollect();
    } catch (error) {
      if (isNew) throw error;
      console.warn(`chat-turn: 継続コンタクト失効の可能性。新規作成に切替: ${error?.message ?? error}`);
      isNew = true;
      ({ contactId, participantToken } = await startNew());
      await connectAndCollect();
    }

    // 継続コンタクトが「接続はできたが無応答」(過去にエスカレーション等で自己応対を抜けた死んだ
    // コンタクト)の場合は、新規コンタクトで 1 回だけ開き直して再試行する。
    if (replies.length === 0 && !isNew) {
      console.warn("chat-turn: 継続コンタクトが無応答。新規コンタクトで再試行します");
      isNew = true;
      ({ contactId, participantToken } = await startNew());
      await connectAndCollect();
    }

    await sessionStore.putSession({
      lineUserId: msg.lineUserId,
      contactId,
      participantToken,
      connectionToken,
      lang: userLang, // 会話言語をピン留め(次ターンの弱いシグナルで維持する)
      expiresAt: now() + config.ttlSeconds,
    });
  } catch (error) {
    // 接続/送信/翻訳/セッション保存のいずれかで例外 → 沈黙にせずフォールバックを返す
    console.error(`chat-turn: ターン失敗。フォールバックを返します: ${error?.message ?? error}`);
    await pushFallback();
    return replies;
  }

  // 全リトライ後も 0 件(死んだコンタクト・AI 無応答・全メッセージが抑制対象等)なら謝罪を返す
  if (replies.length === 0) {
    await pushFallback();
  }

  return replies;
}
