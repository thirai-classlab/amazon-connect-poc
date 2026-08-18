/**
 * qic-session-data Lambda のテスト(node:test)
 *
 * 音声入口フロー(poc-voice-entry)が CreateWisdomSession 直後に本 Lambda を呼び、
 * 発信者番号($.CustomerEndpoint.Address)を Q in Connect セッションデータ
 * (UpdateSessionData / namespace=Custom / key=callerPhoneNumber)へ登録する。
 * AI プロンプトは {{$.Custom.callerPhoneNumber}} で参照する(公式仕様:
 * docs.aws.amazon.com/connect/latest/adminguide/ai-agent-session.html)。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  SESSION_DATA_KEY,
  CHANNEL_MODE_KEY,
  parseSessionArn,
  buildSessionDataRequest,
  createHandler,
} from "./index.mjs";

const SESSION_ARN =
  "arn:aws:wisdom:ap-northeast-1:350655711289:session/39192a4e-2f38-436a-b26d-9c5733915323/0af9c1c1-71b2-4d0e-9421-4fd5b0d2e2a1";

function connectEvent({ parameters = {}, address } = {}) {
  return {
    Details: {
      ContactData: {
        CustomerEndpoint: address === undefined ? null : { Address: address, Type: "TELEPHONE_NUMBER" },
      },
      Parameters: parameters,
    },
    Name: "ContactFlowEvent",
  };
}

describe("parseSessionArn", () => {
  test("Wisdom セッション ARN から assistantId と sessionId を取り出す", () => {
    assert.deepEqual(parseSessionArn(SESSION_ARN), {
      assistantId: "39192a4e-2f38-436a-b26d-9c5733915323",
      sessionId: "0af9c1c1-71b2-4d0e-9421-4fd5b0d2e2a1",
    });
  });

  test("セッション以外の ARN・不正文字列は null", () => {
    assert.equal(parseSessionArn("arn:aws:wisdom:ap-northeast-1:350655711289:assistant/39192a4e-2f38-436a-b26d-9c5733915323"), null);
    assert.equal(parseSessionArn("not-an-arn"), null);
    assert.equal(parseSessionArn(undefined), null);
  });
});

describe("buildSessionDataRequest", () => {
  test("Parameters の発信者番号とセッション ARN から UpdateSessionData 入力を組み立てる", () => {
    const request = buildSessionDataRequest(
      connectEvent({ parameters: { callerPhoneNumber: "+818012345678", wisdomSessionArn: SESSION_ARN } }),
    );
    assert.equal(request.skip, false);
    assert.deepEqual(request.input, {
      assistantId: "39192a4e-2f38-436a-b26d-9c5733915323",
      sessionId: "0af9c1c1-71b2-4d0e-9421-4fd5b0d2e2a1",
      namespace: "Custom",
      data: [{ key: SESSION_DATA_KEY, value: { stringValue: "+818012345678" } }],
    });
  });

  test("Parameters に番号が無い場合は ContactData.CustomerEndpoint.Address にフォールバックする", () => {
    const request = buildSessionDataRequest(
      connectEvent({ parameters: { wisdomSessionArn: SESSION_ARN }, address: "+14028107536" }),
    );
    assert.equal(request.skip, false);
    assert.equal(request.input.data[0].value.stringValue, "+14028107536");
  });

  test("発信者番号が E.164 でない(anonymous 等)場合は登録をスキップする", () => {
    const request = buildSessionDataRequest(
      connectEvent({ parameters: { callerPhoneNumber: "anonymous", wisdomSessionArn: SESSION_ARN } }),
    );
    assert.equal(request.skip, true);
    assert.match(request.reason, /E\.164/);
  });

  test("セッション ARN が不正な場合は登録をスキップする", () => {
    const request = buildSessionDataRequest(
      connectEvent({ parameters: { callerPhoneNumber: "+818012345678", wisdomSessionArn: "broken" } }),
    );
    assert.equal(request.skip, true);
    assert.match(request.reason, /wisdomSessionArn/);
  });
});

describe("buildSessionDataRequest: channelMode(任意キー)", () => {
  const baseParameters = { callerPhoneNumber: "+818012345678", wisdomSessionArn: SESSION_ARN };

  test("channelMode が有効な短い英字なら callerPhoneNumber と同じ data 配列に登録する", () => {
    const request = buildSessionDataRequest(
      connectEvent({ parameters: { ...baseParameters, channelMode: "broker" } }),
    );
    assert.equal(request.skip, false);
    assert.deepEqual(request.input.data, [
      { key: SESSION_DATA_KEY, value: { stringValue: "+818012345678" } },
      { key: CHANNEL_MODE_KEY, value: { stringValue: "broker" } },
    ]);
  });

  test("channelMode 欠落時は従来どおり callerPhoneNumber のみ登録する", () => {
    const request = buildSessionDataRequest(connectEvent({ parameters: baseParameters }));
    assert.equal(request.skip, false);
    assert.deepEqual(request.input.data, [
      { key: SESSION_DATA_KEY, value: { stringValue: "+818012345678" } },
    ]);
  });

  test("channelMode が空値なら channelMode の登録をスキップする", () => {
    for (const empty of ["", "   "]) {
      const request = buildSessionDataRequest(
        connectEvent({ parameters: { ...baseParameters, channelMode: empty } }),
      );
      assert.equal(request.skip, false);
      assert.deepEqual(
        request.input.data.map((d) => d.key),
        [SESSION_DATA_KEY],
        `channelMode=${JSON.stringify(empty)} は登録しない`,
      );
    }
  });

  test("channelMode が短い英字以外(記号・数字・和文・過長)なら channelMode の登録をスキップする", () => {
    const invalidValues = ["broker-1", "broker mode", "123", "ブローカー", "a".repeat(17)];
    for (const invalid of invalidValues) {
      const request = buildSessionDataRequest(
        connectEvent({ parameters: { ...baseParameters, channelMode: invalid } }),
      );
      assert.equal(request.skip, false, `channelMode=${JSON.stringify(invalid)} でも電話番号登録は継続`);
      assert.deepEqual(
        request.input.data.map((d) => d.key),
        [SESSION_DATA_KEY],
        `channelMode=${JSON.stringify(invalid)} は登録しない`,
      );
    }
  });

  test("channelMode が有効なら callerPhoneNumber が無くても channelMode だけを登録する(チャット仲介)", () => {
    // チャットは発信者番号が存在せず HostedWidget-channelMode 属性で channelMode='broker' だけが来る。
    // 発信者番号の有無に依存せず channelMode を登録できること(監査 B1 の是正)。
    const request = buildSessionDataRequest(
      connectEvent({ parameters: { wisdomSessionArn: SESSION_ARN, channelMode: "broker" } }),
    );
    assert.equal(request.skip, false);
    assert.deepEqual(request.input.data, [
      { key: CHANNEL_MODE_KEY, value: { stringValue: "broker" } },
    ]);
  });

  test("channelMode が有効なら callerPhoneNumber が anonymous(非通知 broker)でも channelMode だけを登録する", () => {
    // 匿名/非通知発信の broker 通話(監査 B3)。callerPhoneNumber は登録せず channelMode は残す。
    const request = buildSessionDataRequest(
      connectEvent({ parameters: { callerPhoneNumber: "anonymous", wisdomSessionArn: SESSION_ARN, channelMode: "broker" } }),
    );
    assert.equal(request.skip, false);
    assert.deepEqual(
      request.input.data.map((d) => d.key),
      [CHANNEL_MODE_KEY],
      "anonymous の callerPhoneNumber は登録せず channelMode のみ登録する",
    );
  });

  test("callerPhoneNumber も channelMode も無効なら全体をスキップする", () => {
    const request = buildSessionDataRequest(
      connectEvent({ parameters: { callerPhoneNumber: "anonymous", wisdomSessionArn: SESSION_ARN, channelMode: "broker-1" } }),
    );
    assert.equal(request.skip, true);
    assert.equal(typeof request.reason, "string");
  });

  test("登録対象があっても wisdomSessionArn が不正なら全体をスキップする", () => {
    const request = buildSessionDataRequest(
      connectEvent({ parameters: { wisdomSessionArn: "broken", channelMode: "broker" } }),
    );
    assert.equal(request.skip, true);
    assert.match(request.reason, /wisdomSessionArn/);
  });
});

describe("handler", () => {
  test("UpdateSessionData を送出し STRING_MAP 互換(フラットな文字列値)で success=true を返す", async () => {
    const calls = [];
    const handler = createHandler({
      sendCommand: async (commandName, input) => {
        calls.push({ commandName, input });
        return {};
      },
    });
    const result = await handler(
      connectEvent({ parameters: { callerPhoneNumber: "+818012345678", wisdomSessionArn: SESSION_ARN } }),
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].commandName, "UpdateSessionData");
    assert.equal(calls[0].input.namespace, "Custom");
    assert.deepEqual(result, { success: "true", callerPhoneNumber: "+818012345678" });
    for (const value of Object.values(result)) {
      assert.equal(typeof value, "string", "Connect の STRING_MAP 応答は値も文字列であること");
    }
  });

  test("スキップ条件では API を呼ばず success=false と理由を返す(フローは継続)", async () => {
    const calls = [];
    const handler = createHandler({
      sendCommand: async (...args) => {
        calls.push(args);
        return {};
      },
    });
    const result = await handler(connectEvent({ parameters: { wisdomSessionArn: SESSION_ARN } }));
    assert.equal(calls.length, 0);
    assert.equal(result.success, "false");
    assert.equal(typeof result.reason, "string");
  });

  test("channelMode 登録時は STRING_MAP 互換の応答に channelMode を含める", async () => {
    const calls = [];
    const handler = createHandler({
      sendCommand: async (commandName, input) => {
        calls.push({ commandName, input });
        return {};
      },
    });
    const result = await handler(
      connectEvent({
        parameters: { callerPhoneNumber: "+818012345678", wisdomSessionArn: SESSION_ARN, channelMode: "broker" },
      }),
    );
    assert.equal(calls.length, 1);
    assert.deepEqual(
      calls[0].input.data.map((d) => d.key),
      [SESSION_DATA_KEY, CHANNEL_MODE_KEY],
    );
    assert.deepEqual(result, {
      success: "true",
      callerPhoneNumber: "+818012345678",
      channelMode: "broker",
    });
    for (const value of Object.values(result)) {
      assert.equal(typeof value, "string", "Connect の STRING_MAP 応答は値も文字列であること");
    }
  });

  test("UpdateSessionData の失敗は throw せず success=false で返す(音声フローを止めない)", async () => {
    const handler = createHandler({
      sendCommand: async () => {
        throw new Error("AccessDeniedException");
      },
    });
    const result = await handler(
      connectEvent({ parameters: { callerPhoneNumber: "+818012345678", wisdomSessionArn: SESSION_ARN } }),
    );
    assert.equal(result.success, "false");
    assert.match(result.reason, /AccessDeniedException/);
  });
});
