/**
 * line-webhook/index.mjs のテスト(node:test)
 * 実行: node --test aws/lambda/line-webhook/index.test.mjs
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createHandler } from "./index.mjs";

const CHANNEL_SECRET = "cs";
const CONFIG = { workerFunctionName: "worker-fn", secretArn: "arn:line" };

function sign(body) {
  return createHmac("sha256", CHANNEL_SECRET).update(body).digest("base64");
}
const signedEvent = (bodyObj) => {
  const body = JSON.stringify(bodyObj);
  return { headers: { "x-line-signature": sign(body) }, body };
};

function makeDeps() {
  const calls = { invoke: [], push: [], loading: [] };
  const deps = {
    invoke: async (fn, payload) => calls.invoke.push({ fn, payload }),
    push: async (payload, token) => calls.push.push({ payload, token }),
    startLoading: async (params, token) => calls.loading.push({ params, token }),
    loadSecrets: async () => ({ channelSecret: CHANNEL_SECRET, channelAccessToken: "cat" }),
    config: CONFIG,
  };
  return { calls, deps };
}

const textEvent = (text = "家賃は?", userId = "U1") => ({
  events: [{ type: "message", replyToken: "rt", source: { type: "user", userId }, message: { type: "text", text } }],
});

describe("line-webhook handler", () => {
  test("warmup は SDK 温めのみで 200(署名検証もしない)", async () => {
    let preloaded = false;
    const invoke = Object.assign(async () => {}, {
      preload: async () => {
        preloaded = true;
      },
    });
    const handler = createHandler({ invoke, config: CONFIG });
    const r = await handler({ warmup: true });
    assert.equal(r.statusCode, 200);
    assert.equal(preloaded, true);
  });

  test("署名不正は 401(何もしない)", async () => {
    const { calls, deps } = makeDeps();
    const res = await createHandler(deps)({ headers: { "x-line-signature": "wrong" }, body: JSON.stringify(textEvent()) });
    assert.equal(res.statusCode, 401);
    assert.equal(calls.invoke.length, 0);
    assert.equal(calls.push.length, 0);
  });

  test("text: ローディング開始 + worker を turn で invoke", async () => {
    const { calls, deps } = makeDeps();
    const res = await createHandler(deps)(signedEvent(textEvent("家賃は?", "Uabc")));
    assert.equal(res.statusCode, 200);
    assert.equal(calls.loading.length, 1);
    assert.equal(calls.loading[0].params.userId, "Uabc");
    assert.equal(calls.invoke.length, 1);
    assert.deepEqual(calls.invoke[0].payload, { lineUserId: "Uabc", text: "家賃は?" });
  });

  test("follow: ウェルカムを push(worker は呼ばない)", async () => {
    const { calls, deps } = makeDeps();
    await createHandler(deps)(signedEvent({ events: [{ type: "follow", source: { userId: "U1" } }] }));
    assert.equal(calls.push.length, 1);
    assert.equal(calls.push[0].payload.to, "U1");
    assert.ok(calls.push[0].payload.messages[0].text.includes("デモ管理会社"));
    assert.equal(calls.invoke.length, 0);
  });

  test("postback action=end: worker を end で invoke", async () => {
    const { calls, deps } = makeDeps();
    await createHandler(deps)(
      signedEvent({ events: [{ type: "postback", source: { userId: "U1" }, postback: { data: "action=end" } }] }),
    );
    assert.deepEqual(calls.invoke[0].payload, { lineUserId: "U1", action: "end" });
    assert.equal(calls.push.length, 0);
  });

  test("postback action=menu: メニューを push", async () => {
    const { calls, deps } = makeDeps();
    await createHandler(deps)(
      signedEvent({ events: [{ type: "postback", source: { userId: "U1" }, postback: { data: "action=menu" } }] }),
    );
    assert.equal(calls.invoke.length, 0);
    assert.ok(calls.push[0].payload.messages[0].quickReply);
  });

  test("unsupported(image): 案内を push", async () => {
    const { calls, deps } = makeDeps();
    await createHandler(deps)(
      signedEvent({ events: [{ type: "message", source: { userId: "U1" }, message: { type: "image" } }] }),
    );
    assert.equal(calls.push.length, 1);
    assert.ok(calls.push[0].payload.messages[0].text.includes("対応しておりません"));
  });

  test("unfollow: worker を cleanup で invoke", async () => {
    const { calls, deps } = makeDeps();
    await createHandler(deps)(signedEvent({ events: [{ type: "unfollow", source: { userId: "U1" } }] }));
    assert.deepEqual(calls.invoke[0].payload, { lineUserId: "U1", action: "cleanup" });
  });

  test("ローディング失敗でも text の worker 起動は継続(200)", async () => {
    const { calls, deps } = makeDeps();
    deps.startLoading = async () => {
      throw new Error("loading down");
    };
    const res = await createHandler(deps)(signedEvent(textEvent()));
    assert.equal(res.statusCode, 200);
    assert.equal(calls.invoke.length, 1);
  });
});
