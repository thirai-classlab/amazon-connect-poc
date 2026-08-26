import { useEffect, useState } from "react"
import { Phone, PhoneCall, QrCode } from "lucide-react"
import QRCode from "qrcode"

export const TENANT_PHONE_DISPLAY = "+1 402-810-7536"
export const TENANT_PHONE_TEL = "tel:+14028107536"
export const BROKER_PHONE_DISPLAY = "+1 347-758-5073"
export const BROKER_PHONE_TEL = "tel:+13477585073"

/** 国際通話に関する注記(番号カード共通の表記) */
export const INTERNATIONAL_CALL_NOTE =
  "※ デモ回線が米国番号のため、日本から発信すると国際通話料がかかります。無料で試すにはチャットまたは LINE をご利用ください。"

/** 電話インライン表示セクションのアンカー(ヒーロー副 CTA のスクロール先) */
export const PHONE_SECTION_ID = "phone"

const QR_SIZE_PX = 216
const QR_DARK_COLOR = "#122a52"

interface PhoneSource {
  readonly icon: typeof Phone
  readonly label: string
  readonly note: string
  readonly coverage: string
  readonly tel: string
  readonly display: string
}

const QR_SOURCES: readonly PhoneSource[] = [
  {
    icon: PhoneCall,
    label: "仲介業者様 受付",
    note: "物確・空室照会・内見予約",
    coverage: "物件確認・空室照会・内見枠の確認/予約",
    tel: BROKER_PHONE_TEL,
    display: BROKER_PHONE_DISPLAY,
  },
  {
    icon: Phone,
    label: "入居者様 お問い合わせ",
    note: "お問い合わせ全般",
    coverage: "FAQ・修繕受付・家賃照会・物件ルール",
    tel: TENANT_PHONE_TEL,
    display: TENANT_PHONE_DISPLAY,
  },
]

interface QrEntry {
  source: PhoneSource
  dataUrl: string
}

/** tel: URI の QR コードをブラウザ側で生成する(仲介業者様 / 入居者様の番号別 2 種) */
function useTelQrCodes(): QrEntry[] {
  const [qrEntries, setQrEntries] = useState<QrEntry[]>([])

  useEffect(() => {
    let isCancelled = false
    Promise.all(
      QR_SOURCES.map((source) =>
        QRCode.toDataURL(source.tel, {
          margin: 1,
          width: QR_SIZE_PX,
          color: { dark: QR_DARK_COLOR, light: "#ffffff" },
        }).then((dataUrl) => ({ source, dataUrl })),
      ),
    )
      .then((entries) => {
        if (!isCancelled) setQrEntries(entries)
      })
      .catch(() => {
        // QR 生成失敗時は番号表記のみで案内する
      })
    return () => {
      isCancelled = true
    }
  }, [])

  return qrEntries
}

/** 副 CTA「電話で試す」: モーダルを廃し、ページ内の電話インライン表示へスクロールさせる */
export function PhoneCta({ className }: { className?: string }) {
  return (
    <a
      href={`#${PHONE_SECTION_ID}`}
      className={
        "inline-flex h-14 items-center gap-2.5 rounded-2xl border border-white/30 bg-white/10 px-7 text-base font-bold text-white shadow-lg backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white " +
        (className ?? "")
      }
    >
      <Phone className="size-5" aria-hidden="true" />
      電話で試す
    </a>
  )
}

interface PhoneCardProps {
  entry: QrEntry
}

/** 番号カード(窓口名 + 番号 + 対応範囲 + tel: QR を常時インライン表示) */
function PhoneCard({ entry }: PhoneCardProps) {
  const { source, dataUrl } = entry
  const Icon = source.icon
  return (
    <div className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-xs font-bold text-brand-teal-strong">
          <Icon className="size-4" aria-hidden="true" />
          {source.label}
        </span>
        <a
          href={source.tel}
          className="mt-1.5 block font-mono text-2xl font-bold tracking-tight text-brand-navy transition-colors hover:text-brand-teal-strong"
        >
          {source.display}
        </a>
        <span className="mt-1 block text-xs text-muted-foreground">{source.coverage}</span>
        <span className="mt-2 block text-[10px] leading-relaxed text-amber-700">{INTERNATIONAL_CALL_NOTE}</span>
      </div>
      <figure className="shrink-0 rounded-xl border bg-white p-2.5 text-center">
        {dataUrl !== "" ? (
          <img
            src={dataUrl}
            alt={`${source.label}(${source.display})に発信する QR コード`}
            className="mx-auto size-28 rounded-md"
          />
        ) : (
          <span className="flex size-28 items-center justify-center text-muted-foreground">
            <QrCode className="size-8" aria-hidden="true" />
          </span>
        )}
        <figcaption className="mt-1.5 text-[10px] font-medium text-muted-foreground">
          スマホで読み取って発信
        </figcaption>
      </figure>
    </div>
  )
}

/** 電話インライン表示セクション: 窓口別の番号カード 2 系統 + QR を常時表示(モーダルなし) */
export function PhoneInlineSection() {
  const qrCodes = useTelQrCodes()
  // QR 生成前でもカードの体裁を保つため、空 dataUrl のプレースホルダで先行描画する
  const entries: QrEntry[] =
    qrCodes.length > 0 ? qrCodes : QR_SOURCES.map((source) => ({ source, dataUrl: "" }))

  return (
    <section
      id={PHONE_SECTION_ID}
      className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16 sm:px-6 md:py-20"
    >
      <div className="reveal" data-reveal>
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-navy to-brand-teal-strong text-white shadow-sm">
            <Phone className="size-4.5" aria-hidden="true" />
          </span>
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">電話で AI と話す</h2>
        </div>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground md:text-base">
          ご用件に合った番号に電話すると、このページの AI がそのまま応対します。PC
          でご覧の方は、スマホで QR コードを読み取ってそのまま発信できます。
        </p>
      </div>

      <div className="mt-8 grid gap-5 md:grid-cols-2">
        {entries.map((entry) => (
          <div key={entry.source.tel} className="reveal" data-reveal>
            <PhoneCard entry={entry} />
          </div>
        ))}
      </div>
    </section>
  )
}
