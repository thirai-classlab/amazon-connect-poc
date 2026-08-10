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
