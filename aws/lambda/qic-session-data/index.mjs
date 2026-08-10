/**
 * qic-session-data: 発信者番号を Q in Connect セッションデータへ登録する Lambda。
 *
 * 音声入口フロー(poc-voice-entry)が CreateWisdomSession 直後に本 Lambda を
 * Invoke AWS Lambda function ブロックで呼び出す(公式手順:
 * https://docs.aws.amazon.com/connect/latest/adminguide/ai-agent-session.html)。
 *
 * - 入力(フローの LambdaInvocationAttributes):
 *     callerPhoneNumber = $.CustomerEndpoint.Address(E.164)
 *     wisdomSessionArn  = $.Wisdom.SessionArn
 * - 処理: qconnect UpdateSessionData(namespace=Custom, key=callerPhoneNumber)
 * - AI 側: オーケストレーションプロンプトの {{$.Custom.callerPhoneNumber}} で参照し、
 *   identify ツールの入力(phoneE164)に使う(チャットでは未設定 = 空文字)
 * - 失敗・スキップ時も throw しない(音声フローを止めない。フロー側はエラー分岐でも
 *   Lex へ進む配線とし、AI は番号なし = チャネル既定の応対にフォールバックする)
 *
 * 応答は Connect の STRING_MAP 制約(フラットな文字列 key-value)に従う。
 */

/** Q in Connect セッションデータのキー(AI プロンプト側 {{$.Custom.callerPhoneNumber}} と対) */
export const SESSION_DATA_KEY = "callerPhoneNumber";

/** E.164 電話番号パターン(mcp-server/tools.mjs・Apex BotIdentifyService と同一) */
export const E164_PATTERN = /^\+[1-9][0-9]{6,14}$/;

/** Wisdom セッション ARN: arn:aws:wisdom:<region>:<acct>:session/<assistantId>/<sessionId> */
const SESSION_ARN_PATTERN =
  /^arn:aws:wisdom:[a-z0-9-]+:\d{12}:session\/([a-f0-9-]{36})\/([a-f0-9-]{36})$/;

let sdkClient = null;

/** 既定の sendCommand: ランタイム同梱 SDK v3 を動的 import してコマンドを送出する */
async function defaultSendCommand(commandName, input) {
  const sdk = await import("@aws-sdk/client-qconnect");
  sdkClient ??= new sdk.QConnectClient({});
  const Command = sdk[`${commandName}Command`];
  if (typeof Command !== "function") {
    throw new Error(`@aws-sdk/client-qconnect に ${commandName}Command が存在しません`);
  }
  return sdkClient.send(new Command(input));
}

/**
 * Wisdom セッション ARN から assistantId / sessionId を取り出す(純関数)。
 *
 * @param {string|undefined} arn
 * @returns {{ assistantId: string, sessionId: string } | null}
 */
export function parseSessionArn(arn) {
  if (typeof arn !== "string") {
    return null;
  }
  const match = SESSION_ARN_PATTERN.exec(arn.trim());
  return match === null ? null : { assistantId: match[1], sessionId: match[2] };
}

/**
 * Connect フローイベントから UpdateSessionData 入力を組み立てる(純関数)。
 * 発信者番号は Parameters.callerPhoneNumber を優先し、
 * 無ければ ContactData.CustomerEndpoint.Address にフォールバックする。
 *
 * @param {object} event Connect の Invoke AWS Lambda function イベント
 * @returns {{ skip: false, input: object, phoneE164: string } | { skip: true, reason: string }}
 */
export function buildSessionDataRequest(event) {
  const details = event?.Details ?? {};
  const parameters = details.Parameters ?? {};
  const rawPhone =
    parameters.callerPhoneNumber ?? details.ContactData?.CustomerEndpoint?.Address ?? "";
  const phoneE164 = String(rawPhone).trim();
  const sessionArn = String(parameters.wisdomSessionArn ?? "").trim();

  const session = parseSessionArn(sessionArn);
  if (session === null) {
    return { skip: true, reason: `wisdomSessionArn が不正です: ${sessionArn}` };
  }
  if (!E164_PATTERN.test(phoneE164)) {
    return {
      skip: true,
      reason: `発信者番号が E.164 形式ではないため登録をスキップします: ${phoneE164}`,
    };
  }
  return {
    skip: false,
    phoneE164,
    input: {
      assistantId: session.assistantId,
      sessionId: session.sessionId,
      namespace: "Custom",
      data: [{ key: SESSION_DATA_KEY, value: { stringValue: phoneE164 } }],
    },
  };
}

/**
 * handler ファクトリ(テストで sendCommand を注入する)。
 *
 * @param {{ sendCommand?: (commandName: string, input: object) => Promise<object> }} deps
 * @returns {(event: object) => Promise<Record<string, string>>}
 */
export function createHandler({ sendCommand = defaultSendCommand } = {}) {
  return async function handler(event) {
    const request = buildSessionDataRequest(event);
    if (request.skip) {
      console.warn("qic-session-data: skip:", request.reason);
      return { success: "false", reason: request.reason };
    }
    try {
      await sendCommand("UpdateSessionData", request.input);
      console.log(
        `qic-session-data: UpdateSessionData OK (sessionId=${request.input.sessionId}, ${SESSION_DATA_KEY}=${request.phoneE164})`,
      );
      return { success: "true", [SESSION_DATA_KEY]: request.phoneE164 };
    } catch (error) {
      // フローを止めない(エラーでも Lex へ進み、AI は番号なしの応対にフォールバック)
      console.error("qic-session-data: UpdateSessionData failed:", error);
      return { success: "false", reason: String(error?.message ?? error) };
    }
  };
}

export const handler = createHandler();
