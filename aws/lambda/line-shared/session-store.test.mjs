/**
 * session-store.mjs のテスト(node:test)
 * 実行: node --test aws/lambda/line-shared/session-store.test.mjs
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createSessionStore } from "./session-store.mjs";

const TABLE = "line_sessions_test";

/** 呼び出しを記録する fake DynamoDBDocument */
function fakeDoc(responses = {}) {
  const calls = { put: [], get: [], query: [], delete: [] };
  return {
    calls,
    async put(input) {
      calls.put.push(input);
    },
    async get(input) {
      calls.get.push(input);
      return responses.get ?? {};
    },
    async query(input) {
      calls.query.push(input);
      return responses.query ?? {};
    },
    async delete(input) {
      calls.delete.push(input);
    },
  };
}

describe("createSessionStore", () => {
  test("tableName 未指定は throw", () => {
    assert.throws(() => createSessionStore({}), /tableName/);
  });

  test("putSession は TableName と Item を渡す(TTL 属性 expiresAt を含む)", async () => {
    const doc = fakeDoc();
    const store = createSessionStore({ doc, tableName: TABLE });
    await store.putSession({
      lineUserId: "U1",
      contactId: "C1",
      connectionToken: "tok",
      expiresAt: 1234,
    });
    assert.equal(doc.calls.put.length, 1);
    assert.equal(doc.calls.put[0].TableName, TABLE);
    assert.deepEqual(doc.calls.put[0].Item, {
      lineUserId: "U1",
      contactId: "C1",
      connectionToken: "tok",
      expiresAt: 1234,
    });
  });

  test("getSessionByUserId は Key で引き Item を返す(無ければ null)", async () => {
    const withItem = createSessionStore({
      doc: fakeDoc({ get: { Item: { lineUserId: "U1", connectionToken: "tok" } } }),
      tableName: TABLE,
    });
    assert.deepEqual(await withItem.getSessionByUserId("U1"), {
      lineUserId: "U1",
      connectionToken: "tok",
    });

    const empty = createSessionStore({ doc: fakeDoc({ get: {} }), tableName: TABLE });
    assert.equal(await empty.getSessionByUserId("U1"), null);
  });

  test("deleteSession は Key で削除する", async () => {
    const doc = fakeDoc();
    const store = createSessionStore({ doc, tableName: TABLE });
    await store.deleteSession("U1");
    assert.deepEqual(doc.calls.delete[0].Key, { lineUserId: "U1" });
  });
});
