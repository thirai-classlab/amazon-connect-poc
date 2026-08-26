/**
 * secrets.mjs のテスト(node:test)
 * 実行: node --test aws/lambda/line-shared/secrets.test.mjs
 */
import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { loadLineSecrets, clearLineSecretsCache } from "./secrets.mjs";

describe("loadLineSecrets", () => {
  beforeEach(() => clearLineSecretsCache());

  test("secretArn 未指定は throw", async () => {
    await assert.rejects(() => loadLineSecrets(""), /secretArn/);
  });

  test("JSON を channelSecret / channelAccessToken に整形して返す", async () => {
    const getSecretValue = async () =>
      JSON.stringify({ channelSecret: "cs", channelAccessToken: "cat" });
    const result = await loadLineSecrets("arn:line", { getSecretValue });
    assert.deepEqual(result, { channelSecret: "cs", channelAccessToken: "cat" });
  });

  test("TTL 内は同じ ARN をキャッシュし getSecretValue を再呼び出ししない", async () => {
    let calls = 0;
    let clock = 1000;
    const getSecretValue = async () => {
      calls += 1;
      return JSON.stringify({ channelSecret: "cs", channelAccessToken: "cat" });
    };
    const now = () => clock;
    await loadLineSecrets("arn:line", { getSecretValue, now, ttlMs: 5000 });
    clock = 3000; // TTL 内
    await loadLineSecrets("arn:line", { getSecretValue, now, ttlMs: 5000 });
    assert.equal(calls, 1);
  });

  test("TTL 経過後は再取得する(ローテーション反映)", async () => {
    let calls = 0;
    let clock = 1000;
    const getSecretValue = async () => {
      calls += 1;
      return JSON.stringify({ channelSecret: `cs${calls}`, channelAccessToken: "cat" });
    };
    const now = () => clock;
    const first = await loadLineSecrets("arn:rot", { getSecretValue, now, ttlMs: 5000 });
    assert.equal(first.channelSecret, "cs1");
    clock = 7000; // TTL 超過
    const second = await loadLineSecrets("arn:rot", { getSecretValue, now, ttlMs: 5000 });
    assert.equal(calls, 2);
    assert.equal(second.channelSecret, "cs2");
  });

  test("不正な JSON は throw", async () => {
    await assert.rejects(
      () => loadLineSecrets("arn:bad", { getSecretValue: async () => "not-json" }),
      /有効な JSON/,
    );
  });
});
