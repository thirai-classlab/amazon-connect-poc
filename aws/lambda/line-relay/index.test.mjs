/**
 * line-relay/index.mjs(非同期チャット worker)のテスト(node:test)
 * 実行: node --test aws/lambda/line-relay/index.test.mjs
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHandler } from "./index.mjs";

describe("line-relay worker: turn", () => {
  test("lineUserId/text を runChatTurn に渡し 200 を返す", async () => {
    const seen = [];
    const runTurn = async (_deps, msg) => {
      seen.push(msg);
      return ["応答1", "応答2"];
    };
    const handler = createHandler({ runTurn, config: { instanceId: "i", contactFlowId: "f" } });
    const res = await handler({ lineUserId: "U1", text: "家賃は?" });
    assert.equal(res.statusCode, 200);
    assert.equal(res.replies, 2);
    assert.deepEqual(seen, [{ lineUserId: "U1", text: "家賃は?" }]);
  });

  test("lineUserId 欠落は 400 / text 欠落も 400", async () => {
    let called = false;
    const handler = createHandler({
      runTurn: async () => {
        called = true;
        return [];
      },
    });
    assert.equal((await handler({ text: "x" })).statusCode, 400);
    assert.equal((await handler({ lineUserId: "U1" })).statusCode, 400);
    assert.equal((await handler({ lineUserId: "U1", text: "" })).statusCode, 400);
    assert.equal(called, false);
  });

  test("runChatTurn が例外でも 500(throw しない)", async () => {
    const handler = createHandler({ runTurn: async () => { throw new Error("down"); } });
    assert.equal((await handler({ lineUserId: "U1", text: "x" })).statusCode, 500);
  });
});

describe("line-relay worker: 制御アクション", () => {
  function makeActionDeps(session = { contactId: "C1" }) {
    const calls = { stop: [], del: [], push: [] };
    return {
      calls,
      overrides: {
        runTurn: async () => ["should-not-run"],
        connect: { async stopContact(input) { calls.stop.push(input); } },
        sessionStore: {
          async getSessionByUserId() {
            return session;
          },
          async deleteSession(id) {
            calls.del.push(id);
          },
        },
        loadSecrets: async () => ({ channelAccessToken: "cat" }),
        pushMessage: async (p) => calls.push.push(p),
        config: { instanceId: "inst", contactFlowId: "f", tableName: "t", secretArn: "s" },
      },
    };
  }

  test("action=end: StopContact + deleteSession + 締めメッセージ push", async () => {
    const { calls, overrides } = makeActionDeps({ contactId: "C1" });
    const res = await createHandler(overrides)({ lineUserId: "U1", action: "end" });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(calls.stop[0], { InstanceId: "inst", ContactId: "C1" });
    assert.deepEqual(calls.del, ["U1"]);
    assert.equal(calls.push.length, 1);
    assert.ok(calls.push[0].messages[0].text.includes("ありがとうございました"));
  });

  test("action=cleanup: deleteSession のみ(push しない)", async () => {
    const { calls, overrides } = makeActionDeps({ contactId: "C1" });
    const res = await createHandler(overrides)({ lineUserId: "U1", action: "cleanup" });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(calls.del, ["U1"]);
    assert.equal(calls.push.length, 0);
    assert.equal(calls.stop.length, 1); // cleanup でも生きたコンタクトは停止する
  });

  test("action=end: セッションが無ければ StopContact せず削除+締めのみ", async () => {
    const { calls, overrides } = makeActionDeps(null);
    const res = await createHandler(overrides)({ lineUserId: "U1", action: "end" });
    assert.equal(res.statusCode, 200);
    assert.equal(calls.stop.length, 0);
    assert.deepEqual(calls.del, ["U1"]);
    assert.equal(calls.push.length, 1);
  });

  test("warmup は 200(処理しない)", async () => {
    const res = await createHandler({ runTurn: async () => ["x"] })({ warmup: true });
    assert.equal(res.statusCode, 200);
    assert.equal(res.warmup, "ok");
  });
});
