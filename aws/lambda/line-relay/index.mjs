// @ts-nocheck
/**
 * line-relay Lambda(非同期チャット worker)。
 *
 * line-webhook から InvocationType=Event で以下を受ける:
 *   - { lineUserId, text }        … Connect チャット 1 ターンを WebSocket 同期実行(chat-turn.mjs)
 *   - { lineUserId, action:'end' } … ユーザーが「解決/終了」→ コンタクト停止 + セッション削除 + 締めメッセージ
 *   - { lineUserId, action:'cleanup' } … unfollow(ブロック/退出)→ セッション削除のみ
 *   - { warmup:true }             … keep-warm(SDK を温めて即 return)
 *
 * LINE の webhook タイムアウトから AI 応答レイテンシ(数秒)を切り離すため、webhook は即 200 を返し
 * 実処理はこの worker が非同期で担う。依存は chat-turn.mjs 側で注入可能。
 */
import { runChatTurn } from "../line-shared/chat-turn.mjs";
import { createSessionStore } from "../line-shared/session-store.mjs";
import { loadLineSecrets } from "../line-shared/secrets.mjs";
import { pushMessage as defaultPushMessage } from "../line-shared/line-client.mjs";
import { closingMessages } from "../line-shared/messages.mjs";

const DEFAULT_SESSION_TTL_SECONDS = 3600;

/** 既定の Connect クライアント(StartChatContact / StopContact) */
function defaultConnect() {
  let client = null;
  const getClient = async () => {
    if (client) return client;
    const sdk = await import("@aws-sdk/client-connect");
    client = { sdk, instance: new sdk.ConnectClient({}) };
    return client;
  };
  return {
    async startChatContact(input) {
      const { sdk, instance } = await getClient();
      return instance.send(new sdk.StartChatContactCommand(input));
    },
    async stopContact(input) {
      const { sdk, instance } = await getClient();
      return instance.send(new sdk.StopContactCommand(input));
    },
  };
}

/** 既定の ConnectParticipant クライアント(CreateParticipantConnection / SendMessage) */
function defaultParticipant() {
  let client = null;
  const getClient = async () => {
    if (client) return client;
    const sdk = await import("@aws-sdk/client-connectparticipant");
    client = { sdk, instance: new sdk.ConnectParticipantClient({}) };
    return client;
  };
  return {
    async createParticipantConnection(input) {
      const { sdk, instance } = await getClient();
      return instance.send(new sdk.CreateParticipantConnectionCommand(input));
    },
    async sendMessage(input) {
      const { sdk, instance } = await getClient();
      return instance.send(new sdk.SendMessageCommand(input));
    },
  };
}

function maskUserId(id) {
  if (typeof id !== "string" || id.length <= 4) return "***";
  return `***${id.slice(-4)}`;
}

/** keep-warm 時に AWS SDK を先読みして次の実呼び出しを速くする */
async function preloadSdks() {
  await Promise.allSettled([
    import("@aws-sdk/client-connect"),
    import("@aws-sdk/client-connectparticipant"),
    import("@aws-sdk/client-translate"),
    import("@aws-sdk/client-secrets-manager"),
    import("@aws-sdk/lib-dynamodb"),
    import("@aws-sdk/client-dynamodb"),
  ]);
}

/**
 * handler ファクトリ(テストで runChatTurn / 依存を注入できる)。
 * @param {{ runTurn?: Function, deps?: object, config?: object, sessionStore?: object, connect?: object, loadSecrets?: Function, pushMessage?: Function }} [overrides]
 */
export function createHandler(overrides = {}) {
  const config = {
    instanceId: process.env.CONNECT_INSTANCE_ID,
    contactFlowId: process.env.CONTACT_FLOW_ID,
    tableName: process.env.SESSION_TABLE_NAME,
    secretArn: process.env.LINE_SECRET_ARN,
    ttlSeconds: Number(process.env.SESSION_TTL_SECONDS) || DEFAULT_SESSION_TTL_SECONDS,
    ...overrides.config,
  };
  const connect = overrides.connect ?? defaultConnect();
  const runTurn = overrides.runTurn ?? runChatTurn;
  const turnDeps = { connect, participant: defaultParticipant(), config, ...overrides.deps };
  const loadSecrets = overrides.loadSecrets ?? ((arn) => loadLineSecrets(arn));
  const pushMessage = overrides.pushMessage ?? defaultPushMessage;
  let lazyStore = overrides.sessionStore ?? null;
  const getSessionStore = () => {
    lazyStore ??= createSessionStore({ tableName: config.tableName });
    return lazyStore;
  };

  /** ユーザー主導の終了: コンタクト停止 + セッション削除 + 締めメッセージ */
  async function endSession(lineUserId, { withClosing }) {
    const store = getSessionStore();
    const session = await store.getSessionByUserId(lineUserId).catch(() => null);
    if (session?.contactId) {
      try {
        await connect.stopContact({ InstanceId: config.instanceId, ContactId: session.contactId });
      } catch (e) {
        console.warn(`line-relay: stopContact 失敗(既に終了済みの可能性): ${e?.message ?? e}`);
      }
    }
    await store.deleteSession(lineUserId).catch((e) => console.warn(`line-relay: deleteSession 失敗: ${e?.message ?? e}`));
    if (withClosing) {
      try {
        const { channelAccessToken } = await loadSecrets(config.secretArn);
        await pushMessage({ to: lineUserId, messages: closingMessages() }, channelAccessToken);
      } catch (e) {
        console.error(`line-relay: 締めメッセージ push 失敗: ${e?.message ?? e}`);
      }
    }
  }

  return async function handler(event) {
    if (event?.warmup === true) {
      await preloadSdks();
      return { statusCode: 200, warmup: "ok" };
    }

    const lineUserId = event?.lineUserId;
    if (!lineUserId) {
      console.warn("line-relay: lineUserId が無いためスキップ");
      return { statusCode: 400 };
    }
    const who = maskUserId(lineUserId);

    // 制御アクション(終了 / 掃除)
    if (event.action === "end" || event.action === "cleanup") {
      try {
        await endSession(lineUserId, { withClosing: event.action === "end" });
        console.log(`line-relay: ${event.action} done (${who})`);
        return { statusCode: 200, action: event.action };
      } catch (error) {
        console.error(`line-relay: ${event.action} 失敗 (${who}):`, error);
        return { statusCode: 500 };
      }
    }

    // 通常のチャットターン
    const text = event?.text;
    if (typeof text !== "string" || text.length === 0) {
      console.warn(`line-relay: text が不正なためスキップ (${who})`);
      return { statusCode: 400 };
    }
    try {
      const replies = await runTurn(turnDeps, { lineUserId, text });
      console.log(`line-relay: turn done (${who}, replies=${replies.length})`);
      return { statusCode: 200, replies: replies.length };
    } catch (error) {
      // runChatTurn 内でフォールバック push 済みだが、非同期リトライ/DLQ のため再送出する余地を残す
      console.error(`line-relay: チャットターン失敗 (${who}):`, error);
      return { statusCode: 500 };
    }
  };
}

export const handler = createHandler();
