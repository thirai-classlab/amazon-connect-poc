// @ts-nocheck
/**
 * line-webhook Lambda(inbound 受付・高速応答)。
 *
 * LINE の webhook を Lambda Function URL(公開)で受け、署名検証後にイベント種別で振り分ける:
 *   - text:        ローディング表示 → worker(line-relay)を非同期 invoke(Connect チャット中継)
 *   - follow:      ウェルカムを即 push(Connect 経由せず・第一印象を速く)
 *   - postback end:  worker を action=end で invoke(セッション終了)
 *   - postback menu: メニューを即 push
 *   - unsupported: 画像・スタンプ等へ案内を即 push
 *   - unfollow:    worker を action=cleanup で invoke(セッション掃除)
 * いずれも直ちに 200 を返す(LINE の webhook タイムアウト・再送を避ける)。署名不正のみ 401。
 * warmup(EventBridge の keep-warm)は SDK を温めて即 return。
 */
import { verifySignature, pushMessage, startLoadingAnimation } from "../line-shared/line-client.mjs";
import { parseWebhookEvents } from "./parse.mjs";
import { loadLineSecrets } from "../line-shared/secrets.mjs";
import {
  welcomeMessages,
  menuMessages,
  unsupportedMessages,
  parsePostbackAction,
  CONTROL_ACTIONS,
} from "../line-shared/messages.mjs";

/** text 送信直後に見せるローディング秒数(応答 push 到達で自動消去) */
const LOADING_SECONDS = 25;

/** 既定の非同期 invoker(ランタイム同梱 SDK v3 を lazy import) */
function defaultInvoker() {
  let client = null;
  const getClient = async () => {
    if (client) return client;
    const sdk = await import("@aws-sdk/client-lambda");
    client = { sdk, instance: new sdk.LambdaClient({}) };
    return client;
  };
  const invoke = async (functionName, payload) => {
    const { sdk, instance } = await getClient();
    await instance.send(
      new sdk.InvokeCommand({
        FunctionName: functionName,
        InvocationType: "Event", // 非同期(fire-and-forget)
        Payload: Buffer.from(JSON.stringify(payload)),
      }),
    );
  };
  invoke.preload = getClient; // warmup 用
  return invoke;
}

function getHeader(headers, name) {
  if (!headers) return undefined;
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) return value;
  }
  return undefined;
}

function extractRawBody(event) {
  const body = event?.body ?? "";
  return event?.isBase64Encoded ? Buffer.from(body, "base64").toString("utf8") : body;
}

function maskUserId(id) {
  if (typeof id !== "string" || id.length <= 4) return "***";
  return `***${id.slice(-4)}`;
}

/**
 * handler ファクトリ(テストで依存を注入する)。
 * @param {{ invoke?: Function, loadSecrets?: Function, push?: Function, startLoading?: Function, config?: object }} [deps]
 */
export function createHandler(deps = {}) {
  const config = {
    workerFunctionName: process.env.WORKER_FUNCTION_NAME,
    secretArn: process.env.LINE_SECRET_ARN,
    ...deps.config,
  };
  const invoke = deps.invoke ?? defaultInvoker();
  const loadSecrets = deps.loadSecrets ?? ((arn) => loadLineSecrets(arn));
  const push = deps.push ?? pushMessage;
  const startLoading = deps.startLoading ?? startLoadingAnimation;

  return async function handler(event) {
    // keep-warm: SDK を温めて即 return(Connect も LINE も呼ばない)
    if (event?.warmup === true) {
      try {
        await invoke.preload?.();
      } catch {
        /* noop */
      }
      return { statusCode: 200, body: "warm" };
    }

    const rawBody = extractRawBody(event);
    const signature = getHeader(event?.headers, "x-line-signature");

    let secrets;
    try {
      secrets = await loadSecrets(config.secretArn);
    } catch (error) {
      console.error("line-webhook: シークレット取得に失敗:", error);
      return { statusCode: 500, body: "secret-error" };
    }

    if (!verifySignature(rawBody, signature, secrets.channelSecret)) {
      console.warn("line-webhook: 署名検証に失敗(401)");
      return { statusCode: 401, body: "invalid-signature" };
    }

    const token = secrets.channelAccessToken;
    const events = parseWebhookEvents(rawBody);
    console.log(`line-webhook: received ${events.length} event(s)`);

    for (const ev of events) {
      const who = maskUserId(ev.lineUserId);
      try {
        switch (ev.type) {
          case "text": {
            // 送信直後にローディング表示(ベストエフォート)→ worker で AI 応答
            await startLoading({ userId: ev.lineUserId, loadingSeconds: LOADING_SECONDS }, token).catch((e) =>
              console.warn(`line-webhook: loading 開始失敗 (${who}):`, e?.message ?? e),
            );
            await invoke(config.workerFunctionName, { lineUserId: ev.lineUserId, text: ev.text });
            console.log(`line-webhook: dispatched turn (${who})`);
            break;
          }
          case "follow": {
            await push({ to: ev.lineUserId, messages: welcomeMessages() }, token);
            console.log(`line-webhook: welcome pushed (${who})`);
            break;
          }
          case "postback": {
            const action = parsePostbackAction(ev.data);
            if (action === CONTROL_ACTIONS.END) {
              await invoke(config.workerFunctionName, { lineUserId: ev.lineUserId, action: "end" });
              console.log(`line-webhook: dispatched end (${who})`);
            } else if (action === CONTROL_ACTIONS.MENU) {
              await push({ to: ev.lineUserId, messages: menuMessages() }, token);
              console.log(`line-webhook: menu pushed (${who})`);
            } else {
              console.warn(`line-webhook: 未知の postback (${who}): ${ev.data}`);
            }
            break;
          }
          case "unsupported": {
            await push({ to: ev.lineUserId, messages: unsupportedMessages() }, token);
            console.log(`line-webhook: unsupported guided (${who}, ${ev.messageType})`);
            break;
          }
          case "unfollow": {
            await invoke(config.workerFunctionName, { lineUserId: ev.lineUserId, action: "cleanup" });
            console.log(`line-webhook: dispatched cleanup (${who})`);
            break;
          }
          default:
            break;
        }
      } catch (error) {
        // 1 件の失敗で全体を落とさない(LINE へは 200 を返す)
        console.error(`line-webhook: イベント処理失敗 (${ev.type}, ${who}):`, error);
      }
    }

    return { statusCode: 200, body: "ok" };
  };
}

export const handler = createHandler();
