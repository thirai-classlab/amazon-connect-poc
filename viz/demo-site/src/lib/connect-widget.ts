/**
 * Amazon Connect チャットウィジェットの読み込み。
 * スニペットは aws/connect のホスト型ウィジェット(viz/widget-test/index.html と同一)。
 * 公開ドメイン(*.vercel.app)はウィジェットの許可ドメインに追加されるまで 403 になる。
 */

const WIDGET_SCRIPT_ID = "e264a6f2-d956-4dd6-9184-7e2be2d2f907"
const WIDGET_SCRIPT_SRC =
  "https://amazon-connect-poc-350655711289.my.connect.aws/connectwidget/static/amazon-connect-chat-interface-client.js"
const WIDGET_SNIPPET_ID =
  "QVFJREFIaGFBVi9GbForcFl6SzlvakpJVVJmRG9OOGxuVkRRWEhGbHFPNG1XM2gvckFIU25NSytaQ3g4c2t2cXJHdUZwUzhJQUFBQWJqQnNCZ2txaGtpRzl3MEJCd2FnWHpCZEFnRUFNRmdHQ1NxR1NJYjNEUUVIQVRBZUJnbGdoa2dCWlFNRUFTNHdFUVFNSUhRdFBlYVA0ZnMxSGlISEFnRVFnQ3U2bURNQnMyVjdkZURyNWNJYnlmNkVBdnhFODZTZUZEdjMveHZ1azltQzFmdElSSlhESHM1VU9xYjE6OjZQUUxRb0lzSlhwOFBTMTJaQnY1NzBtWEg5a0RsdzZmTzlLdXloWXA5cXdpRkU2UjFhcG4welY4Zlc4ZkJkZHd0MFQrRUZQTmpZRERvS2w2cForR0pvQU9QQVIxWUttSXRHNGVyS04yMjd0T0NzZFU4aTRLR2didzRESWRoNm1QSDhCUzRGK1BpM29LbHZMb09CbGNGNC9TUVhDS0RwUT0="

const WIDGET_CONFIG_URL = `https://amazon-connect-poc-350655711289.my.connect.aws/connectwidget/api/${WIDGET_SCRIPT_ID}`

export type WidgetConfigStatus = "ok" | "broken" | "unknown"

let configStatusPromise: Promise<WidgetConfigStatus> | null = null

/**
 * ウィジェット設定 API を事前照会する。
 * スニペット失効(コンソール再生成)時は 4xx が返るため "broken" と判定し、
 * ネットワーク/CORS 例外は誤検知を避けるため "unknown" とする。結果はメモ化。
 */
export function checkWidgetConfig(): Promise<WidgetConfigStatus> {
  if (configStatusPromise !== null) return configStatusPromise
  configStatusPromise = fetch(WIDGET_CONFIG_URL, {
    headers: { "x-amz-snippet-id": WIDGET_SNIPPET_ID },
  })
    .then((res): WidgetConfigStatus => (res.ok ? "ok" : "broken"))
    .catch((): WidgetConfigStatus => "unknown")
  return configStatusPromise
}

interface AmazonConnectQueue {
  (...args: unknown[]): void
  ac?: unknown[][]
}

declare global {
  interface Window {
    amazon_connect?: AmazonConnectQueue
  }
}

function createQueue(): AmazonConnectQueue {
  const queue: AmazonConnectQueue = (...args: unknown[]) => {
    queue.ac = queue.ac ?? []
    queue.ac.push(args)
  }
  return queue
}

/**
 * 設定 API の事前照会が "broken" でない場合のみウィジェットを読み込む。
 * 壊れたウィジェット(起動後に "Something went wrong" になるバブル)を出さないための入口。
 */
export async function loadConnectWidgetIfConfigOk(): Promise<void> {
  const status = await checkWidgetConfig()
  if (status === "broken") return
  loadConnectWidget()
}

/** ウィジェットのスクリプトを 1 回だけ読み込み、スタイル・スニペット設定を適用する */
export function loadConnectWidget(): void {
  if (typeof document === "undefined") return
  if (document.getElementById(WIDGET_SCRIPT_ID) !== null) return

  const script = document.createElement("script")
  script.src = WIDGET_SCRIPT_SRC
  script.async = true
  script.id = WIDGET_SCRIPT_ID
  document.head.appendChild(script)

  const amazonConnect = window.amazon_connect ?? createQueue()
  window.amazon_connect = amazonConnect

  amazonConnect("styles", {
    iconType: "CHAT",
    openChat: { color: "#ffffff", backgroundColor: "#123456" },
    closeChat: { color: "#ffffff", backgroundColor: "#123456" },
  })
  amazonConnect("snippetId", WIDGET_SNIPPET_ID)
  amazonConnect("supportedMessagingContentTypes", [
    "text/plain",
    "text/markdown",
    "application/vnd.amazonaws.connect.message.interactive",
    "application/vnd.amazonaws.connect.message.interactive.response",
  ])
}

/** チャネルモード(broker: 仲介受付。入居者は既定=モードなしで表現する) */
export type ChannelMode = "broker"

/** チャット開始時に渡すコンタクト属性のキー(AI 側 {{$.Custom.channelMode}} と対) */
const CHANNEL_MODE_ATTRIBUTE_KEY = "channelMode"

/**
 * 次に開始するチャットの channelMode コンタクト属性をセット/クリアする。
 *
 * ホスト型ウィジェットの直接スニペット方式 `amazon_connect('contactAttributes', {...})`
 * で属性を渡す(トークン発行バックエンドを持たない静的サイトでの唯一の方式)。
 * 出典: https://docs.aws.amazon.com/connect/latest/adminguide/pass-contact-attributes-chat.html
 *
 * 重要(要実機検証・スニペット再登録後): この方式ではキーに `HostedWidget-` が前置される。
 * よって Connect フロー側は `$.Attributes.HostedWidget-channelMode` で参照する
 * (poc-selfservice-entry.json の InvokeLambdaFunction ブロックはこの前置キーを渡す)。
 *
 * 属性はチャット開始(StartChatContact)時点で適用されるため、必ず openChatWidget() の前に呼ぶ。
 * mode=null は空文字で明示クリアする(直前に立てた broker 値を打ち消し、入居者扱いに戻す)。
 * 空文字も文字列なので StartChatContact は失敗しない。channelMode が空/未設定なら
 * qic-session-data Lambda が当該キーの登録をスキップし、入居者(既定)応対になる。
 */
export function setChannelMode(mode: ChannelMode | null): void {
  if (typeof window === "undefined") return
  const amazonConnect = window.amazon_connect
  if (typeof amazonConnect !== "function") return
  amazonConnect("contactAttributes", { [CHANNEL_MODE_ATTRIBUTE_KEY]: mode ?? "" })
}

const WIDGET_BUTTON_SELECTORS = [
  "#amazon-connect-chat-widget button",
  "[id^='amazon-connect'] button",
  "[class*='acChatWidget'] button",
] as const

function findWidgetButton(): HTMLElement | null {
  if (typeof document === "undefined") return null
  for (const selector of WIDGET_BUTTON_SELECTORS) {
    const button = document.querySelector<HTMLElement>(selector)
    if (button !== null) return button
  }
  return null
}

/** ウィジェットの起動ボタンが描画済みか(ドメイン未許可の場合は描画されない) */
export function isChatWidgetAvailable(): boolean {
  return findWidgetButton() !== null
}

/**
 * 画面右下のウィジェット起動ボタンのクリックを試みる。
 * ウィジェットが未表示(ドメイン未許可など)の場合は false を返す。
 */
export function openChatWidget(): boolean {
  const button = findWidgetButton()
  if (button === null) return false
  button.click()
  return true
}
