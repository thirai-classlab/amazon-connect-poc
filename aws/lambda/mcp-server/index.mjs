/**
 * mcp-server Lambda: Connect AI agents 用 MCP ツール実装(AgentCore Gateway の Lambda target)。
 *
 * Gateway が MCP の tools/call を通常の Lambda 呼び出しへ変換するため、MCP プロトコル実装は不要。
 *   - event   = ツール引数のマップ(tool-schema.json の inputSchema どおり)
 *   - ツール名 = context.clientContext.custom.bedrockAgentCoreToolName("target___tool" 形式)
 *
 * ツール: identify / unit-availability / create-case / send-doc / rent-status / property-rule /
 * viewing-slots / create-viewing / faq-search(+ sms-otp は Phase 2 スタブ)。
 * Salesforce へは JWT Bearer(Secrets Manager: SALESFORCE_SECRET_ARN)で認証し
 * Apex REST /services/apexrest/bot/* を呼ぶ。faq-search と書き込み系のセッション解決は
 * Q in Connect(qconnect / env: ASSISTANT_ID)を呼ぶ。応答は常に構造化 JSON
 * ({ success, data } または { success:false, error, errorType })で返し、例外を握りつぶさない。
 *
 * 設計: docs/draft/mcp-agentcore-gateway-update.md §5-2
 */
import { extractToolName, extractSessionHints, dispatchTool, ToolInputError } from "./tools.mjs";
import { createSalesforceClient } from "./salesforce-client.mjs";
import { createQConnectClient } from "./qconnect-client.mjs";

const TIMEOUT_ERROR_MESSAGE =
  "Salesforce への接続がタイムアウトしました。時間をおいて再試行してください。";
const INTERNAL_ERROR_MESSAGE =
  "内部エラーが発生しました。時間をおいて再試行してください。";

/** AbortSignal.timeout 起因の fetch 失敗(undici は name "TimeoutError" の DOMException で reject) */
function isTimeoutError(error) {
  return error?.name === "TimeoutError";
}

let defaultClient = null;
let defaultQConnect = null;

/** 既定の Salesforce クライアント(コンテナ生存中は再利用してセッションキャッシュを効かせる) */
function getDefaultCallBotApi() {
  defaultClient ??= createSalesforceClient();
  return defaultClient.callBotApi;
}

/** 既定の Q in Connect クライアント(faq-search / create-case のセッション解決用) */
function getDefaultQConnect() {
  defaultQConnect ??= createQConnectClient();
  return defaultQConnect;
}

/**
 * ハンドラを生成する。テストでは callBotApi / searchFaq / resolveConnectContactId を
 * 注入して AWS / Salesforce 呼び出しをモックする。
 *
 * @param {{
 *   callBotApi?: (action: string, payload: object) => Promise<{ status: number, envelope: unknown }>,
 *   searchFaq?: (query: string) => Promise<object>,
 *   resolveConnectContactId?: (params: { hints: string[] }) => Promise<string|null>,
 * }} [overrides]
 */
export function createHandler({ callBotApi, searchFaq, resolveConnectContactId } = {}) {
  return async (event, context) => {
    try {
      const toolName = extractToolName(context);
      const sessionHints = extractSessionHints(context);
      // Gateway が渡す clientContext.custom の実態調査ログ(セッション情報の有無を実イベントで確認する)
      console.log(
        "mcp-server context custom keys:",
        Object.keys(context?.clientContext?.custom ?? {}).join(","),
        "| sessionHints:",
        sessionHints.join(",") || "(none)",
      );
      return await dispatchTool(toolName, event ?? {}, {
        callBotApi: callBotApi ?? getDefaultCallBotApi(),
        searchFaq: searchFaq ?? getDefaultQConnect().searchFaq,
        resolveConnectContactId:
          resolveConnectContactId ?? getDefaultQConnect().resolveConnectContactId,
        sessionHints,
        // 読み取り系再試行の予算ガード(Lambda 25 秒予算の内側でだけ再試行する)
        getRemainingTimeMs:
          typeof context?.getRemainingTimeInMillis === "function"
            ? () => context.getRemainingTimeInMillis()
            : undefined,
      });
    } catch (error) {
      if (error instanceof ToolInputError) {
        return { success: false, error: error.message, errorType: "InputValidationError" };
      }
      if (isTimeoutError(error)) {
        console.error("mcp-server Salesforce fetch timeout:", error);
        return { success: false, error: TIMEOUT_ERROR_MESSAGE, errorType: "TimeoutError" };
      }
      // 詳細(上流応答ボディ等)は CloudWatch にのみ残し、AI agent への応答は固定文言に絞る
      // (内部構成情報の露出・外部由来テキストのコンテキスト混入を防ぐ)
      console.error("mcp-server unhandled error:", error);
      return { success: false, error: INTERNAL_ERROR_MESSAGE, errorType: "InternalError" };
    }
  };
}

export const handler = createHandler();
