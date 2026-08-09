/**
 * qconnect-client.mjs の単体テスト(node:test)
 *
 * 実行: node --test aws/lambda/mcp-server/qconnect-client.test.mjs
 *
 * - searchFaq: QueryAssistant 呼び出しと結果マッピング(contentText 抜粋)
 * - resolveConnectContactId: GetSession / SearchSessions による実 ContactId 解決
 *   (解決失敗時は throw せず null — 起票自体を止めない契約)
 * AWS SDK は sendCommand を注入してモックする。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  createQConnectClient,
  FAQ_SEARCH_MAX_RESULTS,
  FAQ_MIN_RELEVANCE_SCORE,
  FAQ_SEARCH_TIMEOUT_MS,
  SESSION_RESOLVE_TIMEOUT_MS,
} from "./qconnect-client.mjs";

const ASSISTANT_ID = "39192a4e-2f38-436a-b26d-9c5733915323";

/** QueryAssistant の実応答形状(2026-08-09 実測)を模した結果 1 件 */
function queryResult(excerptText, title = "a0Bfj00000i0JHTEA2", relevanceScore = 0.67) {
  return {
    resultId: "r-1",
    document: {
      contentReference: { knowledgeBaseId: "kb-1" },
      title: { text: title, highlights: [] },
      excerpt: { text: excerptText, highlights: [] },
    },
    relevanceScore,
  };
}

function createSendCommandMock(responders = {}) {
  const calls = [];
  const fn = async (commandName, input) => {
    calls.push({ commandName, input });
    const responder = responders[commandName];
    if (!responder) {
      throw new Error(`unexpected command: ${commandName}`);
    }
    return responder(input);
  };
  return { fn, calls };
}

describe("searchFaq", () => {
  test("QueryAssistant を assistantId / queryText / maxResults で呼び出す", async () => {
    // Arrange
    const { fn, calls } = createSendCommandMock({
      QueryAssistant: () => ({ results: [queryResult("家賃は毎月27日に口座振替")] }),
    });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    // Act
    await client.searchFaq("家賃の支払日");

    // Assert
    assert.deepEqual(calls, [
      {
        commandName: "QueryAssistant",
        input: {
          assistantId: ASSISTANT_ID,
          queryText: "家賃の支払日",
          maxResults: FAQ_SEARCH_MAX_RESULTS,
        },
      },
    ]);
  });

  test("結果を contentText / title / relevanceScore にマッピングして返す", async () => {
    const { fn } = createSendCommandMock({
      QueryAssistant: () => ({
        results: [
          queryResult("家賃は毎月27日に翌月分を口座振替で引き落とし", "faq-1", 0.67),
          queryResult("内見予約は前日までに", "faq-2", 0.51),
        ],
      }),
    });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    const result = await client.searchFaq("家賃の支払日");

    assert.deepEqual(result, {
      found: true,
      results: [
        { contentText: "家賃は毎月27日に翌月分を口座振替で引き落とし", title: "faq-1", relevanceScore: 0.67 },
        { contentText: "内見予約は前日までに", title: "faq-2", relevanceScore: 0.51 },
      ],
    });
  });

  test("結果 0 件は found:false と Escalate 誘導メッセージを返す", async () => {
    const { fn } = createSendCommandMock({ QueryAssistant: () => ({ results: [] }) });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    const result = await client.searchFaq("存在しない質問");

    assert.equal(result.found, false);
    assert.deepEqual(result.results, []);
    assert.match(result.message, /Escalate/);
  });

  test("excerpt が無い結果はスキップする(応答形状の揺れに耐える)", async () => {
    const { fn } = createSendCommandMock({
      QueryAssistant: () => ({
        results: [{ resultId: "broken", document: {} }, queryResult("有効な抜粋")],
      }),
    });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    const result = await client.searchFaq("質問");

    assert.equal(result.found, true);
    assert.equal(result.results.length, 1);
    assert.equal(result.results[0].contentText, "有効な抜粋");
  });

  test("relevanceScore が閾値未満の結果は除外し、全滅時は found:false + Escalate 誘導を返す", async () => {
    // Arrange: QueryAssistant は無関係な質問でも常に上位 N 件を返す(実測 2026-08-09:
    // 「量子コンピュータの故障」で 0.42 の修繕 FAQ が返る)ため、閾値でノイズを落とす
    const { fn } = createSendCommandMock({
      QueryAssistant: () => ({
        results: [queryResult("無関係な抜粋 A", "faq-1", 0.45), queryResult("無関係な抜粋 B", "faq-2", 0.42)],
      }),
    });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    // Act
    const result = await client.searchFaq("量子コンピュータの故障");

    // Assert
    assert.equal(result.found, false);
    assert.deepEqual(result.results, []);
    assert.match(result.message, /Escalate/);
  });

  test("閾値以上と未満が混在する場合は閾値以上の結果のみ返す", async () => {
    const { fn } = createSendCommandMock({
      QueryAssistant: () => ({
        results: [
          queryResult("関連する抜粋", "faq-1", 0.7),
          queryResult("無関係な抜粋", "faq-2", 0.45),
        ],
      }),
    });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    const result = await client.searchFaq("家賃の支払日");

    assert.equal(result.found, true);
    assert.deepEqual(
      result.results.map((r) => r.contentText),
      ["関連する抜粋"],
    );
  });

  test("relevanceScore が無い結果は除外しない(API 形状変化へのフェイルオープン)", async () => {
    const broken = queryResult("スコア無しの抜粋");
    delete broken.relevanceScore;
    const { fn } = createSendCommandMock({ QueryAssistant: () => ({ results: [broken] }) });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    const result = await client.searchFaq("質問");

    assert.equal(result.found, true);
    assert.equal(result.results[0].contentText, "スコア無しの抜粋");
    assert.equal(result.results[0].relevanceScore, null);
  });

  test("閾値定数は実測キャリブレーション値(0.5)である", () => {
    // 実測(2026-08-09 実 KB): 正解ヒット 0.53〜0.71 / 無関係ヒット 0.39〜0.49
    assert.equal(FAQ_MIN_RELEVANCE_SCORE, 0.5);
  });

  test("QueryAssistant が期限内に応答しない場合は TimeoutError で reject する", async () => {
    // Arrange: SDK 既定はタイムアウト無効のため、ハングすると Lambda 25 秒まで停止する
    const hangingSendCommand = () => new Promise(() => {});
    const client = createQConnectClient({
      assistantId: ASSISTANT_ID,
      sendCommand: hangingSendCommand,
      faqSearchTimeoutMs: 20,
    });

    // Act & Assert
    await assert.rejects(client.searchFaq("質問"), (error) => error.name === "TimeoutError");
  });

  test("既定のタイムアウトは照会系 8 秒 / セッション解決 4 秒(Lambda 25 秒の内側)", () => {
    assert.equal(FAQ_SEARCH_TIMEOUT_MS, 8000);
    assert.equal(SESSION_RESOLVE_TIMEOUT_MS, 4000);
  });

  test("assistantId 未設定はエラーを投げる(設定ミスの検知)", async () => {
    const { fn, calls } = createSendCommandMock({});
    const client = createQConnectClient({ assistantId: undefined, sendCommand: fn });

    await assert.rejects(client.searchFaq("質問"), /ASSISTANT_ID/);
    assert.equal(calls.length, 0);
  });

  test("QueryAssistant の例外は伝播する(index.mjs の汎用エラー処理に任せる)", async () => {
    const { fn } = createSendCommandMock({
      QueryAssistant: () => {
        throw new Error("AccessDeniedException");
      },
    });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    await assert.rejects(client.searchFaq("質問"), /AccessDeniedException/);
  });
});

describe("resolveConnectContactId", () => {
  test("GetSession でセッション名(= 実 Connect ContactId)を解決する", async () => {
    // Arrange
    const { fn, calls } = createSendCommandMock({
      GetSession: () => ({ session: { name: "real-contact-id-uuid", sessionId: "sess-1" } }),
    });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    // Act
    const resolved = await client.resolveConnectContactId({ hints: ["sess-1"] });

    // Assert
    assert.equal(resolved, "real-contact-id-uuid");
    assert.deepEqual(calls[0], {
      commandName: "GetSession",
      input: { assistantId: ASSISTANT_ID, sessionId: "sess-1" },
    });
  });

  test("複数ヒントは先頭(clientContext 由来)を優先し、失敗したら次のヒントへフォールバックする", async () => {
    const { fn, calls } = createSendCommandMock({
      GetSession: (input) => {
        if (input.sessionId === "bad-hint") {
          throw new Error("ResourceNotFoundException");
        }
        return { session: { name: "resolved-from-second" } };
      },
    });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    const resolved = await client.resolveConnectContactId({ hints: ["bad-hint", "good-hint"] });

    assert.equal(resolved, "resolved-from-second");
    assert.deepEqual(
      calls.map((c) => c.input.sessionId),
      ["bad-hint", "good-hint"],
    );
  });

  test("GetSession 全滅時は SearchSessions(name=ヒント)でヒント自体が ContactId か確認する", async () => {
    const { fn, calls } = createSendCommandMock({
      GetSession: () => {
        throw new Error("ValidationException");
      },
      SearchSessions: () => ({ sessionSummaries: [{ sessionId: "sess-9" }] }),
    });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    const resolved = await client.resolveConnectContactId({ hints: ["maybe-contact-id"] });

    assert.equal(resolved, "maybe-contact-id");
    const search = calls.find((c) => c.commandName === "SearchSessions");
    assert.deepEqual(search.input, {
      assistantId: ASSISTANT_ID,
      searchExpression: {
        filters: [{ field: "name", operator: "equals", value: "maybe-contact-id" }],
      },
    });
  });

  test("SearchSessions が 0 件なら null(解決失敗でも throw しない)", async () => {
    const { fn } = createSendCommandMock({
      GetSession: () => {
        throw new Error("ResourceNotFoundException");
      },
      SearchSessions: () => ({ sessionSummaries: [] }),
    });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    const resolved = await client.resolveConnectContactId({ hints: ["unknown"] });

    assert.equal(resolved, null);
  });

  test("SearchSessions の例外も握って null を返す(起票を止めない)", async () => {
    const { fn } = createSendCommandMock({
      GetSession: () => {
        throw new Error("AccessDeniedException");
      },
      SearchSessions: () => {
        throw new Error("AccessDeniedException");
      },
    });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    const resolved = await client.resolveConnectContactId({ hints: ["hint"] });

    assert.equal(resolved, null);
  });

  test("空・重複・非文字列のヒントは除外し、ヒント無しは API を呼ばず null", async () => {
    const { fn, calls } = createSendCommandMock({
      GetSession: () => ({ session: { name: "resolved" } }),
    });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    const resolvedEmpty = await client.resolveConnectContactId({ hints: ["", "  ", null, undefined] });
    assert.equal(resolvedEmpty, null);
    assert.equal(calls.length, 0);

    const resolved = await client.resolveConnectContactId({ hints: ["dup", "dup"] });
    assert.equal(resolved, "resolved");
    assert.equal(calls.length, 1, "重複ヒントは 1 回だけ照会する");
  });

  test("GetSession が name 空のセッションを返した場合は解決とみなさない", async () => {
    const { fn } = createSendCommandMock({
      GetSession: () => ({ session: { name: "" } }),
      SearchSessions: () => ({ sessionSummaries: [] }),
    });
    const client = createQConnectClient({ assistantId: ASSISTANT_ID, sendCommand: fn });

    const resolved = await client.resolveConnectContactId({ hints: ["sess-1"] });

    assert.equal(resolved, null);
  });

  test("GetSession がハングしても期限で打ち切り null を返す(起票を止めない契約を守る)", async () => {
    // Arrange: 解決はベストエフォート。ハングが 15 秒の Apex 起票を巻き込んではならない
    const hangingSendCommand = () => new Promise(() => {});
    const client = createQConnectClient({
      assistantId: ASSISTANT_ID,
      sendCommand: hangingSendCommand,
      sessionResolveTimeoutMs: 20,
    });

    // Act
    const resolved = await client.resolveConnectContactId({ hints: ["sess-1"] });

    // Assert
    assert.equal(resolved, null);
  });

  test("assistantId 未設定でも throw せず null(起票を止めない)", async () => {
    const { fn, calls } = createSendCommandMock({});
    const client = createQConnectClient({ assistantId: undefined, sendCommand: fn });

    const resolved = await client.resolveConnectContactId({ hints: ["sess-1"] });

    assert.equal(resolved, null);
    assert.equal(calls.length, 0);
  });
});
