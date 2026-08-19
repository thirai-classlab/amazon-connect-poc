/**
 * MCP ツール層: ツール名抽出・引数検証・Apex REST /bot/* へのディスパッチ(純関数中心)。
 *
 * - ツール名は AgentCore Gateway が context.clientContext.custom.bedrockAgentCoreToolName に
 *   "${target_name}___${tool_name}" 形式で渡す(extractToolName で末尾を取り出す)
 * - 各ツールのリクエストビルダーは入力を検証し { action, payload } を返す純関数
 * - ツールスキーマの正は tool-schema.json(Gateway target 登録用)。整合はテストで担保する
 * - faq-search は Apex ではなく Q in Connect(QueryAssistant)を検索する(deps.searchFaq)
 * - 書き込み系(create-case / create-viewing)の connectContactId は LLM 入力をヒントに
 *   qconnect セッションから解決する(deps.resolveConnectContactId。解決失敗時は null で続行し、
 *   書き込み自体を止めない)
 * - sms-otp は Phase 2 スコープのため NotImplemented スタブ
 *
 * 設計: docs/draft/mcp-agentcore-gateway-update.md §5-2 / docs/draft/bot-architecture-2026.md §2
 */

import { SALESFORCE_APEX_CALL_PHASE } from "./salesforce-client.mjs";
import { defaultSendEmail } from "./ses-client.mjs";

/** 入力引数の検証エラー(構造化エラー応答 InputValidationError に対応) */
export class ToolInputError extends Error {}

const TOOL_NAME_SEPARATOR = "___";
const SMS_OTP_TOOL_NAME = "sms-otp";
const SEND_DOC_TOOL_NAME = "send-doc";
const CREATE_CASE_TOOL_NAME = "create-case";
const CREATE_VIEWING_TOOL_NAME = "create-viewing";
const VIEWING_SLOTS_TOOL_NAME = "viewing-slots";
const FAQ_SEARCH_TOOL_NAME = "faq-search";
const HTTP_BAD_REQUEST = 400;

/**
 * 書き込み系ツール(connectContactId のセッション解決 + 延長タイムアウト・再試行禁止)。
 * タイムアウト時は Salesforce 側で書き込みが完了している可能性があるため、
 * ツール別の「済みの可能性・再実行禁止」メッセージ(WRITE_TIMEOUT_MESSAGES)を返す。
 */
const WRITE_TOOL_NAMES = new Set([CREATE_CASE_TOOL_NAME, CREATE_VIEWING_TOOL_NAME]);

/** clientContext.custom からセッション情報を拾うキーのパターン(例: bedrockAgentCoreSessionId) */
const SESSION_HINT_KEY_PATTERN = /session/i;

/**
 * create-case 専用の Apex fetch タイムアウト(ms)。
 * 実測(2026-08-09): アイドル org への初回 create-case は 8 秒を超えることがある
 * (Lambda コールド + org コールドで JWT 取得約 2 秒 + Apex 初回 8 秒超)。
 * 書き込み系はタイムアウト時に「失敗」と誤案内すると SF 側起票成功との不整合になるため、
 * Lambda timeout 25 秒・Connect 30 秒の内側で 15 秒まで延長する(再試行は禁止)。
 */
export const CREATE_CASE_FETCH_TIMEOUT_MS = 15000;

/**
 * 読み取り系(identify / unit-availability / send-doc)の Apex fetch タイムアウト(ms)。
 * 実測(2026-08-10 dev org): token 取得 1.2〜7.1 秒(まれに 8 秒超でタイムアウト)/
 * 読み取り Apex は通常 0.2〜0.4 秒・まれに 5.0〜5.7 秒のスパイク。CloudWatch 実績(直近 72h)は
 * p50 622ms / p90 4.8 秒 / 遅い成功が 9.9〜10.2 秒(token 約 2 秒 + Apex 8 秒前後)。
 * 9 秒は観測された単発スパイクと遅い token 取得を内側に収める値
 * (旧既定 8 秒では 4 ラン中 2 回タイムアウトした回帰実績への対策)。
 */
export const READ_FETCH_TIMEOUT_MS = 9000;

/**
 * 読み取り再試行に必要な残り時間 = READ_FETCH_TIMEOUT_MS + このマージン(ms)。
 * マージンは再試行時の token 再取得(セッション未キャッシュ時・実測 1.2〜1.4 秒)と
 * 応答整形・Gateway 往復分。ガードにより最悪ケースでも Lambda 25 秒予算の内側で応答する。
 */
const READ_RETRY_MARGIN_MS = 2000;

/**
 * create-case の Apex 呼び出しフェーズでタイムアウトした場合の応答。
 * リクエストは Salesforce に到達済みのため、起票は完了している可能性がある。
 * AI agent が「失敗しました」と断定したり再実行して二重起票することを防ぐ
 * (Apex 側の冪等化 = ConnectContactId__c + Subject の 10 分重複排除と二段構え)。
 */
const CREATE_CASE_TIMEOUT_MESSAGE =
  "受付処理に時間がかかっています。受付済みの可能性があるため、同じ内容でこのツールを再実行しないでください。" +
  "お客様には「受付処理に時間がかかっているため、受付状況を確認のうえ担当者からご連絡します」と案内してください。";

const CREATE_VIEWING_TIMEOUT_MESSAGE =
  "予約処理に時間がかかっています。予約済みの可能性があるため、同じ内容でこのツールを再実行しないでください。" +
  "お客様には「予約処理に時間がかかっているため、予約状況を確認のうえ担当者からご連絡します」と案内してください。";

/** 書き込み系ツールが Apex 到達後にタイムアウトした場合の応答メッセージ(ツール別) */
const WRITE_TIMEOUT_MESSAGES = Object.freeze({
  [CREATE_CASE_TOOL_NAME]: CREATE_CASE_TIMEOUT_MESSAGE,
  [CREATE_VIEWING_TOOL_NAME]: CREATE_VIEWING_TIMEOUT_MESSAGE,
});

/** viewing-slots の date(YYYY-MM-DD)パターン(Apex 側 BotViewingService の date 検証と対) */
const SLOT_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * E.164 電話番号パターン。
 * Apex 側 BotIdentifyService.E164_PATTERN および tool-schema.json の phoneE164 description と
 * 一致することをテスト(tools.test.mjs)で担保している(三重管理のドリフト防止)。
 */
export const E164_PATTERN = /^\+[1-9][0-9]{6,14}$/;

/**
 * 請求年月(YYYY-MM)パターン。Apex 側 BotRentStatusService.BILLING_MONTH_PATTERN と対
 * (整合は tool-schema.json の description テストで担保)。
 */
export const BILLING_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * 資料表示ページ(Vercel)の既定ベース URL。VERCEL_BASE_URL 環境変数で上書きできる。
 * send-doc 応答に materialUrl(= `${base}/u/${unitId}`)として合成し、
 * チャネル側(チャット=リンク提示 / 音声=SES メール送信)が相手に届ける。
 */
const DEFAULT_VERCEL_BASE_URL = "https://pmc-poc-demo.vercel.app";

/** 環境変数 VERCEL_BASE_URL を読み、末尾スラッシュを除去して正規化する(未設定時は既定値) */
function resolveVercelBaseUrl() {
  const raw = process.env.VERCEL_BASE_URL;
  const base = typeof raw === "string" && raw.trim() !== "" ? raw.trim() : DEFAULT_VERCEL_BASE_URL;
  return base.replace(/\/+$/, "");
}

/**
 * send-doc の成功応答に materialUrl(資料表示ページの URL)を不変合成する。
 * Apex が部屋を特定できた(data.unit.id あり)場合のみ付与し、
 * 未特定・候補提示・did-you-mean(unit.id 無し)の応答には付けない。
 *
 * @param {object} response toToolResponse の戻り({ success, data } など)
 * @returns {object} materialUrl を加えた新しい応答(条件を満たさなければ元のまま返す)
 */
function withMaterialUrl(response) {
  const data = response?.data;
  const unitId = data?.unit?.id;
  if (response?.success !== true || data === null || typeof data !== "object" || !unitId) {
    return response;
  }
  return {
    ...response,
    data: { ...data, materialUrl: `${resolveVercelBaseUrl()}/u/${unitId}` },
  };
}

/** 資料リンク案内メールの件名 */
const SEND_DOC_EMAIL_SUBJECT = "【デモ管理会社】ご依頼の資料のご案内";

/** 資料リンク案内メール本文の導入句(materialUrl を末尾に連結する) */
const SEND_DOC_EMAIL_INTRO = "ご依頼の資料はこちらでご確認いただけます: ";

/**
 * 簡易メールアドレス検証(RFC 完全準拠ではなく、明らかな不正を弾く最小パターン)。
 * 不正でも資料照会自体は失敗させない(送信をスキップするためだけに使う)。
 */
export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** env を読み、trim 後に空でなければ返す(未設定・空文字は undefined) */
function resolveNonEmptyEnv(name) {
  const raw = process.env[name];
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : undefined;
}

/**
 * 資料リンク(materialUrl)を宛先へ SES メール送信し、結果フィールドを返す(グレースフル)。
 * SES_SENDER 未設定なら送信せず not-configured、送信例外は send-failed を返す
 * (いずれも throw せず、send-doc の照会応答は成功のまま保つ)。
 *
 * @param {string} recipientEmail 送信先メール(呼び出し側で簡易検証済み)
 * @param {string} materialUrl 資料表示ページ URL
 * @param {(input: object) => Promise<unknown>} sendEmail SendEmail 実装(テストで注入)
 * @returns {Promise<{ emailSent: boolean, emailReason?: string, sentTo?: string }>}
 *   sentTo は送信成功時の実宛先(サンドボックス上書き適用後)。呼び出し側のログ記録に使う(応答には混ぜない)。
 */
async function sendMaterialEmail(recipientEmail, materialUrl, sendEmail) {
  const sender = resolveNonEmptyEnv("SES_SENDER");
  if (sender === undefined) {
    return { emailSent: false, emailReason: "not-configured" };
  }
  // サンドボックス検証期間(ドメイン DKIM 検証・本番アクセス未完)は、宛先を検証済みアドレスに固定する。
  // 本来の宛先(顧客が指定/確認したメール)は本文に注記して、検証者がどの依頼への送信かを判別できるようにする。
  const overrideTo = resolveNonEmptyEnv("SES_SANDBOX_OVERRIDE_TO");
  const actualTo = overrideTo ?? recipientEmail;
  const overrideNote =
    overrideTo === undefined ? "" : `【サンドボックス検証: 本来の宛先 ${recipientEmail}】\n`;
  try {
    const textBody = `${overrideNote}${SEND_DOC_EMAIL_INTRO}${materialUrl}`;
    const htmlBody = `${overrideTo === undefined ? "" : `<p>【サンドボックス検証: 本来の宛先 ${recipientEmail}】</p>`}<p>${SEND_DOC_EMAIL_INTRO}<a href="${materialUrl}">${materialUrl}</a></p>`;
    await sendEmail(
      pruneUndefined({
        FromEmailAddress: sender,
        Destination: { ToAddresses: [actualTo] },
        Content: {
          Simple: {
            Subject: { Data: SEND_DOC_EMAIL_SUBJECT, Charset: "UTF-8" },
            Body: {
              Text: { Data: textBody, Charset: "UTF-8" },
              Html: { Data: htmlBody, Charset: "UTF-8" },
            },
          },
        },
        ConfigurationSetName: resolveNonEmptyEnv("SES_CONFIGURATION_SET"),
      }),
    );
    return { emailSent: true, sentTo: actualTo };
  } catch (error) {
    console.error("send-doc: 資料リンクのメール送信に失敗しました(照会応答は成功のまま返します):", error);
    return { emailSent: false, emailReason: "send-failed" };
  }
}

/**
 * send-doc 応答に materialUrl を合成し、宛先メール(有効な recipientEmail)かつ materialUrl があるときのみ
 * SES メールを実送信して結果(emailSent / emailReason)を不変合成する。
 * チャット(recipientEmail 無し)・部屋未特定(materialUrl 無し)では email 関連フィールドを付けない。
 *
 * @param {object} response toToolResponse の戻り
 * @param {string|undefined} recipientEmail request.payload の検証済み recipientEmail(無ければ undefined)
 * @param {{ sendEmail?: (input: object) => Promise<unknown> }} deps
 * @returns {Promise<object>}
 */
async function decorateSendDoc(response, recipientEmail, deps) {
  const withUrl = withMaterialUrl(response);
  const materialUrl = withUrl?.data?.materialUrl;
  if (recipientEmail === undefined || !materialUrl) {
    return withUrl;
  }
  const sendEmail = deps.sendEmail ?? defaultSendEmail;
  // sentTo は実宛先(ログ記録用)。応答データには混ぜず emailResult(emailSent/emailReason)だけを合成する。
  const { sentTo, ...emailResult } = await sendMaterialEmail(recipientEmail, materialUrl, sendEmail);
  if (emailResult.emailSent === true) {
    // 送信成功時のみ、送信内容を Salesforce(EmailLog__c)へ best-effort で記録する。
    await logSentMaterialEmail(deps.callBotApi, {
      to: sentTo,
      materialUrl,
      propertyName: withUrl.data?.unit?.propertyName,
    });
  }
  return { ...withUrl, data: { ...withUrl.data, ...emailResult } };
}

/**
 * 資料メール送信の記録(/bot/log-email)を best-effort で行う。
 * ログ失敗は send-doc の照会・送信結果に影響させない(握りつぶして続行する)。
 *
 * @param {(action: string, payload: object) => Promise<unknown>} callBotApi
 * @param {{ to?: string, materialUrl: string, propertyName?: string }} record
 */
async function logSentMaterialEmail(callBotApi, { to, materialUrl, propertyName }) {
  if (typeof callBotApi !== "function") {
    return;
  }
  try {
    await callBotApi(
      "log-email",
      pruneUndefined({
        to,
        subject: SEND_DOC_EMAIL_SUBJECT,
        materialUrl,
        propertyName,
        status: "sent",
      }),
    );
  } catch (error) {
    console.error(
      "send-doc: 送信メールログ(log-email)の記録に失敗しました(メール送信自体は成功しています):",
      error,
    );
  }
}

// ---------------------------------------------------------------------------
// 引数取得ユーティリティ(Apex 側 BotParams と対になる境界検証)
// ---------------------------------------------------------------------------

function coerceToString(value) {
  if (typeof value === "string") {
    return value.trim();
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return undefined;
}

function optString(input, key) {
  const raw = input?.[key];
  if (raw === undefined || raw === null) {
    return undefined;
  }
  const value = coerceToString(raw);
  if (value === undefined) {
    throw new ToolInputError(`${key} は文字列で指定してください。`);
  }
  return value === "" ? undefined : value;
}

function requireString(input, key) {
  const value = optString(input, key);
  if (value === undefined) {
    throw new ToolInputError(`${key} は必須です。`);
  }
  return value;
}

function requirePhoneE164(input) {
  const phoneE164 = requireString(input, "phoneE164");
  if (!E164_PATTERN.test(phoneE164)) {
    throw new ToolInputError(
      `phoneE164 は E.164 形式(例: +819012345678)で指定してください: ${phoneE164}`,
    );
  }
  return phoneE164;
}

/**
 * Salesforce レコード ID(15/18 桁英数)パターン。
 * AI が部屋番号(例: 101)を unitId に入れるケースの防波堤(Apex の toId 400 で起票を落とさない)。
 */
const SALESFORCE_ID_PATTERN = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/;

/**
 * recordType の軽い正規化: NFKC(全角英数・全角空白の吸収)+ trim。
 * 別名(修理・水漏れ等)の解決は Apex BotCaseService.RECORD_TYPE_ALIASES が担う。
 */
function normalizeRecordType(value) {
  return value.normalize("NFKC").trim();
}

/**
 * create-case の任意項目 unitId: レコード ID 形式でない値は警告ログのみで無視し、起票を続行する。
 * (バリデーションエラーで起票全体を無音失敗させない)
 */
function sanitizeUnitId(value) {
  if (value === undefined || SALESFORCE_ID_PATTERN.test(value)) {
    return value;
  }
  console.warn(
    `create-case: unitId がレコード ID 形式(15/18 桁英数)ではないため無視して起票を続行します: ${value}`,
  );
  return undefined;
}

/**
 * create-case の任意項目 callbackRequestedAt: ISO8601 として解釈できない値は
 * 警告ログのみで無視し、起票を続行する(同上)。
 */
function sanitizeCallbackRequestedAt(value) {
  if (value === undefined || !Number.isNaN(Date.parse(value))) {
    return value;
  }
  console.warn(
    `create-case: callbackRequestedAt が ISO8601 ではないため無視して起票を続行します: ${value}`,
  );
  return undefined;
}

/** undefined 値のキーを取り除いた新しいオブジェクトを返す(不変) */
function pruneUndefined(payload) {
  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined),
  );
}

// ---------------------------------------------------------------------------
// ツール別リクエストビルダー(純関数): 入力検証 → { action, payload }
// ---------------------------------------------------------------------------

function buildIdentifyRequest(input) {
  return { action: "identify", payload: { phoneE164: requirePhoneE164(input) } };
}

function buildUnitAvailabilityRequest(input) {
  return {
    action: "unit-availability",
    payload: pruneUndefined({
      propertyName: requireString(input, "propertyName"),
      roomNumber: optString(input, "roomNumber"),
    }),
  };
}

function buildCreateCaseRequest(input) {
  return {
    action: "create-case",
    payload: pruneUndefined({
      // LLM 入力の connectContactId はセッション特定のヒント(省略可)。
      // dispatchTool が qconnect セッション解決後の実 ContactId に差し替える
      connectContactId: optString(input, "connectContactId"),
      recordType: normalizeRecordType(requireString(input, "recordType")),
      subject: requireString(input, "subject"),
      description: optString(input, "description"),
      contactId: optString(input, "contactId"),
      // 任意項目の書式不良は無視して起票を続行する(バリデーションで起票を無音失敗させない)
      unitId: sanitizeUnitId(optString(input, "unitId")),
      callbackRequestedAt: sanitizeCallbackRequestedAt(optString(input, "callbackRequestedAt")),
      channel: optString(input, "channel"),
    }),
  };
}

function buildSendDocRequest(input) {
  const unitId = optString(input, "unitId");
  const propertyName = optString(input, "propertyName");
  const roomNumber = optString(input, "roomNumber");
  if (unitId === undefined && (propertyName === undefined || roomNumber === undefined)) {
    throw new ToolInputError("unitId、または propertyName と roomNumber の両方を指定してください。");
  }
  // recipientEmail は任意(音声で identify 済み顧客の email、または相手に確認したメールが渡る)。
  // 簡易メール検証に一致するときだけ payload に載せ、SES メール実送信のトリガとする。
  // 不正な値は資料照会自体を落とさないため無視する(バリデーションで無音失敗させない方針)。
  const recipientEmail = optString(input, "recipientEmail");
  const validRecipientEmail =
    recipientEmail !== undefined && EMAIL_PATTERN.test(recipientEmail) ? recipientEmail : undefined;
  return {
    action: "send-doc",
    payload: pruneUndefined({ unitId, propertyName, roomNumber, recipientEmail: validRecipientEmail }),
  };
}

/**
 * rent-status(Phase 1.5): identify で特定済みの顧客専用の家賃請求照会。
 * contactId 必須(未指定は Apex に到達させず InputValidationError = 個人情報保護の一段目)。
 * 金銭の変更操作 API は存在しない(設計 §3-2 構造的排除)。
 */
function buildRentStatusRequest(input) {
  const contactId = optString(input, "contactId");
  if (contactId === undefined) {
    throw new ToolInputError(
      "contactId は必須です。identify で特定済みの顧客の contactId を指定してください(未特定の相手には請求情報を回答できません)。",
    );
  }
  const billingMonth = optString(input, "billingMonth");
  if (billingMonth !== undefined && !BILLING_MONTH_PATTERN.test(billingMonth)) {
    throw new ToolInputError(
      `billingMonth は YYYY-MM 形式(例: 2026-08)で指定してください: ${billingMonth}`,
    );
  }
  return { action: "rent-status", payload: pruneUndefined({ contactId, billingMonth }) };
}

/** property-rule(Phase 1.5): propertyId または contactId(契約物件から解決)で物件ルールを照会 */
function buildPropertyRuleRequest(input) {
  const propertyId = optString(input, "propertyId");
  const contactId = optString(input, "contactId");
  if (propertyId === undefined && contactId === undefined) {
    throw new ToolInputError(
      "propertyId、または contactId(契約中の物件から解決)のいずれかを指定してください。",
    );
  }
  return {
    action: "property-rule",
    payload: pruneUndefined({ propertyId, contactId, ruleType: optString(input, "ruleType") }),
  };
}

/**
 * sms-otp は Phase 2 スコープの NotImplemented スタブだが、スキーマ上 phoneE164 は required のため
 * スタブでも入力契約(検証)は守る。Phase 2 実装時はこのビルダーをそのまま使える。
 */
function buildSmsOtpRequest(input) {
  return { action: SMS_OTP_TOOL_NAME, payload: { phoneE164: requirePhoneE164(input) } };
}

/** faq-search は Apex ではなく qconnect QueryAssistant を呼ぶ(dispatchTool 内で分岐) */
function buildFaqSearchRequest(input) {
  return { action: FAQ_SEARCH_TOOL_NAME, payload: { query: requireString(input, "query") } };
}

/** viewing-slots: 内見の空き枠照会(unitId、または propertyId / propertyName + 任意 roomNumber) */
function buildViewingSlotsRequest(input) {
  const unitId = optString(input, "unitId");
  const propertyId = optString(input, "propertyId");
  const propertyName = optString(input, "propertyName");
  if (unitId === undefined && propertyId === undefined && propertyName === undefined) {
    throw new ToolInputError("unitId、または propertyId / propertyName のいずれかを指定してください。");
  }
  const date = optString(input, "date");
  if (date !== undefined && !SLOT_DATE_PATTERN.test(date)) {
    throw new ToolInputError(`date は YYYY-MM-DD 形式(例: 2026-08-11)で指定してください: ${date}`);
  }
  return {
    action: VIEWING_SLOTS_TOOL_NAME,
    payload: pruneUndefined({
      unitId,
      propertyId,
      propertyName,
      roomNumber: optString(input, "roomNumber"),
      date,
    }),
  };
}

/**
 * create-viewing: 内見の仮予約作成(書き込み系)。
 * unitId は予約先の特定に必須のため、create-case と違いレコード ID 形式でない値は
 * 無視せず InputValidationError で弾く(誤った部屋への予約を作らない)。
 */
function buildCreateViewingRequest(input) {
  const unitId = requireString(input, "unitId");
  if (!SALESFORCE_ID_PATTERN.test(unitId)) {
    throw new ToolInputError(
      `unitId はレコード ID 形式(15/18 桁英数)で指定してください(viewing-slots / unit-availability の結果の id を使う): ${unitId}`,
    );
  }
  const startAt = requireString(input, "startAt");
  if (Number.isNaN(Date.parse(startAt))) {
    throw new ToolInputError(
      `startAt は ISO8601 形式(例: 2026-08-11T15:00:00+09:00)で指定してください: ${startAt}`,
    );
  }
  return {
    action: CREATE_VIEWING_TOOL_NAME,
    payload: pruneUndefined({
      // LLM 入力の connectContactId はセッション特定のヒント(省略可)。
      // dispatchTool が qconnect セッション解決後の実 ContactId に差し替える
      connectContactId: optString(input, "connectContactId"),
      unitId,
      startAt,
      visitorName: optString(input, "visitorName"),
      visitorPhone: optString(input, "visitorPhone"),
      channel: optString(input, "channel"),
    }),
  };
}

/**
 * link-email(電話番号 ↔ メールの紐づけ登録)。音声で資料送付先メールをヒアリングした際に、
 * 発信者番号とメールを Contact に upsert する。phoneE164 / email 必須。
 */
function buildLinkEmailRequest(input) {
  const phoneE164 = optString(input, "phoneE164");
  if (phoneE164 === undefined || !E164_PATTERN.test(phoneE164)) {
    throw new ToolInputError(
      "phoneE164 は必須で、E.164 形式(例: +819012345678)で指定してください。",
    );
  }
  const email = optString(input, "email");
  if (email === undefined || !EMAIL_PATTERN.test(email)) {
    throw new ToolInputError("email は必須で、有効なメールアドレスを指定してください。");
  }
  return { action: "link-email", payload: { phoneE164, email } };
}

const REQUEST_BUILDERS = Object.freeze({
  identify: buildIdentifyRequest,
  "unit-availability": buildUnitAvailabilityRequest,
  "create-case": buildCreateCaseRequest,
  "send-doc": buildSendDocRequest,
  "rent-status": buildRentStatusRequest,
  "property-rule": buildPropertyRuleRequest,
  [VIEWING_SLOTS_TOOL_NAME]: buildViewingSlotsRequest,
  [CREATE_VIEWING_TOOL_NAME]: buildCreateViewingRequest,
  [FAQ_SEARCH_TOOL_NAME]: buildFaqSearchRequest,
  [SMS_OTP_TOOL_NAME]: buildSmsOtpRequest,
  "link-email": buildLinkEmailRequest,
});

/** ディスパッチ可能な全ツール名(tool-schema.json と一致することをテストで担保) */
export const TOOL_NAMES = Object.freeze(Object.keys(REQUEST_BUILDERS));

// ---------------------------------------------------------------------------
// ツール名抽出・ディスパッチ
// ---------------------------------------------------------------------------

/**
 * AgentCore Gateway が渡すツール名("target___tool" 形式)からツール名を取り出す。
 *
 * @param {object} context Lambda context
 * @returns {string} ツール名
 * @throws {ToolInputError} ツール名が取得できない場合
 */
export function extractToolName(context) {
  const raw = context?.clientContext?.custom?.bedrockAgentCoreToolName;
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new ToolInputError(
      "context.clientContext.custom.bedrockAgentCoreToolName からツール名を取得できませんでした。" +
        "AgentCore Gateway の Lambda target 経由で呼び出してください。",
    );
  }
  const separatorIndex = raw.lastIndexOf(TOOL_NAME_SEPARATOR);
  return separatorIndex === -1 ? raw : raw.slice(separatorIndex + TOOL_NAME_SEPARATOR.length);
}

/**
 * Lambda context の clientContext.custom からセッション情報らしき値を抽出する(純関数)。
 * Gateway が渡すセッション系キー(例: bedrockAgentCoreSessionId)があれば、
 * LLM 入力の connectContactId ヒントより優先して create-case のセッション解決に使う。
 *
 * @param {object} context Lambda context
 * @returns {string[]} セッションヒント(非空文字列のみ・キー名昇順ではなく出現順)
 */
export function extractSessionHints(context) {
  const custom = context?.clientContext?.custom;
  if (custom === null || typeof custom !== "object") {
    return [];
  }
  return Object.entries(custom)
    .filter(
      ([key, value]) =>
        SESSION_HINT_KEY_PATTERN.test(key) && typeof value === "string" && value.trim() !== "",
    )
    .map(([, value]) => value.trim());
}

/** Apex REST の統一エンベロープ { success, data, error } を Gateway 応答へ変換する */
function toToolResponse(status, envelope) {
  const isEnvelopeObject = envelope !== null && typeof envelope === "object" && !Array.isArray(envelope);
  if (isEnvelopeObject && envelope.success === true) {
    return { success: true, data: envelope.data ?? null };
  }
  const apexError =
    isEnvelopeObject && typeof envelope.error === "string" && envelope.error !== ""
      ? envelope.error
      : `Salesforce API エラー(HTTP ${status})`;
  return {
    success: false,
    error: apexError,
    errorType: status === HTTP_BAD_REQUEST ? "SalesforceValidationError" : "SalesforceServerError",
  };
}

/**
 * 冪等な読み取り呼び出しをタイムアウト時に 1 回だけ再試行する。
 * 実測(2026-08-10): タイムアウト直後の再試行は token 1.4 秒 + Apex 1 秒未満で成功しており、
 * コールド org の単発スパイクに有効。残り時間(Lambda context)が
 * READ_FETCH_TIMEOUT_MS + READ_RETRY_MARGIN_MS に満たない場合は再試行せず伝播し、
 * Lambda 25 秒予算の内側で構造化エラー(index.mjs)を返す。
 * getRemainingTimeMs 未注入時も再試行しない(安全側の既定)。
 *
 * @param {string} toolName ログ用ツール名
 * @param {() => Promise<T>} callOnce 冪等な読み取り呼び出し
 * @param {(() => number)|undefined} getRemainingTimeMs Lambda 実行の残り時間 ms
 * @returns {Promise<T>}
 * @template T
 */
async function callReadWithRetry(toolName, callOnce, getRemainingTimeMs) {
  try {
    return await callOnce();
  } catch (error) {
    const canRetry =
      error?.name === "TimeoutError" &&
      typeof getRemainingTimeMs === "function" &&
      getRemainingTimeMs() >= READ_FETCH_TIMEOUT_MS + READ_RETRY_MARGIN_MS;
    if (!canRetry) {
      throw error;
    }
    console.warn(`${toolName}: タイムアウトしたため 1 回だけ再試行します:`, error?.message ?? error);
    return callOnce();
  }
}

/**
 * 書き込み系ツール(create-case / create-viewing)の connectContactId をセッション解決する
 * (失敗しても throw しない)。clientContext 由来のセッションヒントを先頭、LLM 入力のヒントを末尾に渡す。
 *
 * @returns {Promise<string|null>} 解決した実 Connect ContactId(失敗時 null)
 */
async function resolveContactIdSafely(toolName, { resolveConnectContactId, sessionHints }, llmHint) {
  const hints = [...(sessionHints ?? []), ...(llmHint === undefined ? [] : [llmHint])];
  if (typeof resolveConnectContactId !== "function") {
    console.error(`${toolName}: resolveConnectContactId 未注入のため connectContactId=null で続行します`);
    return null;
  }
  try {
    return await resolveConnectContactId({ hints });
  } catch (error) {
    // 解決失敗で書き込みを止めない(ConnectContactId__c は null で登録する)
    console.error(`${toolName}: セッション解決で例外(null で続行します):`, error);
    return null;
  }
}

/**
 * ツール名で各実装へディスパッチする。
 * 既知のエラー(未知ツール・引数検証・Apex エラー)は構造化応答で返し、
 * 予期しない例外(ネットワーク等)は握りつぶさず呼び出し元へ伝播させる。
 *
 * @param {string} toolName extractToolName で取り出したツール名
 * @param {object} input ツール引数(Gateway からの event そのもの)
 * @param {{
 *   callBotApi: (action: string, payload: object) => Promise<{ status: number, envelope: unknown }>,
 *   searchFaq?: (query: string) => Promise<object>,
 *   resolveConnectContactId?: (params: { hints: string[] }) => Promise<string|null>,
 *   sessionHints?: string[],
 *   getRemainingTimeMs?: () => number,
 *   sendEmail?: (input: object) => Promise<unknown>,
 * }} deps getRemainingTimeMs: Lambda 実行の残り時間 ms(読み取り再試行の予算ガード。未注入なら再試行しない)。
 *   sendEmail: send-doc の資料リンク SES メール送信(未注入なら ses-client の既定実装。テストで注入)
 * @returns {Promise<object>} Gateway がパース可能な JSON 応答
 */
export async function dispatchTool(toolName, input, deps) {
  const { callBotApi, searchFaq } = deps;
  const buildRequest = REQUEST_BUILDERS[toolName];
  if (!buildRequest) {
    return {
      success: false,
      error: `不明なツールです: ${toolName}(利用可能: ${TOOL_NAMES.join(" / ")})`,
      errorType: "UnknownTool",
    };
  }

  let request;
  try {
    request = buildRequest(input ?? {});
  } catch (error) {
    if (error instanceof ToolInputError) {
      return { success: false, error: error.message, errorType: "InputValidationError" };
    }
    throw error;
  }

  if (toolName === SMS_OTP_TOOL_NAME) {
    return {
      success: false,
      error: "SMS ワンタイムパスワードは Phase 2 で提供予定です。現在は利用できません。",
      errorType: "NotImplemented",
    };
  }

  // faq-search は Apex ではなく Q in Connect(QueryAssistant)を検索する(冪等な読み取り)
  if (toolName === FAQ_SEARCH_TOOL_NAME) {
    const data = await callReadWithRetry(
      toolName,
      () => searchFaq(request.payload.query),
      deps.getRemainingTimeMs,
    );
    return { success: true, data };
  }

  const isWriteTool = WRITE_TOOL_NAMES.has(toolName);
  if (isWriteTool) {
    const { connectContactId: llmHint, ...payloadRest } = request.payload;
    const resolved = await resolveContactIdSafely(toolName, deps, llmHint);
    request = {
      ...request,
      payload: pruneUndefined({ ...payloadRest, connectContactId: resolved ?? undefined }),
    };
  }
  try {
    // 読み取り系は 9 秒 + タイムアウト時 1 回だけ再試行(書き込み系 create-case / create-viewing は 15 秒・再試行禁止)
    const { status, envelope } = isWriteTool
      ? await callBotApi(request.action, request.payload, {
          fetchTimeoutMs: CREATE_CASE_FETCH_TIMEOUT_MS,
        })
      : await callReadWithRetry(
          toolName,
          () => callBotApi(request.action, request.payload, { fetchTimeoutMs: READ_FETCH_TIMEOUT_MS }),
          deps.getRemainingTimeMs,
        );
    const response = toToolResponse(status, envelope);
    // send-doc は Apex が部屋を特定できた場合のみ materialUrl を合成し、
    // 宛先メール(有効な recipientEmail)なら資料リンクを SES メール実送信する(結果は emailSent で返す)
    return toolName === SEND_DOC_TOOL_NAME
      ? decorateSendDoc(response, request.payload.recipientEmail, deps)
      : response;
  } catch (error) {
    // 書き込み系が Apex 到達後に中断した場合のみ「済みの可能性」を返す。
    // トークン取得フェーズ(書き込み前で安全)や照会系ツールのタイムアウトは
    // index.mjs の汎用タイムアウト処理(再試行案内)に任せる。
    const isAmbiguousWriteTimeout =
      isWriteTool &&
      error?.name === "TimeoutError" &&
      error.salesforcePhase === SALESFORCE_APEX_CALL_PHASE;
    if (isAmbiguousWriteTimeout) {
      console.error(`${toolName} timed out after reaching Salesforce (outcome unknown):`, error);
      return { success: false, error: WRITE_TIMEOUT_MESSAGES[toolName], errorType: "TimeoutError" };
    }
    throw error;
  }
}
