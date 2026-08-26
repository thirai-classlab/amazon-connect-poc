/**
 * chat-turn.mjs のテスト(node:test)
 * 実行: node --test aws/lambda/line-shared/chat-turn.test.mjs
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  parseChatFrame,
  isBotMessage,
  runChatTurn,
  formatReplyText,
  detectLang,
  resolveUserLang,
  hasStrongLangSignal,
  translatePreserving,
  isFiller,
  isEscalationChatter,
} from "./chat-turn.mjs";
import { FALLBACK_TEXT } from "./messages.mjs";

function frame(role, content) {
  return JSON.stringify({
    topic: "aws/chat",
    content: JSON.stringify({ Type: "MESSAGE", ParticipantRole: role, Content: content }),
  });
}

describe("parseChatFrame", () => {
  test("aws/chat の MESSAGE をパースする", () => {
    assert.deepEqual(parseChatFrame(frame("AGENT", "hi")), {
      role: "AGENT",
      content: "hi",
      contentType: undefined,
    });
  });
  test("topic 違い・非 MESSAGE・壊れ JSON は null", () => {
    assert.equal(parseChatFrame(JSON.stringify({ topic: "aws/ping", content: "{}" })), null);
    assert.equal(
      parseChatFrame(JSON.stringify({ topic: "aws/chat", content: JSON.stringify({ Type: "EVENT" }) })),
      null,
    );
    assert.equal(parseChatFrame("{bad"), null);
  });
});

describe("formatReplyText", () => {
  test("先頭/末尾の空行を除去し連続空行を 1 行に圧縮する", () => {
    assert.equal(formatReplyText("\n\n家賃は27日です。\n\n\n口座振替です。\n\n"), "家賃は27日です。\n\n口座振替です。");
  });
  test("行末空白を落とし、段落区切り(空行1つ)は残す", () => {
    assert.equal(formatReplyText("一行目   \n\n二行目"), "一行目\n\n二行目");
  });
  test("非文字列は空文字", () => {
    assert.equal(formatReplyText(undefined), "");
  });
});

describe("detectLang", () => {
  test("仮名=ja / ハングル=ko / 簡体字=zh / ラテン=en", () => {
    assert.equal(detectLang("こんにちは"), "ja");
    assert.equal(detectLang("家賃の支払日は?"), "ja"); // 仮名を含む
    assert.equal(detectLang("안녕하세요"), "ko");
    assert.equal(detectLang("请告诉我租金的情况"), "zh"); // 簡体字専用字(请/诉)
    assert.equal(detectLang("hello"), "en");
    assert.equal(detectLang(""), "en");
  });
  test("漢字のみ(日中共通)は日本語に倒す(zh 誤判定しない)", () => {
    assert.equal(detectLang("契約更新"), "ja");
    assert.equal(detectLang("3万円で"), "ja"); // 仮名 で を含む
    assert.equal(detectLang("好的"), "ja"); // 共通字のみ → 既定 ja
    assert.equal(detectLang("101"), "en"); // 数字のみ → en(弱いシグナル)
  });
});

describe("hasStrongLangSignal / resolveUserLang", () => {
  test("強いシグナル(簡体字/仮名/ハングル)は検出を権威にする", () => {
    assert.equal(hasStrongLangSignal("请问"), true);
    assert.equal(hasStrongLangSignal("契約更新"), false); // 共通字のみは弱い
    assert.equal(resolveUserLang("请问房租", "ja"), "zh"); // セッションが ja でも簡体字が優先
  });
  test("弱いシグナルはセッション言語を維持する", () => {
    assert.equal(resolveUserLang("101", "zh"), "zh"); // 数字のみ → 会話言語維持
    assert.equal(resolveUserLang("好的", "zh"), "zh"); // 共通漢字 → 会話言語維持
    assert.equal(resolveUserLang("101", undefined), "en"); // セッション無し → 検出
    assert.equal(resolveUserLang("契約更新", undefined), "ja");
  });
});

describe("translatePreserving", () => {
  test("URL・受付番号は翻訳せず保全し、他区間だけ翻訳する", async () => {
    const translate = async (text) => `<${text}>`;
    const out = await translatePreserving(
      "資料はこちら https://ex.example/u/1 です 受付番号 R20260826-1 です",
      "ja",
      "en",
      translate,
    );
    assert.ok(out.includes("https://ex.example/u/1"), "URL 保全");
    assert.ok(out.includes("R20260826-1"), "受付番号 保全");
    assert.ok(out.includes("<資料はこちら "), "非保護区間は翻訳される");
  });
  test("保護対象が無ければ全体を1回翻訳", async () => {
    let calls = 0;
    const translate = async (text) => {
      calls += 1;
      return `T:${text}`;
    };
    assert.equal(await translatePreserving("家賃は27日です", "ja", "en", translate), "T:家賃は27日です");
    assert.equal(calls, 1);
  });
});

describe("isEscalationChatter", () => {
  test("「おつなぎ」を含めば true(LINE では抑制)", () => {
    assert.equal(isEscalationChatter("オペレーターにおつなぎいたします。"), true);
    assert.equal(isEscalationChatter("担当者より折り返しお電話いたします。"), false);
    assert.equal(isEscalationChatter("家賃は27日です"), false);
  });
});

describe("isFiller", () => {
  test("お待ちください を含めばフィラー", () => {
    assert.equal(isFiller("確認いたします。少々お待ちください。"), true);
    assert.equal(isFiller("しばらくお待ちください"), true);
    assert.equal(isFiller("家賃は毎月27日です。"), false);
    assert.equal(isFiller(null), false);
  });
});

describe("isBotMessage", () => {
  test("AGENT/SYSTEM の非空は true、CUSTOMER と空は false", () => {
    assert.equal(isBotMessage({ role: "AGENT", content: "x" }), true);
    assert.equal(isBotMessage({ role: "SYSTEM", content: "x" }), true);
    assert.equal(isBotMessage({ role: "CUSTOMER", content: "x" }), false);
    assert.equal(isBotMessage({ role: "AGENT", content: "" }), false);
    assert.equal(isBotMessage(null), false);
  });
});

/** connect/participant/socket/sessionStore/push の擬似を組み立てる */
function scenario({ existingSession = null, greeting = null, answer = "答えです", failFirstConn = false } = {}) {
  const calls = { startChatContact: 0, createConn: 0, sendMessage: [], push: [], put: null };
  let socket;
  let connAttempt = 0;
  const connect = {
    async startChatContact() {
      calls.startChatContact += 1;
      return { ContactId: `C${calls.startChatContact}`, ParticipantToken: `pt${calls.startChatContact}` };
    },
  };
  const participant = {
    async createParticipantConnection() {
      connAttempt += 1;
      if (failFirstConn && connAttempt === 1) throw new Error("stale");
      calls.createConn += 1;
      return { ConnectionCredentials: { ConnectionToken: "ct1" }, Websocket: { Url: "wss://x" } };
    },
    async sendMessage(input) {
      calls.sendMessage.push(input);
      setTimeout(() => socket._deliver("AGENT", answer), 5);
    },
  };
  const connectSocket = async () => {
    let cb = null;
    socket = {
      send() {
        if (greeting) setTimeout(() => socket._deliver("SYSTEM", greeting), 5);
      },
      onMessage(c) {
        cb = c;
      },
      close() {},
      _deliver(role, content) {
        if (cb) cb(frame(role, content));
      },
    };
    return socket;
  };
  const sessionStore = {
    async getSessionByUserId() {
      return existingSession;
    },
    async putSession(item) {
      calls.put = item;
    },
  };
  const loadSecrets = async () => ({ channelAccessToken: "cat" });
  const pushMessage = async (payload, token) => calls.push.push({ payload, token });
  const timing = { quietMs: 40, maxWaitMs: 600, newSendDelayMs: 80, reuseSendDelayMs: 20 };
  const config = {
    instanceId: "inst",
    contactFlowId: "flow",
    tableName: "tbl",
    secretArn: "arn",
    ttlSeconds: 3600,
  };
  return {
    deps: { connect, participant, connectSocket, sessionStore, loadSecrets, pushMessage, timing, config, now: () => 1000 },
    calls,
  };
}

describe("runChatTurn", () => {
  test("新規: greeting 到達で送信するが greeting は push せず AI 応答のみ返す", async () => {
    const { deps, calls } = scenario({ existingSession: null, greeting: "ようこそ(長い日英併記)", answer: "27日です" });
    const replies = await runChatTurn(deps, { lineUserId: "U1", text: "家賃は?" });

    assert.equal(calls.startChatContact, 1);
    assert.equal(calls.createConn, 1);
    assert.equal(calls.sendMessage.length, 1);
    assert.equal(calls.sendMessage[0].Content, "家賃は?");
    // greeting は push しない。ユーザー発話後の AI 応答のみ
    assert.deepEqual(replies, ["27日です"]);
    assert.equal(calls.push.length, 1);
    assert.equal(calls.push[0].payload.to, "U1");
    assert.equal(calls.push[0].payload.messages[0].text, "27日です");
    assert.ok(calls.push[0].payload.messages[0].quickReply, "クイックリプライが付与される");
    assert.equal(calls.push[0].token, "cat");
    assert.equal(calls.put.contactId, "C1");
  });

  test("継続: 既存セッション再利用・StartChatContact せず送信し応答を push", async () => {
    const { deps, calls } = scenario({
      existingSession: { lineUserId: "U1", contactId: "Cold", participantToken: "ptOld", expiresAt: 5000 },
      answer: "空室あります",
    });
    const replies = await runChatTurn(deps, { lineUserId: "U1", text: "空室は?" });

    assert.equal(calls.startChatContact, 0);
    assert.equal(calls.sendMessage.length, 1);
    assert.deepEqual(replies, ["空室あります"]);
    assert.equal(calls.push.length, 1);
  });

  test("中国語: 受信を日本語に翻訳して送信し、AI 応答を中国語に翻訳して push", async () => {
    const { deps, calls } = scenario({
      existingSession: { lineUserId: "U1", contactId: "Cold", participantToken: "ptOld", expiresAt: 5000 },
      answer: "毎月27日です",
    });
    const tcalls = [];
    deps.translate = async (text, source, target) => {
      tcalls.push({ text, source, target });
      return `[${target}]${text}`;
    };
    const replies = await runChatTurn(deps, { lineUserId: "U1", text: "请告诉我租金" });

    // 受信 zh→ja に翻訳して Connect へ送る
    assert.deepEqual(tcalls[0], { text: "请告诉我租金", source: "zh", target: "ja" });
    assert.equal(calls.sendMessage[0].Content, "[ja]请告诉我租金");
    // AI 応答(日本語)を ja→zh に翻訳して push
    assert.ok(tcalls.some((t) => t.source === "ja" && t.target === "zh" && t.text === "毎月27日です"));
    assert.deepEqual(replies, ["[zh]毎月27日です"]);
  });

  test("日本語/英語は翻訳せずそのまま(passthrough)", async () => {
    const { deps, calls } = scenario({
      existingSession: { lineUserId: "U1", contactId: "Cold", participantToken: "ptOld", expiresAt: 5000 },
      answer: "Hello!",
    });
    let translateCalled = false;
    deps.translate = async () => {
      translateCalled = true;
      return "x";
    };
    const replies = await runChatTurn(deps, { lineUserId: "U1", text: "hello" });
    assert.equal(translateCalled, false);
    assert.equal(calls.sendMessage[0].Content, "hello");
    assert.deepEqual(replies, ["Hello!"]);
  });

  test("エスカレーションの「おつなぎ」前置きは push せず折り返し文言のみ返す", async () => {
    const pushed = [];
    let live = null;
    const participant = {
      async createParticipantConnection() {
        return { ConnectionCredentials: { ConnectionToken: "ct" }, Websocket: { Url: "wss" } };
      },
      async sendMessage() {
        const s = live;
        setTimeout(() => s._deliver("SYSTEM", "オペレーターにおつなぎいたします。"), 5);
        setTimeout(() => s._deliver("SYSTEM", "お問い合わせを承りました。担当者より折り返しお電話いたします。"), 15);
      },
    };
    const connectSocket = async () => {
      let cb = null;
      live = { send() {}, onMessage(c) { cb = c; }, close() {}, _deliver: (r, c) => cb && cb(frame(r, c)) };
      return live;
    };
    const deps = {
      connect: { async startChatContact() { return { ContactId: "C", ParticipantToken: "pt" }; } },
      participant,
      connectSocket,
      sessionStore: {
        async getSessionByUserId() {
          return { lineUserId: "U1", contactId: "C", participantToken: "pt", expiresAt: 5000 };
        },
        async putSession() {},
      },
      loadSecrets: async () => ({ channelAccessToken: "cat" }),
      pushMessage: async (p) => pushed.push(p.messages[0].text),
      timing: { quietMs: 40, maxWaitMs: 400, newSendDelayMs: 20, reuseSendDelayMs: 20 },
      config: { instanceId: "i", contactFlowId: "f", tableName: "t", secretArn: "s", ttlSeconds: 3600 },
      now: () => 1000,
    };
    const replies = await runChatTurn(deps, { lineUserId: "U1", text: "担当者と話したい" });
    assert.deepEqual(replies, ["お問い合わせを承りました。担当者より折り返しお電話いたします。"]);
    assert.deepEqual(pushed, ["お問い合わせを承りました。担当者より折り返しお電話いたします。"]);
  });

  test("応答0件ならフォールバック文言を push する(沈黙にしない)", async () => {
    const pushed = [];
    let live = null;
    const participant = {
      async createParticipantConnection() {
        return { ConnectionCredentials: { ConnectionToken: "ct" }, Websocket: { Url: "wss" } };
      },
      async sendMessage() {
        /* 何も配信しない(AI 無応答をシミュレート) */
      },
    };
    const connectSocket = async () => {
      let cb = null;
      live = { send() {}, onMessage(c) { cb = c; }, close() {}, _deliver: (r, c) => cb && cb(frame(r, c)) };
      return live;
    };
    const deps = {
      connect: { async startChatContact() { return { ContactId: "C", ParticipantToken: "pt" }; } },
      participant,
      connectSocket,
      sessionStore: { async getSessionByUserId() { return null; }, async putSession() {} },
      loadSecrets: async () => ({ channelAccessToken: "cat" }),
      pushMessage: async (p) => pushed.push(p.messages[0].text),
      timing: { quietMs: 30, maxWaitMs: 120, newSendDelayMs: 20, reuseSendDelayMs: 20 },
      config: { instanceId: "i", contactFlowId: "f", tableName: "t", secretArn: "s", ttlSeconds: 3600 },
      now: () => 1000,
    };
    const replies = await runChatTurn(deps, { lineUserId: "U1", text: "こんにちは" });
    assert.deepEqual(replies, []);
    assert.deepEqual(pushed, [FALLBACK_TEXT]);
  });

  test("待機フィラーの重複を抑制し 1 つだけ push する", async () => {
    const pushed = [];
    let live = null;
    const connect = { async startChatContact() { return { ContactId: "C", ParticipantToken: "pt" }; } };
    const participant = {
      async createParticipantConnection() {
        return { ConnectionCredentials: { ConnectionToken: "ct" }, Websocket: { Url: "wss" } };
      },
      async sendMessage() {
        const s = live;
        setTimeout(() => s._deliver("SYSTEM", "確認いたします。少々お待ちください。"), 5);
        setTimeout(() => s._deliver("SYSTEM", "ゴミ出しについて確認いたします。少々お待ちください。"), 15);
        setTimeout(() => s._deliver("AGENT", "毎週火曜です。"), 25);
      },
    };
    const connectSocket = async () => {
      let cb = null;
      live = { send() {}, onMessage(c) { cb = c; }, close() {}, _deliver: (r, c) => cb && cb(frame(r, c)) };
      return live;
    };
    const deps = {
      connect,
      participant,
      connectSocket,
      sessionStore: {
        async getSessionByUserId() {
          return { lineUserId: "U1", contactId: "C", participantToken: "pt", expiresAt: 5000 };
        },
        async putSession() {},
      },
      loadSecrets: async () => ({ channelAccessToken: "cat" }),
      pushMessage: async (p) => pushed.push(p.messages[0].text),
      timing: { quietMs: 60, maxWaitMs: 500, newSendDelayMs: 20, reuseSendDelayMs: 20 },
      config: { instanceId: "i", contactFlowId: "f", tableName: "t", secretArn: "s", ttlSeconds: 3600 },
      now: () => 1000,
    };
    const replies = await runChatTurn(deps, { lineUserId: "U1", text: "ゴミ出しは?" });
    // フィラーは 1 つだけ + 実回答(2 つ目の「少々お待ちください」は抑制)
    assert.deepEqual(replies, ["確認いたします。少々お待ちください。", "毎週火曜です。"]);
    assert.deepEqual(pushed, ["確認いたします。少々お待ちください。", "毎週火曜です。"]);
  });

  test("継続コンタクトが無応答(死んだコンタクト)なら新規で再試行して応答を得る", async () => {
    const calls = { startChatContact: 0, sendMessage: [], push: [] };
    let attempt = 0;
    let live = null;
    const connect = {
      async startChatContact() {
        calls.startChatContact += 1;
        return { ContactId: `Cnew${calls.startChatContact}`, ParticipantToken: "ptnew" };
      },
    };
    const participant = {
      async createParticipantConnection() {
        return { ConnectionCredentials: { ConnectionToken: "ct" }, Websocket: { Url: "wss://x" } };
      },
      async sendMessage(input) {
        calls.sendMessage.push(input);
        const s = live;
        if (attempt === 2) setTimeout(() => s._deliver("AGENT", "再試行応答"), 5); // 1回目は無応答
      },
    };
    const connectSocket = async () => {
      attempt += 1;
      let cb = null;
      live = { send() {}, onMessage(c) { cb = c; }, close() {}, _deliver: (r, c) => cb && cb(frame(r, c)) };
      return live;
    };
    const sessionStore = {
      async getSessionByUserId() {
        return { lineUserId: "U1", contactId: "Cdead", participantToken: "ptDead", expiresAt: 5000 };
      },
      async putSession() {},
    };
    const deps = {
      connect,
      participant,
      connectSocket,
      sessionStore,
      loadSecrets: async () => ({ channelAccessToken: "cat" }),
      pushMessage: async (p) => calls.push.push(p),
      timing: { quietMs: 40, maxWaitMs: 150, newSendDelayMs: 20, reuseSendDelayMs: 20 },
      config: { instanceId: "i", contactFlowId: "f", tableName: "t", secretArn: "s", ttlSeconds: 3600 },
      now: () => 1000,
    };
    const replies = await runChatTurn(deps, { lineUserId: "U1", text: "こんにちは" });
    assert.equal(calls.startChatContact, 1); // 無応答検知で新規作成して再試行
    assert.deepEqual(replies, ["再試行応答"]);
  });

  test("継続コンタクト失効: CreateParticipantConnection 失敗時は新規で開き直す", async () => {
    const { deps, calls } = scenario({
      existingSession: { lineUserId: "U1", contactId: "Cold", participantToken: "ptOld", expiresAt: 5000 },
      answer: "再開しました",
      failFirstConn: true,
    });
    const replies = await runChatTurn(deps, { lineUserId: "U1", text: "もしもし" });

    assert.equal(calls.startChatContact, 1); // 失効検知で新規化
    assert.deepEqual(replies, ["再開しました"]);
  });
});
