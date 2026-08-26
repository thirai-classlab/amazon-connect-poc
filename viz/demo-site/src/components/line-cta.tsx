import { useEffect, useState } from "react"
import { MessageCircle, QrCode } from "lucide-react"
import QRCode from "qrcode"

/** LINE 公式アカウントの basic ID(Messaging API チャネル)と友だち追加ディープリンク */
export const LINE_BASIC_ID = "@154jnuqg"
export const LINE_ADD_URL = `https://line.me/R/ti/p/${LINE_BASIC_ID}`

/** LINE 相談セクションのアンカー(ヒーロー副 CTA のスクロール先) */
export const LINE_SECTION_ID = "line"

/** LINE ブランドカラー */
const LINE_GREEN = "#06C755"
const QR_SIZE_PX = 216

/** 友だち追加 URL の QR コードをブラウザ側で生成する */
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

/** 副 CTA「LINE で相談」: LINE の友だち追加をそのまま開く(スマホは LINE アプリ、PC は QR 表示ページ) */
export function LineCta({ className }: { className?: string }) {
  return (
    <a
      href={LINE_ADD_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={
        "inline-flex h-14 items-center gap-2.5 rounded-2xl px-7 text-base font-bold text-white shadow-lg transition-all duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white " +
        (className ?? "")
      }
      style={{ backgroundColor: LINE_GREEN }}
    >
      <MessageCircle className="size-5" aria-hidden="true" />
      LINE で相談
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
  { step: "2", label: "トークで知りたいことを送信" },
  { step: "3", label: "AI がその場で回答(日本語・English・中文・한국어)" },
]

/** LINE 相談セクション: 友だち追加ボタン + QR + できること + 使い方を常時表示 */
export function LineInlineSection() {
  const qrDataUrl = useLineQr()

  return (
    <section
      id={LINE_SECTION_ID}
      className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16 sm:px-6 md:py-20"
    >
      <div className="reveal" data-reveal>
        <div className="flex items-center gap-3">
          <span
            className="flex size-9 items-center justify-center rounded-xl text-white shadow-sm"
            style={{ backgroundColor: LINE_GREEN }}
          >
            <MessageCircle className="size-4.5" aria-hidden="true" />
          </span>
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">LINE で AI に相談</h2>
        </div>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground md:text-base">
          LINE の公式アカウントを友だち追加すると、電話・チャットと同じ AI
          がトークでそのまま応対します。多言語(日本語・English・中文・한국어)にも対応します。
        </p>
      </div>

      <div className="mt-8 reveal" data-reveal>
        <div className="flex flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm sm:flex-row sm:items-center">
          <figure className="shrink-0 rounded-xl border bg-white p-3 text-center">
            {qrDataUrl !== "" ? (
              <img
                src={qrDataUrl}
                alt="LINE 公式アカウントを友だち追加する QR コード"
                className="mx-auto size-36 rounded-md"
              />
            ) : (
              <span className="flex size-36 items-center justify-center text-muted-foreground">
                <QrCode className="size-10" aria-hidden="true" />
              </span>
            )}
            <figcaption className="mt-2 text-[10px] font-medium text-muted-foreground">
              スマホで読み取って友だち追加
            </figcaption>
          </figure>

          <div className="min-w-0 flex-1">
            <span className="text-xs font-bold" style={{ color: LINE_GREEN }}>
              入居者様 LINE 窓口
            </span>
            <p className="mt-1 font-mono text-lg font-bold tracking-tight text-brand-navy">{LINE_BASIC_ID}</p>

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

            <ol className="mt-4 flex flex-col gap-1.5 text-xs text-muted-foreground sm:flex-row sm:gap-4">
              {LINE_STEPS.map(({ step, label }) => (
                <li key={step} className="flex items-center gap-1.5">
                  <span
                    className="flex size-4 items-center justify-center rounded-full text-[10px] font-bold text-white"
                    style={{ backgroundColor: LINE_GREEN }}
                  >
                    {step}
                  </span>
                  {label}
                </li>
              ))}
            </ol>

            <a
              href={LINE_ADD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 inline-flex h-12 items-center gap-2 rounded-xl px-6 text-sm font-bold text-white shadow-md transition-all duration-200 hover:-translate-y-0.5"
              style={{ backgroundColor: LINE_GREEN }}
            >
              <MessageCircle className="size-4.5" aria-hidden="true" />
              友だち追加して相談する
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}
