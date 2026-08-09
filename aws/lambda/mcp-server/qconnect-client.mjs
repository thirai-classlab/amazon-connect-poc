/**
 * Amazon Q in Connect(qconnect / wisdom)クライアント。
 *
 * - searchFaq: QueryAssistant で EXTERNAL KB(S3 連携 FAQ)を検索する。
 *   AI agent ビルトインの Retrieve は EXTERNAL KB を検索できない(全検索タイプ 0 件を API 実証済み)
 *   ため、faq-search MCP ツールの実体として QueryAssistant を使うのが根本対策。
 * - resolveConnectContactId: create-case 時に qconnect セッションから実 Connect ContactId
 *   (= セッション name)を解決する。LLM が渡す connectContactId はヒント扱いで、
 *   解決失敗時は throw せず null を返す(起票自体を止めない契約)。
 *
 * assistantId は環境変数 ASSISTANT_ID(terraform: aws/terraform/lambda.tf)。
 * AWS SDK(@aws-sdk/client-qconnect)は Lambda ランタイム(nodejs22.x)同梱の SDK v3 を
 * 動的 import で使用する(bundle 不要。ローカルテストでは sendCommand を注入してモック)。
 */

/** QueryAssistant で取得する FAQ 抜粋の上位件数 */
export const FAQ_SEARCH_MAX_RESULTS = 3;

const FAQ_EMPTY_MESSAGE =
  "FAQ に該当する情報が見つかりませんでした。推測で回答せず、Escalate で有人に引き継いでください。";

let sdkClient = null;

/** 既定の sendCommand: ランタイム同梱 SDK を動的 import してコマンドを送出する */
async function defaultSendCommand(commandName, input) {
  const sdk = await import("@aws-sdk/client-qconnect");
  sdkClient ??= new sdk.QConnectClient({});
  const Command = sdk[`${commandName}Command`];
  if (typeof Command !== "function") {
    throw new Error(`@aws-sdk/client-qconnect に ${commandName}Command が存在しません`);
  }
  return sdkClient.send(new Command(input));
}

/** QueryAssistant の 1 結果から FAQ 抜粋を取り出す(形状の揺れに耐える。無効なら null) */
function toFaqResult(result) {
  const contentText = result?.document?.excerpt?.text;
  if (typeof contentText !== "string" || contentText === "") {
    return null;
  }
  return {
    contentText,
    title: result?.document?.title?.text ?? null,
    relevanceScore: result?.relevanceScore ?? null,
  };
}

/** ヒント配列を正規化する(文字列のみ・trim・空除外・重複除去した新配列) */
function normalizeHints(hints) {
  const normalized = (hints ?? [])
    .filter((hint) => typeof hint === "string")
    .map((hint) => hint.trim())
    .filter((hint) => hint !== "");
  return [...new Set(normalized)];
}

/**
 * Q in Connect クライアントを生成する。
 *
 * @param {{ assistantId?: string, sendCommand?: (commandName: string, input: object) => Promise<object> }} [options]
 *   assistantId: Q in Connect assistant ID(既定: env ASSISTANT_ID)
 *   sendCommand: AWS SDK 呼び出し(テストで注入可能)
 */
export function createQConnectClient({
  assistantId = process.env.ASSISTANT_ID,
  sendCommand = defaultSendCommand,
} = {}) {
  /**
   * FAQ を検索し、上位数件の抜粋を返す。
   *
   * @param {string} query 検索クエリ(日本語の質問要点)
   * @returns {Promise<{ found: boolean, results: Array<{ contentText: string, title: string|null, relevanceScore: number|null }>, message?: string }>}
   */
  async function searchFaq(query) {
    if (!assistantId) {
      throw new Error("Missing required environment variable: ASSISTANT_ID");
    }
    const response = await sendCommand("QueryAssistant", {
      assistantId,
      queryText: query,
      maxResults: FAQ_SEARCH_MAX_RESULTS,
    });
    const results = (response?.results ?? [])
      .map(toFaqResult)
      .filter((result) => result !== null);
    if (results.length === 0) {
      return { found: false, results: [], message: FAQ_EMPTY_MESSAGE };
    }
    return { found: true, results };
  }

  /**
   * セッションヒント(clientContext 由来を先頭、LLM 入力を末尾)から
   * 実 Connect ContactId(= qconnect セッション name)を解決する。
   *
   * 1. 各ヒントを sessionId とみなして GetSession → session.name
   * 2. 全滅時は SearchSessions(name=ヒント)でヒント自体が ContactId か確認
   * 解決できない場合は null(throw しない — 起票自体を止めない)。
   *
   * @param {{ hints?: Array<string|null|undefined> }} params
   * @returns {Promise<string|null>}
   */
  async function resolveConnectContactId({ hints } = {}) {
    const candidates = normalizeHints(hints);
    if (!assistantId || candidates.length === 0) {
      if (!assistantId) {
        console.error("resolveConnectContactId: ASSISTANT_ID 未設定のため解決をスキップします");
      }
      return null;
    }

    for (const candidate of candidates) {
      try {
        const response = await sendCommand("GetSession", {
          assistantId,
          sessionId: candidate,
        });
        const name = response?.session?.name;
        if (typeof name === "string" && name !== "") {
          return name;
        }
      } catch (error) {
        // 候補が sessionId でない場合は ValidationException / ResourceNotFoundException が正常系
        console.log(`resolveConnectContactId: GetSession(${candidate}) 不一致: ${error?.name ?? error}`);
      }
    }

    for (const candidate of candidates) {
      try {
        const response = await sendCommand("SearchSessions", {
          assistantId,
          searchExpression: {
            filters: [{ field: "name", operator: "equals", value: candidate }],
          },
        });
        if ((response?.sessionSummaries ?? []).length > 0) {
          return candidate;
        }
      } catch (error) {
        console.error("resolveConnectContactId: SearchSessions 失敗:", error);
      }
    }

    console.error(`resolveConnectContactId: 解決失敗(candidates=${candidates.join(",")})— null で起票します`);
    return null;
  }

  return { searchFaq, resolveConnectContactId };
}
