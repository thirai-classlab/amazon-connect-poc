/**
 * messages.mjs のテスト(node:test)
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  parsePostbackAction,
  replyQuickReply,
  menuQuickReply,
  textMessage,
  welcomeMessages,
  closingMessages,
  fallbackMessages,
  extractUrl,
  materialFlexMessage,
  CONTROL_ACTIONS,
  FALLBACK_TEXT,
} from "./messages.mjs";

describe("parsePostbackAction", () => {
  test("action=end / action=menu を取り出す", () => {
    assert.equal(parsePostbackAction("action=end"), "end");
    assert.equal(parsePostbackAction("action=menu"), "menu");
    assert.equal(parsePostbackAction("foo=1&action=end"), "end");
  });
  test("該当なし・非文字列は null", () => {
    assert.equal(parsePostbackAction("foo=bar"), null);
    assert.equal(parsePostbackAction(undefined), null);
  });
});

describe("quick reply / messages", () => {
  test("replyQuickReply は 解決(end postback)と メニュー(menu postback)", () => {
    const qr = replyQuickReply();
    assert.equal(qr.items.length, 2);
    assert.equal(qr.items[0].action.type, "postback");
    assert.equal(qr.items[0].action.data, `action=${CONTROL_ACTIONS.END}`);
    assert.equal(qr.items[1].action.data, `action=${CONTROL_ACTIONS.MENU}`);
  });

  test("menuQuickReply は message アクションの主要トピック", () => {
    const qr = menuQuickReply();
    assert.ok(qr.items.length >= 5);
    assert.equal(qr.items[0].action.type, "message");
    assert.ok(qr.items[0].action.text.length > 0);
  });

  test("textMessage は quickReply 任意で付与", () => {
    assert.deepEqual(textMessage("hi"), { type: "text", text: "hi" });
    assert.ok(textMessage("hi", replyQuickReply()).quickReply);
  });

  test("welcome/closing/fallback の形", () => {
    assert.ok(welcomeMessages()[0].text.includes("デモ管理会社"));
    assert.ok(closingMessages()[0].text.includes("ありがとうございました"));
    assert.equal(fallbackMessages()[0].text, FALLBACK_TEXT);
    assert.ok(fallbackMessages()[0].quickReply);
    assert.equal(fallbackMessages("翻訳済み")[0].text, "翻訳済み");
  });
});

describe("extractUrl / materialFlexMessage", () => {
  test("extractUrl は最初の URL を返す(無ければ null)", () => {
    assert.equal(extractUrl("資料 https://ex.example/u/1 です"), "https://ex.example/u/1");
    assert.equal(extractUrl("URL はありません"), null);
  });

  test("materialFlexMessage は本文 + uri ボタンの Flex", () => {
    const m = materialFlexMessage("ご依頼の資料はこちらです: https://ex.example/u/1", "https://ex.example/u/1", replyQuickReply());
    assert.equal(m.type, "flex");
    const button = m.contents.footer.contents[0];
    assert.equal(button.action.type, "uri");
    assert.equal(button.action.uri, "https://ex.example/u/1");
    assert.ok(!m.contents.body.contents[0].text.includes("http")); // 本文から URL は除去
    assert.ok(m.quickReply);
  });
});
