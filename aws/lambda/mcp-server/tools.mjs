/**
 * MCP ツール層: ツール名抽出・引数検証・Apex REST /bot/* へのディスパッチ(純関数中心)。
 *
 * - ツール名は AgentCore Gateway が context.clientContext.custom.bedrockAgentCoreToolName に
 *   "${target_name}___${tool_name}" 形式で渡す(extractToolName で末尾を取り出す)
 * - 各ツールのリクエストビルダーは入力を検証し { action, payload } を返す純関数
 * - ツールスキーマの正は tool-schema.json(Gateway target 登録用)。整合はテストで担保する
 * - sms-otp は Phase 2 スコープのため NotImplemented スタブ
 *
 * 設計: docs/draft/mcp-agentcore-gateway-update.md §5-2 / docs/draft/bot-architecture-2026.md §2
 */

/** 入力引数の検証エラー(構造化エラー応答 InputValidationError に対応) */
export class ToolInputError extends Error {}

const TOOL_NAME_SEPARATOR = "___";
const SMS_OTP_TOOL_NAME = "sms-otp";
const HTTP_BAD_REQUEST = 400;

/**
 * E.164 電話番号パターン。
 * Apex 側 BotIdentifyService.E164_PATTERN および tool-schema.json の phoneE164 description と
 * 一致することをテスト(tools.test.mjs)で担保している(三重管理のドリフト防止)。
 */
export const E164_PATTERN = /^\+[1-9][0-9]{6,14}$/;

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

function validateCallbackRequestedAt(value) {
  if (value === undefined) {
    return undefined;
  }
  if (Number.isNaN(Date.parse(value))) {
    throw new ToolInputError(
      `callbackRequestedAt は ISO8601 形式(例: 2026-08-10T10:00:00+09:00)で指定してください: ${value}`,
    );
  }
  return value;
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
      connectContactId: requireString(input, "connectContactId"),
      recordType: requireString(input, "recordType"),
      subject: requireString(input, "subject"),
      description: optString(input, "description"),
      contactId: optString(input, "contactId"),
      unitId: optString(input, "unitId"),
      callbackRequestedAt: validateCallbackRequestedAt(optString(input, "callbackRequestedAt")),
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
  return { action: "send-doc", payload: pruneUndefined({ unitId, propertyName, roomNumber }) };
}

/**
 * sms-otp は Phase 2 スコープの NotImplemented スタブだが、スキーマ上 phoneE164 は required のため
 * スタブでも入力契約(検証)は守る。Phase 2 実装時はこのビルダーをそのまま使える。
 */
function buildSmsOtpRequest(input) {
  return { action: SMS_OTP_TOOL_NAME, payload: { phoneE164: requirePhoneE164(input) } };
}

const REQUEST_BUILDERS = Object.freeze({
  identify: buildIdentifyRequest,
  "unit-availability": buildUnitAvailabilityRequest,
  "create-case": buildCreateCaseRequest,
  "send-doc": buildSendDocRequest,
  [SMS_OTP_TOOL_NAME]: buildSmsOtpRequest,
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
 * ツール名で各実装へディスパッチする。
 * 既知のエラー(未知ツール・引数検証・Apex エラー)は構造化応答で返し、
 * 予期しない例外(ネットワーク等)は握りつぶさず呼び出し元へ伝播させる。
 *
 * @param {string} toolName extractToolName で取り出したツール名
 * @param {object} input ツール引数(Gateway からの event そのもの)
 * @param {{ callBotApi: (action: string, payload: object) => Promise<{ status: number, envelope: unknown }> }} deps
 * @returns {Promise<object>} Gateway がパース可能な JSON 応答
 */
export async function dispatchTool(toolName, input, { callBotApi }) {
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

  const { status, envelope } = await callBotApi(request.action, request.payload);
  return toToolResponse(status, envelope);
}
