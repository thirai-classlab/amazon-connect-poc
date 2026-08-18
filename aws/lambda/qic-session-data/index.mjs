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

/** チャネルモードのキー(AI プロンプト側 {{$.Custom.channelMode}} と対。任意) */
export const CHANNEL_MODE_KEY = "channelMode";

/** channelMode の許可パターン('broker' 等の短い英字のみ。不正値は登録スキップ) */
export const CHANNEL_MODE_PATTERN = /^[A-Za-z]{1,16}$/;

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
 *
 * callerPhoneNumber と channelMode は独立に評価し、有効なものだけを data 配列へ追加する:
 * - callerPhoneNumber: Parameters.callerPhoneNumber を優先し、無ければ
 *   ContactData.CustomerEndpoint.Address にフォールバック。E.164 のときのみ登録。
 * - channelMode(任意キー): 'broker' 等の短い英字のときのみ登録。発信者番号の有無に
 *   依存しない(チャット仲介や匿名/非通知 broker 通話でも channelMode を残すための修正)。
 *
 * 両方とも無効(登録対象ゼロ)、または wisdomSessionArn が不正なときだけ全体をスキップする。
 *
 * @param {object} event Connect の Invoke AWS Lambda function イベント
 * @returns {{ skip: false, input: object, phoneE164: string | null, channelMode: string | null } | { skip: true, reason: string }}
 */
export function buildSessionDataRequest(event) {
  const details = event?.Details ?? {};
  const parameters = details.Parameters ?? {};
  const rawPhone =
    parameters.callerPhoneNumber ?? details.ContactData?.CustomerEndpoint?.Address ?? "";
  const rawPhoneE164 = String(rawPhone).trim();
  const sessionArn = String(parameters.wisdomSessionArn ?? "").trim();

  const session = parseSessionArn(sessionArn);
  if (session === null) {
    return { skip: true, reason: `wisdomSessionArn が不正です: ${sessionArn}` };
  }

  const data = [];

  // callerPhoneNumber: 有効な E.164 のときだけ登録(anonymous / 非通知 / チャット未設定は登録しない)
  const phoneE164 = E164_PATTERN.test(rawPhoneE164) ? rawPhoneE164 : null;
  if (phoneE164 !== null) {
    data.push({ key: SESSION_DATA_KEY, value: { stringValue: phoneE164 } });
  }

  // channelMode: 有効な短い英字のときだけ登録(発信者番号の有無に依存しない)
  const rawChannelMode = String(parameters.channelMode ?? "").trim();
  const channelMode = CHANNEL_MODE_PATTERN.test(rawChannelMode) ? rawChannelMode : null;
  if (rawChannelMode !== "" && channelMode === null) {
    console.warn(
      `qic-session-data: channelMode が短い英字ではないため登録をスキップします: ${rawChannelMode}`,
    );
  }
  if (channelMode !== null) {
    data.push({ key: CHANNEL_MODE_KEY, value: { stringValue: channelMode } });
  }

  // callerPhoneNumber も channelMode も無効なら登録対象が無いので全体スキップ
  if (data.length === 0) {
    return {
      skip: true,
      reason: `登録対象がありません(発信者番号が E.164 形式でなく channelMode も無効): callerPhoneNumber=${rawPhoneE164}, channelMode=${rawChannelMode}`,
    };
  }

  return {
    skip: false,
    phoneE164,
    channelMode,
    input: {
      assistantId: session.assistantId,
      sessionId: session.sessionId,
      namespace: "Custom",
      data,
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
      const registeredKeys = request.input.data.map((entry) => entry.key).join(", ");
      console.log(
        `qic-session-data: UpdateSessionData OK (sessionId=${request.input.sessionId}, keys=[${registeredKeys}])`,
      );
      // STRING_MAP 互換のフラットな応答。登録したキーだけを返す(未登録は含めない)
      const response = { success: "true" };
      if (request.phoneE164 !== null) {
        response[SESSION_DATA_KEY] = request.phoneE164;
      }
      if (request.channelMode !== null) {
        response[CHANNEL_MODE_KEY] = request.channelMode;
      }
      return response;
    } catch (error) {
      // フローを止めない(エラーでも Lex へ進み、AI は番号なしの応対にフォールバック)
      console.error("qic-session-data: UpdateSessionData failed:", error);
      return { success: "false", reason: String(error?.message ?? error) };
    }
  };
}

export const handler = createHandler();
