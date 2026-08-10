import { useEffect, useState } from "react"
import { Phone, PhoneCall, QrCode } from "lucide-react"
import QRCode from "qrcode"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

export const TENANT_PHONE_DISPLAY = "+1 402-810-7536"
export const TENANT_PHONE_TEL = "tel:+14028107536"

const QR_SIZE_PX = 216
const QR_DARK_COLOR = "#122a52"

interface QrEntry {
  label: string
  note: string
  dataUrl: string
}

/** tel: URI の QR コードをブラウザ側で生成する(入居者様 / 仲介様の 2 種) */
function useTelQrCodes(): QrEntry[] {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)

  useEffect(() => {
    let isCancelled = false
    QRCode.toDataURL(TENANT_PHONE_TEL, {
      margin: 1,
      width: QR_SIZE_PX,
      color: { dark: QR_DARK_COLOR, light: "#ffffff" },
    })
      .then((url) => {
        if (!isCancelled) setQrDataUrl(url)
      })
      .catch(() => {
        // QR 生成失敗時は番号表記のみで案内する
      })
    return () => {
      isCancelled = true
    }
  }, [])

  if (qrDataUrl === null) return []
  return [
    { label: "入居者様", note: "お問い合わせ全般", dataUrl: qrDataUrl },
    { label: "仲介業者様", note: "空室確認(物確)", dataUrl: qrDataUrl },
  ]
}

/** 副 CTA「電話で試す」: Popover に番号 2 系統 + QR 2 種 + 注意書きを集約 */
export function PhoneCta({ className }: { className?: string }) {
  const qrCodes = useTelQrCodes()

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          size="lg"
          variant="outline"
          className={
            "h-14 gap-2.5 rounded-2xl border-white/30 bg-white/10 px-7 text-base font-bold text-white shadow-lg backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:bg-white/20 hover:text-white " +
            (className ?? "")
          }
        >
          <Phone className="size-5" aria-hidden="true" />
          電話で試す
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        className="w-[min(92vw,26rem)] max-h-[min(var(--radix-popover-content-available-height),40rem)] overflow-y-auto p-5"
      >
        <p className="text-sm font-bold text-foreground">電話で AI と話す</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          下の番号に電話すると、このページの AI がそのまま応対します。
        </p>

        <div className="mt-4 space-y-3">
          <a
            href={TENANT_PHONE_TEL}
            className="block rounded-xl border bg-muted/40 p-3.5 transition-colors hover:border-brand-teal-strong/40 hover:bg-brand-teal/5"
          >
            <span className="flex items-center gap-1.5 text-xs font-bold text-brand-teal-strong">
              <Phone className="size-3.5" aria-hidden="true" />
              入居者様 お問い合わせ
            </span>
            <span className="mt-1 block font-mono text-lg font-bold tracking-tight text-brand-navy">
              {TENANT_PHONE_DISPLAY}
            </span>
            <span className="mt-0.5 block text-[11px] text-muted-foreground">
              空室確認・修繕受付・FAQ・内見予約など
            </span>
          </a>
          <a
            href={TENANT_PHONE_TEL}
            className="block rounded-xl border bg-muted/40 p-3.5 transition-colors hover:border-brand-teal-strong/40 hover:bg-brand-teal/5"
          >
            <span className="flex items-center gap-1.5 text-xs font-bold text-brand-teal-strong">
              <PhoneCall className="size-3.5" aria-hidden="true" />
              仲介業者様 空室確認(物確)
            </span>
            <span className="mt-1 block font-mono text-lg font-bold tracking-tight text-brand-navy">
              {TENANT_PHONE_DISPLAY}
            </span>
            <span className="mt-0.5 block text-[11px] text-muted-foreground">
              物件名を言うだけで空室・賃料・入居可能日を即答
            </span>
          </a>
        </div>

        {qrCodes.length > 0 && (
          <div className="mt-4">
            <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
              <QrCode className="size-3.5 text-brand-teal-strong" aria-hidden="true" />
              PC でご覧の方: スマホで読み取って発信
            </p>
            <div className="mt-2 grid grid-cols-2 gap-3">
              {qrCodes.map((qr) => (
                <figure key={qr.label} className="rounded-xl border bg-card p-2.5 text-center">
                  <img
                    src={qr.dataUrl}
                    alt={`${qr.label}窓口(${TENANT_PHONE_DISPLAY})に発信する QR コード`}
                    className="mx-auto aspect-square w-full max-w-[8.5rem] rounded-md"
                  />
                  <figcaption className="mt-1.5 text-[11px] font-semibold text-foreground">
                    {qr.label}
                    <span className="block font-normal text-muted-foreground">{qr.note}</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        )}

        <div className="mt-4 rounded-lg bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-900">
          <p>※ 米国番号のため国際通話料がかかります(PoC 検証用)。</p>
          <p>※ 仲介様専用番号は準備中のため、現在は共通番号です。</p>
        </div>
      </PopoverContent>
    </Popover>
  )
}
