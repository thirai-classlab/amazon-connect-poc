import { useEffect, useState } from "react"
import { MessageCircle, QrCode, Sparkles } from "lucide-react"
import QRCode from "qrcode"

/** LINE 公式アカウント(デモ体験用)の basic ID と友だち追加ディープリンク */
export const LINE_BASIC_ID = "@154jnuqg"
export const LINE_ADD_URL = `https://line.me/R/ti/p/${LINE_BASIC_ID}`

/** LINE 相談セクションのアンカー(ヒーロー副 CTA のスクロール先) */
export const LINE_SECTION_ID = "line"

/** LINE ブランドカラー */
const LINE_GREEN = "#06C755"
const QR_SIZE_PX = 216

/** デモである旨・安心材料(電話の国際通話注記と同格の注記) */
const LINE_DEMO_NOTE =
  "デモ体験用の公式アカウントです。個人情報の登録は不要、友だち追加しても営業のご連絡は届きません。ブロック・削除でいつでも解除できます。"

/** トークにそのまま送れる例文(コピーして送るだけ) */
const SEND_EXAMPLES: readonly string[] = [
  "サンライズ渋谷、空いている部屋はありますか?",
  "エアコンが効かないので修理してほしい",
  "家賃の引き落とし状況を教えて",
]

/** 友だち追加 URL の QR コードをブラウザ側で生成する(PC 来訪者向け) */
function useLineQr(): string {
  const [dataUrl, setDataUrl] = useState("")

  useEffect(() => {
    let isCancelled = false
    QRCode.toDataURL(LINE_ADD_URL, {
      margin: 1,
      width: QR_SIZE_PX,
      color: { dark: "#04331b", light: "#ffffff" },
    })
      .then((url) => {
        if (!isCancelled) setDataUrl(url)
      })
      .catch(() => {
        // QR 生成失敗時はボタンのみで案内する
      })
    return () => {
      isCancelled = true
    }
  }, [])

  return dataUrl
}

/**
 * LINE の CTA。
 * - variant="scroll"(既定・ヒーロー副 CTA): まず説明セクション #line へスクロールし文脈を見せる
 * - variant="external": 実際に友だち追加を開く(セクション内の実行ボタン)
 */
export function LineCta({
  className,
  variant = "scroll",
}: {
  className?: string
  variant?: "scroll" | "external"
}) {
  const isScroll = variant === "scroll"
  return (
    <a
      href={isScroll ? `#${LINE_SECTION_ID}` : LINE_ADD_URL}
      target={isScroll ? undefined : "_blank"}
      rel={isScroll ? undefined : "noopener noreferrer"}
      className={
        "inline-flex h-14 items-center gap-2.5 rounded-2xl px-7 text-base font-bold text-white shadow-lg transition-all duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white " +
        (className ?? "")
      }
      style={{ backgroundColor: LINE_GREEN }}
    >
      <MessageCircle className="size-5" aria-hidden="true" />
      {isScroll ? "LINE で試す" : "友だち追加して試す"}
    </a>
  )
}

const LINE_CAPABILITIES: readonly string[] = [
  "家賃・お支払い、更新・解約などの FAQ",
  "修繕・不具合の受付(受付番号を発行)",
  "家賃の引き落とし状況の確認",
  "物件ルール・資料(マイソク)のご案内",
]

const LINE_STEPS: readonly { readonly step: string; readonly label: string }[] = [
  { step: "1", label: "「友だち追加」または QR を読み取り" },
  { step: "2", label: "トークに例文を送信(下の例をコピー)" },
  { step: "3", label: "AI がその場で回答(日本語・English・中文・한국어)" },
]

/** LINE の会話プレビュー(追加前に「送るとこう返る」を見せる) */
function LinePreview() {
  return (
    <div className="rounded-xl border bg-[#7c98b6]/10 p-3">
      <p className="mb-2 text-[11px] font-semibold text-muted-foreground">トークのイメージ</p>
      <div className="flex flex-col gap-2">
        <div className="self-end max-w-[80%] rounded-2xl rounded-br-sm bg-[#8de055] px-3 py-2 text-sm text-[#1b2b1b] shadow-sm">
          サンライズ渋谷の空室は?
        </div>
        <div className="self-start max-w-[85%] rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm text-foreground shadow-sm">
          101 号室が入居可能です(賃料 95,000 円)。内見のご予約や資料の送付も承ります。
        </div>
      </div>
    </div>
  )
}

/** LINE 相談セクション: 「電話・チャットと同じ AI を LINE でも試せる」ことを明示して友だち追加へ誘導 */
export function LineInlineSection() {
  const qrDataUrl = useLineQr()

  return (
    <section
      id={LINE_SECTION_ID}
      className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16 sm:px-6 md:py-20"
    >
      <div className="reveal" data-reveal>
        <div className="flex flex-wrap items-center gap-3">
          <span
            className="flex size-9 items-center justify-center rounded-xl text-white shadow-sm"
            style={{ backgroundColor: LINE_GREEN }}
          >
            <MessageCircle className="size-4.5" aria-hidden="true" />
          </span>
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">LINE でも試す</h2>
          <span
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
            style={{ backgroundColor: LINE_GREEN }}
          >
            <Sparkles className="size-3" aria-hidden="true" />
            デモ体験用
          </span>
        </div>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground md:text-base">
          <span className="font-semibold text-foreground">電話・チャットと同じ AI</span> を、そのまま LINE で試せます。
          <span className="font-semibold text-foreground">通話料はかからず</span>
          、スマホから最短で体験できます。多言語(日本語・English・中文・한국어)にも対応します。
        </p>
      </div>

      <div className="mt-8 reveal" data-reveal>
        <div className="flex flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm sm:flex-row sm:items-stretch">
          {/* 左: 友だち追加(モバイルは先頭) */}
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-xs font-bold" style={{ color: LINE_GREEN }}>
              デモ用 LINE 窓口 — どなたでも試せます
            </span>
            <p className="mt-0.5 font-mono text-sm font-bold tracking-tight text-brand-navy">{LINE_BASIC_ID}</p>

            <ul className="mt-3 grid gap-1.5 text-sm text-muted-foreground sm:grid-cols-2">
              {LINE_CAPABILITIES.map((item) => (
                <li key={item} className="flex items-start gap-1.5">
                  <span className="mt-0.5 shrink-0" style={{ color: LINE_GREEN }}>
                    ✓
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <ol className="mt-4 flex flex-col gap-1.5 text-xs text-muted-foreground">
              {LINE_STEPS.map(({ step, label }) => (
                <li key={step} className="flex items-center gap-1.5">
                  <span
                    className="flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                    style={{ backgroundColor: LINE_GREEN }}
                  >
                    {step}
                  </span>
                  {label}
                </li>
              ))}
            </ol>

            <div className="mt-4 flex flex-wrap gap-1.5">
              {SEND_EXAMPLES.map((ex) => (
                <span
                  key={ex}
                  className="rounded-full border bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground"
                >
                  {ex}
                </span>
              ))}
            </div>

            <a
              href={LINE_ADD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl px-6 text-sm font-bold text-white shadow-md transition-all duration-200 hover:-translate-y-0.5 sm:w-auto"
              style={{ backgroundColor: LINE_GREEN }}
            >
              <MessageCircle className="size-4.5" aria-hidden="true" />
              友だち追加して試す
            </a>
            <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">※ {LINE_DEMO_NOTE}</p>
          </div>

          {/* 右: 会話プレビュー + QR(PC 補助) */}
          <div className="flex shrink-0 flex-col gap-3 sm:w-64">
            <LinePreview />
            <figure className="hidden rounded-xl border bg-white p-3 text-center sm:block">
              {qrDataUrl !== "" ? (
                <img
                  src={qrDataUrl}
                  alt="LINE 公式アカウント(デモ用)を友だち追加する QR コード"
                  className="mx-auto size-28 rounded-md"
                />
              ) : (
                <span className="flex size-28 items-center justify-center text-muted-foreground">
                  <QrCode className="size-8" aria-hidden="true" />
                </span>
              )}
              <figcaption className="mt-1.5 text-[10px] font-medium text-muted-foreground">
                PC の方はスマホで読み取り
              </figcaption>
            </figure>
          </div>
        </div>
      </div>
    </section>
  )
}
