/**
 * line-client.mjs のテスト(node:test)
 * 実行: node --test aws/lambda/line-shared/line-client.test.mjs
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifySignature, pushMessage, startLoadingAnimation, LINE_PUSH_URL, LINE_LOADING_URL } from "./line-client.mjs";

const CHANNEL_SECRET = "test-channel-secret";

function sign(body, secret = CHANNEL_SECRET) {
  return createHmac("sha256", secret).update(body).digest("base64");
}

describe("verifySignature", () => {
  test("正しい署名なら true", () => {
    const body = JSON.stringify({ events: [] });
    assert.equal(verifySignature(body, sign(body), CHANNEL_SECRET), true);
  });

  test("body が改竄されていれば false", () => {
    const body = JSON.stringify({ events: [] });
    const signature = sign(body);
    assert.equal(verifySignature(body + "x", signature, CHANNEL_SECRET), false);
  });

  test("別のシークレットで署名されていれば false", () => {
    const body = JSON.stringify({ events: [] });
    assert.equal(verifySignature(body, sign(body, "other"), CHANNEL_SECRET), false);
  });

  test("署名ヘッダ未定義・空・secret 未定義は false(throw しない)", () => {
    const body = "x";
    assert.equal(verifySignature(body, undefined, CHANNEL_SECRET), false);
    assert.equal(verifySignature(body, "", CHANNEL_SECRET), false);
    assert.equal(verifySignature(body, sign(body), undefined), false);
  });

  test("長さの異なる署名でも throw せず false", () => {
    const body = "x";
    assert.equal(verifySignature(body, "YWJj", CHANNEL_SECRET), false); // 'abc' base64 = 短い
  });
});

describe("pushMessage", () => {
  test("正しい URL・ヘッダ・body で POST する", async () => {
    let captured;
    const fetchImpl = async (url, init) => {
      captured = { url, init };
      return { ok: true, status: 200, text: async () => "" };
    };
    await pushMessage(
      { to: "U123", messages: [{ type: "text", text: "hello" }] },
      "token-abc",
      { fetchImpl },
    );
    assert.equal(captured.url, LINE_PUSH_URL);
    assert.equal(captured.init.method, "POST");
    assert.equal(captured.init.headers.authorization, "Bearer token-abc");
    assert.equal(captured.init.headers["content-type"], "application/json");
    assert.deepEqual(JSON.parse(captured.init.body), {
      to: "U123",
      messages: [{ type: "text", text: "hello" }],
    });
  });

  test("非 2xx なら本文付きで throw", async () => {
    const fetchImpl = async () => ({ ok: false, status: 400, text: async () => "bad request" });
    await assert.rejects(
      () => pushMessage({ to: "U1", messages: [{ type: "text", text: "x" }] }, "t", { fetchImpl }),
      /LINE push failed \(400\): bad request/,
    );
  });

  test("必須引数が欠けると throw", async () => {
    await assert.rejects(() => pushMessage({ to: "", messages: [{}] }, "t"), /'to'/);
    await assert.rejects(() => pushMessage({ to: "U1", messages: [] }, "t"), /messages/);
    await assert.rejects(() => pushMessage({ to: "U1", messages: [{}] }, ""), /accessToken/);
  });
});

describe("startLoadingAnimation", () => {
  test("chatId と 5 の倍数に丸めた loadingSeconds で POST する", async () => {
    let captured;
    const fetchImpl = async (url, init) => {
      captured = { url, init };
      return { ok: true, status: 200, text: async () => "" };
    };
    await startLoadingAnimation({ userId: "U1", loadingSeconds: 23 }, "token", { fetchImpl });
    assert.equal(captured.url, LINE_LOADING_URL);
    assert.equal(captured.init.headers.authorization, "Bearer token");
    assert.deepEqual(JSON.parse(captured.init.body), { chatId: "U1", loadingSeconds: 25 });
  });

  test("userId / accessToken 欠落は黙って no-op(演出のため)", async () => {
    let called = false;
    const fetchImpl = async () => {
      called = true;
      return { ok: true };
    };
    await startLoadingAnimation({ userId: "", loadingSeconds: 20 }, "t", { fetchImpl });
    await startLoadingAnimation({ userId: "U1" }, "", { fetchImpl });
    assert.equal(called, false);
  });

  test("非 2xx は throw", async () => {
    const fetchImpl = async () => ({ ok: false, status: 400, text: async () => "bad" });
    await assert.rejects(
      () => startLoadingAnimation({ userId: "U1", loadingSeconds: 20 }, "t", { fetchImpl }),
      /LINE loading start failed/,
    );
  });
});
