/**
 * salesforce-client.mjs の単体テスト(node:test)
 *
 * 実行: node --test aws/lambda/mcp-server/salesforce-client.test.mjs
 *
 * global fetch をモックし、JWT Bearer 認証(../shared/salesforce-auth.mjs)→
 * Apex REST /services/apexrest/bot/* 呼び出し・セッションキャッシュ・401 リトライを検証する。
 * 署名にはテスト用に生成した実 RSA 鍵を使う(共有モジュールの署名処理も通す)。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";

import { createSalesforceClient, SALESFORCE_APEX_CALL_PHASE } from "./salesforce-client.mjs";
import { SALESFORCE_FETCH_TIMEOUT_MS } from "../shared/salesforce-auth.mjs";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PRIVATE_KEY_PEM = privateKey.export({ type: "pkcs8", format: "pem" });

const SECRET = {
  client_id: "test-consumer-key",
  username: "integration@example.com",
  login_url: "https://test.salesforce.com",
  private_key: PRIVATE_KEY_PEM,
};
const INSTANCE_URL = "https://example.my.salesforce.com";
const TOKEN_URL = `${SECRET.login_url}/services/oauth2/token`;

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  };
}

function htmlResponse(status, html) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => html,
    json: async () => {
      throw new SyntaxError("Unexpected token <");
    },
  };
}

/**
 * global fetch をモックする。トークン URL には都度 tok1, tok2, ... を払い出し、
 * それ以外(Apex REST)には apexResponses キューの先頭から応答する。
 */
function installFetchMock(t, apexResponses) {
  const state = { tokenCalls: 0, tokenCallOptions: [], apexCalls: [] };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const requestUrl = String(url);
    if (requestUrl === TOKEN_URL) {
      state.tokenCalls += 1;
      state.tokenCallOptions.push(options);
      return jsonResponse(200, {
        access_token: `tok${state.tokenCalls}`,
        instance_url: INSTANCE_URL,
      });
    }
    state.apexCalls.push({ url: requestUrl, options });
    const next = apexResponses.shift();
    if (!next) {
      throw new Error(`unexpected apex call: ${requestUrl}`);
    }
    return next;
  });
  return state;
}

const OK_ENVELOPE = { success: true, data: { found: true }, error: null };

describe("createSalesforceClient.callBotApi", () => {
  test("instance_url 起点の /services/apexrest/bot/{action} に Bearer 付き POST しエンベロープを返す", async (t) => {
    // Arrange
    const state = installFetchMock(t, [jsonResponse(200, OK_ENVELOPE)]);
    const client = createSalesforceClient({ getSecret: async () => SECRET });

    // Act
    const result = await client.callBotApi("identify", { phoneE164: "+819012345678" });

    // Assert
    assert.deepEqual(result, { status: 200, envelope: OK_ENVELOPE });
    assert.equal(state.apexCalls.length, 1);
    const call = state.apexCalls[0];
    assert.equal(call.url, `${INSTANCE_URL}/services/apexrest/bot/identify`);
    assert.equal(call.options.method, "POST");
    assert.equal(call.options.headers.Authorization, "Bearer tok1");
    assert.match(call.options.headers["Content-Type"], /application\/json/);
    assert.deepEqual(JSON.parse(call.options.body), { phoneE164: "+819012345678" });
  });

  test("2 回目の呼び出しはセッションを再利用しトークン取得は 1 回だけ", async (t) => {
    const state = installFetchMock(t, [
      jsonResponse(200, OK_ENVELOPE),
      jsonResponse(200, OK_ENVELOPE),
    ]);
    const client = createSalesforceClient({ getSecret: async () => SECRET });

    await client.callBotApi("identify", { phoneE164: "+819012345678" });
    await client.callBotApi("unit-availability", { propertyName: "サンプルコート" });

    assert.equal(state.tokenCalls, 1);
    assert.equal(state.apexCalls[1].options.headers.Authorization, "Bearer tok1");
  });

  test("セッション TTL を過ぎたらトークンを取り直す", async (t) => {
    let currentTime = 0;
    const state = installFetchMock(t, [
      jsonResponse(200, OK_ENVELOPE),
      jsonResponse(200, OK_ENVELOPE),
    ]);
    const client = createSalesforceClient({
      getSecret: async () => SECRET,
      now: () => currentTime,
    });

    await client.callBotApi("identify", { phoneE164: "+819012345678" });
    currentTime = 11 * 60 * 1000; // TTL(10 分)超過
    await client.callBotApi("identify", { phoneE164: "+819012345678" });

    assert.equal(state.tokenCalls, 2);
    assert.equal(state.apexCalls[1].options.headers.Authorization, "Bearer tok2");
  });

  test("401 の場合はトークンを取り直して 1 回だけリトライする", async (t) => {
    const state = installFetchMock(t, [
      jsonResponse(401, [{ errorCode: "INVALID_SESSION_ID" }]),
      jsonResponse(200, OK_ENVELOPE),
    ]);
    const client = createSalesforceClient({ getSecret: async () => SECRET });

    const result = await client.callBotApi("identify", { phoneE164: "+819012345678" });

    assert.deepEqual(result, { status: 200, envelope: OK_ENVELOPE });
    assert.equal(state.tokenCalls, 2);
    assert.equal(state.apexCalls.length, 2);
    assert.equal(state.apexCalls[1].options.headers.Authorization, "Bearer tok2");
  });

  test("リトライ後も 401 なら無限ループせず 401 応答をそのまま返す", async (t) => {
    const body = [{ errorCode: "INVALID_SESSION_ID" }];
    const state = installFetchMock(t, [jsonResponse(401, body), jsonResponse(401, body)]);
    const client = createSalesforceClient({ getSecret: async () => SECRET });

    const result = await client.callBotApi("identify", { phoneE164: "+819012345678" });

    assert.equal(result.status, 401);
    assert.deepEqual(result.envelope, body);
    assert.equal(state.tokenCalls, 2);
    assert.equal(state.apexCalls.length, 2);
  });

  test("JSON でない応答は構造化エラーとして reject する", async (t) => {
    installFetchMock(t, [htmlResponse(200, "<html>maintenance</html>")]);
    const client = createSalesforceClient({ getSecret: async () => SECRET });

    await assert.rejects(
      client.callBotApi("identify", { phoneE164: "+819012345678" }),
      /JSON 以外/,
    );
  });

  test("シークレットが不完全な場合は共有モジュールの検証エラーが伝播する", async (t) => {
    installFetchMock(t, []);
    const client = createSalesforceClient({ getSecret: async () => ({ client_id: "only" }) });

    await assert.rejects(
      client.callBotApi("identify", { phoneE164: "+819012345678" }),
      /incomplete/,
    );
  });

  test("トークン取得・Apex 呼び出しの両 fetch にタイムアウト用 AbortSignal を設定する", async (t) => {
    // Arrange
    const state = installFetchMock(t, [jsonResponse(200, OK_ENVELOPE)]);
    const client = createSalesforceClient({ getSecret: async () => SECRET });

    // Act
    await client.callBotApi("identify", { phoneE164: "+819012345678" });

    // Assert: Salesforce ハング時に Lambda ハードタイムアウトまで待たない(設計 §5-2 / §7)
    assert.ok(
      state.tokenCallOptions[0]?.signal instanceof AbortSignal,
      "トークン取得 fetch に AbortSignal がある",
    );
    assert.ok(
      state.apexCalls[0]?.options?.signal instanceof AbortSignal,
      "Apex REST fetch に AbortSignal がある",
    );
  });

  test("fetch がタイムアウトした場合は TimeoutError がそのまま伝播する", async (t) => {
    t.mock.method(globalThis, "fetch", async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    const client = createSalesforceClient({ getSecret: async () => SECRET });

    await assert.rejects(
      client.callBotApi("identify", { phoneE164: "+819012345678" }),
      (error) => error.name === "TimeoutError",
    );
  });
});

describe("createSalesforceClient.callBotApi: ツール別タイムアウト制御(create-case 延長用)", () => {
  test("fetchTimeoutMs 指定時は Apex fetch のタイムアウトに適用する", async (t) => {
    // Arrange
    installFetchMock(t, [jsonResponse(200, OK_ENVELOPE)]);
    const timeoutMsCalls = [];
    const client = createSalesforceClient({
      getSecret: async () => SECRET,
      createTimeoutSignal: (timeoutMs) => {
        timeoutMsCalls.push(timeoutMs);
        return new AbortController().signal;
      },
    });

    // Act
    await client.callBotApi("create-case", { subject: "x" }, { fetchTimeoutMs: 15000 });

    // Assert: Apex fetch のみ 15 秒(トークン取得は共有モジュール側の既定 8 秒のまま)
    assert.deepEqual(timeoutMsCalls, [15000]);
  });

  test("fetchTimeoutMs 未指定時は既定 SALESFORCE_FETCH_TIMEOUT_MS を使う", async (t) => {
    installFetchMock(t, [jsonResponse(200, OK_ENVELOPE)]);
    const timeoutMsCalls = [];
    const client = createSalesforceClient({
      getSecret: async () => SECRET,
      createTimeoutSignal: (timeoutMs) => {
        timeoutMsCalls.push(timeoutMs);
        return new AbortController().signal;
      },
    });

    await client.callBotApi("identify", { phoneE164: "+819012345678" });

    assert.deepEqual(timeoutMsCalls, [SALESFORCE_FETCH_TIMEOUT_MS]);
  });

  test("Apex fetch のタイムアウトは salesforcePhase='apexCall' でタグ付けして伝播する", async (t) => {
    // Arrange: トークン取得は成功し、Apex REST がタイムアウトする
    t.mock.method(globalThis, "fetch", async (url) => {
      if (String(url) === TOKEN_URL) {
        return jsonResponse(200, { access_token: "tok1", instance_url: INSTANCE_URL });
      }
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    const client = createSalesforceClient({ getSecret: async () => SECRET });

    // Act & Assert: リクエスト到達後の中断 = Salesforce 側で処理継続の可能性がある印
    await assert.rejects(
      client.callBotApi("create-case", { subject: "x" }),
      (error) => error.name === "TimeoutError" && error.salesforcePhase === SALESFORCE_APEX_CALL_PHASE,
    );
  });

  test("トークン取得のタイムアウトは salesforcePhase を付けずに伝播する(起票前で安全)", async (t) => {
    t.mock.method(globalThis, "fetch", async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    const client = createSalesforceClient({ getSecret: async () => SECRET });

    await assert.rejects(
      client.callBotApi("create-case", { subject: "x" }),
      (error) => error.name === "TimeoutError" && error.salesforcePhase === undefined,
    );
  });
});
