/**
 * index.mjs(Lambda ハンドラ)の単体テスト(node:test)
 *
 * 実行: node --test aws/lambda/mcp-server/index.test.mjs
 *
 * AgentCore Gateway の Lambda target 呼び出し形態
 * (event = ツール引数 / context.clientContext.custom.bedrockAgentCoreToolName = "target___tool")
 * を模して、ディスパッチ・構造化エラー応答を検証する。Salesforce 呼び出しは callBotApi をモック。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { handler, createHandler } from "./index.mjs";

const SUCCESS_RESULT = {
  status: 200,
  envelope: { success: true, data: { found: true }, error: null },
};

function createCallBotApiMock(result = SUCCESS_RESULT) {
  const calls = [];
  const fn = async (action, payload) => {
    calls.push({ action, payload });
    return result;
  };
  return { fn, calls };
}

function contextFor(toolName) {
  return {
    clientContext: {
      custom: { bedrockAgentCoreToolName: `connect-poc-tools___${toolName}` },
    },
  };
}

describe("handler", () => {
  test("既定エクスポートの handler が関数である", () => {
    assert.equal(typeof handler, "function");
  });

  test("identify: ツール名をディスパッチし Apex の data を返す", async () => {
    // Arrange
    const { fn, calls } = createCallBotApiMock();
    const invoke = createHandler({ callBotApi: fn });

    // Act
    const result = await invoke({ phoneE164: "+819012345678" }, contextFor("identify"));

    // Assert
    assert.deepEqual(result, { success: true, data: { found: true } });
    assert.deepEqual(calls, [{ action: "identify", payload: { phoneE164: "+819012345678" } }]);
  });

  test("faq-search: searchFaq へディスパッチし data を返す(Salesforce は呼ばない)", async () => {
    // Arrange
    const { fn, calls } = createCallBotApiMock();
    const faqCalls = [];
    const searchFaq = async (query) => {
      faqCalls.push(query);
      return { found: true, results: [{ contentText: "家賃は毎月27日に口座振替" }] };
    };
    const invoke = createHandler({ callBotApi: fn, searchFaq });

    // Act
    const result = await invoke({ query: "家賃の支払日" }, contextFor("faq-search"));

    // Assert
    assert.deepEqual(result, {
      success: true,
      data: { found: true, results: [{ contentText: "家賃は毎月27日に口座振替" }] },
    });
    assert.deepEqual(faqCalls, ["家賃の支払日"]);
    assert.equal(calls.length, 0);
  });

  test("faq-search: searchFaq の例外は InternalError の固定文言に変換する", async () => {
    const failing = async () => {
      throw new Error("AccessDeniedException: wisdom:QueryAssistant");
    };
    const invoke = createHandler({ callBotApi: createCallBotApiMock().fn, searchFaq: failing });

    const result = await invoke({ query: "質問" }, contextFor("faq-search"));

    assert.equal(result.success, false);
    assert.equal(result.errorType, "InternalError");
    assert.ok(!result.error.includes("AccessDenied"), "上流エラー詳細を応答へ流さない");
  });

  test("faq-search: qconnect タイムアウト(TimeoutError)は TimeoutError の構造化エラーで返す", async () => {
    const timingOut = async () => {
      const error = new Error("qconnect deadline exceeded");
      error.name = "TimeoutError";
      throw error;
    };
    const invoke = createHandler({ callBotApi: createCallBotApiMock().fn, searchFaq: timingOut });

    const result = await invoke({ query: "質問" }, contextFor("faq-search"));

    assert.equal(result.success, false);
    assert.equal(result.errorType, "TimeoutError");
    assert.match(result.error, /タイムアウト/);
  });

  test("create-case: clientContext のセッションヒントを resolver に渡し、解決値で起票する", async () => {
    // Arrange
    const { fn, calls } = createCallBotApiMock();
    const resolverCalls = [];
    const resolveConnectContactId = async (args) => {
      resolverCalls.push(args);
      return "real-contact-id";
    };
    const invoke = createHandler({ callBotApi: fn, resolveConnectContactId });
    const context = {
      clientContext: {
        custom: {
          bedrockAgentCoreToolName: "connect-poc-tools___create-case",
          bedrockAgentCoreSessionId: "gw-session-1",
        },
      },
    };

    // Act
    const result = await invoke(
      { connectContactId: "llm-hint", recordType: "Other", subject: "テスト" },
      context,
    );

    // Assert
    assert.equal(result.success, true);
    assert.deepEqual(resolverCalls, [{ hints: ["gw-session-1", "llm-hint"] }]);
    assert.equal(calls[0].payload.connectContactId, "real-contact-id");
  });

  test("sms-otp: Phase 2 スタブ応答を返す", async () => {
    const { fn, calls } = createCallBotApiMock();
    const invoke = createHandler({ callBotApi: fn });

    const result = await invoke({ phoneE164: "+819012345678" }, contextFor("sms-otp"));

    assert.equal(result.success, false);
    assert.equal(result.errorType, "NotImplemented");
    assert.match(result.error, /Phase 2 で提供予定/);
    assert.equal(calls.length, 0);
  });

  test("clientContext が無い場合は InputValidationError の構造化エラー", async () => {
    const { fn } = createCallBotApiMock();
    const invoke = createHandler({ callBotApi: fn });

    const result = await invoke({ phoneE164: "+819012345678" }, {});

    assert.equal(result.success, false);
    assert.equal(result.errorType, "InputValidationError");
    assert.match(result.error, /bedrockAgentCoreToolName/);
  });

  test("未知のツール名は UnknownTool の構造化エラー", async () => {
    const { fn, calls } = createCallBotApiMock();
    const invoke = createHandler({ callBotApi: fn });

    const result = await invoke({}, contextFor("wipe-database"));

    assert.equal(result.success, false);
    assert.equal(result.errorType, "UnknownTool");
    assert.match(result.error, /wipe-database/);
    assert.equal(calls.length, 0);
  });

  test("event が null でも引数検証エラーとして扱う(クラッシュしない)", async () => {
    const { fn } = createCallBotApiMock();
    const invoke = createHandler({ callBotApi: fn });

    const result = await invoke(null, contextFor("identify"));

    assert.equal(result.success, false);
    assert.equal(result.errorType, "InputValidationError");
  });

  test("Salesforce 呼び出しの予期しない例外は InternalError として構造化して返す", async () => {
    const failing = async () => {
      throw new Error("socket hang up");
    };
    const invoke = createHandler({ callBotApi: failing });

    const result = await invoke({ phoneE164: "+819012345678" }, contextFor("identify"));

    assert.equal(result.success, false);
    assert.equal(result.errorType, "InternalError");
  });

  test("InternalError の応答に上流の生エラーメッセージを含めない(固定文言のみ)", async () => {
    const failing = async () => {
      throw new Error(
        "Salesforce token request failed (503): <html>maintenance page with internal hostnames</html>",
      );
    };
    const invoke = createHandler({ callBotApi: failing });

    const result = await invoke({ phoneE164: "+819012345678" }, contextFor("identify"));

    assert.equal(result.success, false);
    assert.equal(result.errorType, "InternalError");
    assert.ok(!result.error.includes("503"), "上流の HTTP 詳細を応答へ流さない");
    assert.ok(!result.error.includes("<html>"), "外部由来テキストを AI agent のコンテキストへ流さない");
    assert.ok(!result.error.includes("maintenance"), "上流ボディを応答へ流さない");
  });

  test("Salesforce fetch のタイムアウトは TimeoutError の構造化エラーとして返す", async () => {
    const timingOut = async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    };
    const invoke = createHandler({ callBotApi: timingOut });

    const result = await invoke({ phoneE164: "+819012345678" }, contextFor("identify"));

    assert.equal(result.success, false);
    assert.equal(result.errorType, "TimeoutError");
    assert.match(result.error, /タイムアウト/);
  });

  test("読み取り系タイムアウトは context の残り時間が十分なら 1 回再試行して成功を返す", async () => {
    // Arrange: 1 回目はタイムアウト、2 回目は成功(コールド org の単発スパイクを想定)
    let attempts = 0;
    const timeoutOnce = async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      }
      return SUCCESS_RESULT;
    };
    const invoke = createHandler({ callBotApi: timeoutOnce });
    const context = { ...contextFor("identify"), getRemainingTimeInMillis: () => 20000 };

    // Act
    const result = await invoke({ phoneE164: "+819012345678" }, context);

    // Assert: Lambda 実行 context の残り時間を使って再試行が発火する
    assert.deepEqual(result, { success: true, data: { found: true } });
    assert.equal(attempts, 2);
  });

  test("context の残り時間が足りない場合は再試行せず TimeoutError の構造化エラーで返す", async () => {
    let attempts = 0;
    const timingOut = async () => {
      attempts += 1;
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    };
    const invoke = createHandler({ callBotApi: timingOut });
    const context = { ...contextFor("identify"), getRemainingTimeInMillis: () => 3000 };

    const result = await invoke({ phoneE164: "+819012345678" }, context);

    assert.equal(result.success, false);
    assert.equal(result.errorType, "TimeoutError");
    assert.equal(attempts, 1);
  });

  test("create-case の Apex フェーズタイムアウトは『受付済みの可能性・再実行しない』を返す", async () => {
    // Arrange: トークン取得後の Apex REST 呼び出し中に中断(SF 側で起票済みの可能性がある)
    const timingOut = async () => {
      const error = new Error("The operation was aborted due to timeout");
      error.name = "TimeoutError";
      error.salesforcePhase = "apexCall";
      throw error;
    };
    const invoke = createHandler({ callBotApi: timingOut });

    // Act
    const result = await invoke(
      { connectContactId: "c-1", recordType: "Other", subject: "テスト" },
      contextFor("create-case"),
    );

    // Assert
    assert.equal(result.success, false);
    assert.equal(result.errorType, "TimeoutError");
    assert.match(result.error, /受付済みの可能性/);
    assert.match(result.error, /再実行しないでください/);
  });
});
