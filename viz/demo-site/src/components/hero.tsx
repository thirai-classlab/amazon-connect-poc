import { Building2, MessageCircle, Phone, PhoneCall, PlayCircle, Recycle, Wrench } from "lucide-react"
import heroBg from "@/assets/design/hero-bg.jpg"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { openChatWidget } from "@/lib/connect-widget"
import { useChatReadiness } from "@/lib/use-chat-ready"

const TENANT_PHONE_DISPLAY = "+1 402-810-7536"
const TENANT_PHONE_TEL = "tel:+14028107536"

const EXAMPLE_CHIPS = [
  { icon: Building2, label: "サンライズ渋谷の空室はありますか?" },
  { icon: Recycle, label: "ゴミ出しのルールを教えて" },
  { icon: Wrench, label: "蛇口から水漏れしています" },
] as const

/** ヒーロー: 生成背景 + 自己紹介 + 電話 2 系統 + チャット CTA + 例文チップ */
export function Hero() {
  const chatReadiness = useChatReadiness()
  const isChatReady = chatReadiness === "ready"

  const handleOpenChat = () => {
    if (!isChatReady) return
    openChatWidget()
  }

  return (
    <section id="top" className="relative isolate overflow-hidden bg-brand-navy-deep text-white">
      <img
        src={heroBg}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 -z-10 size-full object-cover"
      />
      {/* 文字可読性のための暗めオーバーレイ */}
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10"
        style={{
          background:
            "linear-gradient(180deg, oklch(0.22 0.06 258 / 0.82) 0%, oklch(0.24 0.07 255 / 0.55) 45%, oklch(0.22 0.06 258 / 0.88) 100%)",
        }}
      />

      <div className="mx-auto max-w-6xl px-4 pt-16 pb-20 sm:px-6 md:pt-24 md:pb-28">
        <Badge
          variant="outline"
          className="gap-1.5 rounded-full border-white/25 bg-white/10 px-3 py-1 font-mono text-xs font-normal tracking-wide text-white/90 backdrop-blur"
        >
          Proof of Concept(概念実証)— Amazon Connect
        </Badge>
        <h1 className="mt-6 max-w-3xl text-4xl font-extrabold leading-[1.15] tracking-tight text-balance sm:text-5xl md:text-6xl">
          問い合わせ対応は、
          <br />
          <span className="bg-gradient-to-r from-teal-300 to-emerald-300 bg-clip-text text-transparent">
            AI が 24 時間
          </span>
          代行する。
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-relaxed text-white/85 md:text-lg">
          これは、賃貸管理会社の入居者様・仲介業者様からのお問い合わせを AI
          が電話とチャットで受け付け、対応内容を CRM(顧客管理システム)へ自動記録する仕組みのデモページです。
          下の番号に実際に電話して試せます。
        </p>

        {/* チャネル 3 カード: 入居者電話 / 仲介電話 / チャット */}
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          <div className="flex flex-col gap-3 rounded-2xl border border-white/20 bg-white/10 p-6 shadow-lg backdrop-blur-md transition-transform duration-200 hover:-translate-y-0.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-teal-200">
              <Phone className="size-4" aria-hidden="true" />
              入居者様 お問い合わせ
            </div>
            <a
              href={TENANT_PHONE_TEL}
              className="font-mono text-2xl font-semibold tracking-tight whitespace-nowrap hover:underline focus-visible:outline-2 focus-visible:outline-white xl:text-3xl"
            >
              {TENANT_PHONE_DISPLAY}
            </a>
            <p className="mt-auto text-xs leading-relaxed text-white/70">
              空室確認・修繕受付・各種 FAQ に AI が応対します。
              <br />
              <strong className="font-semibold text-amber-200">※米国番号のため国際通話料がかかります</strong>
              (PoC 検証用)
            </p>
          </div>

          <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-white/30 bg-white/5 p-6 backdrop-blur-md transition-transform duration-200 hover:-translate-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-teal-200">
              <PhoneCall className="size-4" aria-hidden="true" />
              仲介業者様 空室確認(物確)専用
            </div>
            <a
              href={TENANT_PHONE_TEL}
              className="font-mono text-2xl font-semibold tracking-tight whitespace-nowrap hover:underline focus-visible:outline-2 focus-visible:outline-white xl:text-3xl"
            >
              {TENANT_PHONE_DISPLAY}
            </a>
            <p className="mt-auto text-xs leading-relaxed text-white/70">
              物件名を言うだけで、空室状況・賃料・入居可能日を AI が即答します。
              <br />
              ※専用番号は準備中(現在は共通番号)
            </p>
          </div>

          <div className="flex flex-col gap-3 rounded-2xl border border-white/20 bg-white/10 p-6 shadow-lg backdrop-blur-md transition-transform duration-200 hover:-translate-y-0.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-teal-200">
              <MessageCircle className="size-4" aria-hidden="true" />
              Web チャット
            </div>
            {isChatReady ? (
              <Button
                size="lg"
                className="w-full bg-white font-semibold text-brand-navy hover:bg-white/90"
                onClick={handleOpenChat}
              >
                <MessageCircle aria-hidden="true" />
                チャットで試す
              </Button>
            ) : (
              <div className="rounded-lg border border-white/20 bg-white/5 px-4 py-3 text-center text-sm font-medium text-white/75">
                {chatReadiness === "checking" ? "チャットを準備しています…" : "チャットは現在準備中です"}
              </div>
            )}
            <p className="mt-auto text-xs leading-relaxed text-white/70">
              {isChatReady
                ? "電話と同じ AI がチャットで応対します。"
                : "お電話でお試しいただくか、下の「デモを再生」で記録の流れをご覧ください。"}
            </p>
            {!isChatReady && chatReadiness === "unavailable" && (
              <a
                href="#crm"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-200 hover:underline"
              >
                <PlayCircle className="size-3.5" aria-hidden="true" />
                デモを再生して体験する
              </a>
            )}
          </div>
        </div>

        {/* 例文チップ */}
        <div className="mt-9">
          <p className="text-sm font-medium text-white/70">お電話でこんな質問を試せます</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {EXAMPLE_CHIPS.map((chip) => (
              <span
                key={chip.label}
                className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-2 text-sm text-white/90 backdrop-blur"
              >
                <chip.icon className="size-4 text-teal-300" aria-hidden="true" />
                {chip.label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
