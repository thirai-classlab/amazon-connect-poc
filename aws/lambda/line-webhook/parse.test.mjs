/**
 * parse.mjs のテスト(node:test)
 * 実行: node --test aws/lambda/line-webhook/parse.test.mjs
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parseWebhookEvents } from "./parse.mjs";

const body = (events) => JSON.stringify({ events });

describe("parseWebhookEvents", () => {
  test("message/text を text として正規化", () => {
    const events = parseWebhookEvents(
      body([
        {
          type: "message",
          replyToken: "rt1",
          source: { type: "user", userId: "U1" },
          message: { type: "text", text: "こんにちは" },
        },
      ]),
    );
    assert.deepEqual(events, [{ type: "text", lineUserId: "U1", replyToken: "rt1", text: "こんにちは" }]);
  });

  test("非テキストメッセージ(image/sticker)は unsupported として拾う", () => {
    const events = parseWebhookEvents(
      body([
        { type: "message", source: { userId: "U1" }, message: { type: "image", id: "1" } },
        { type: "message", source: { userId: "U2" }, message: { type: "sticker" } },
      ]),
    );
    assert.deepEqual(events, [
      { type: "unsupported", lineUserId: "U1", replyToken: undefined, messageType: "image" },
      { type: "unsupported", lineUserId: "U2", replyToken: undefined, messageType: "sticker" },
    ]);
  });

  test("follow / unfollow / postback を正規化", () => {
    const events = parseWebhookEvents(
      body([
        { type: "follow", replyToken: "rt", source: { userId: "U1" } },
        { type: "unfollow", source: { userId: "U2" } },
        { type: "postback", replyToken: "rt3", source: { userId: "U3" }, postback: { data: "action=end" } },
      ]),
    );
    assert.deepEqual(events, [
      { type: "follow", lineUserId: "U1", replyToken: "rt" },
      { type: "unfollow", lineUserId: "U2" },
      { type: "postback", lineUserId: "U3", replyToken: "rt3", data: "action=end" },
    ]);
  });

  test("userId 欠落(グループ等)や未知イベントは除外", () => {
    const events = parseWebhookEvents(
      body([
        { type: "message", source: { type: "group" }, message: { type: "text", text: "x" } },
        { type: "join", source: { userId: "U1" } },
        { type: "beacon", source: { userId: "U1" } },
      ]),
    );
    assert.deepEqual(events, []);
  });

  test("events 空・壊れた JSON は空配列", () => {
    assert.deepEqual(parseWebhookEvents(body([])), []);
    assert.deepEqual(parseWebhookEvents("{bad"), []);
    assert.deepEqual(parseWebhookEvents(undefined), []);
  });
});
