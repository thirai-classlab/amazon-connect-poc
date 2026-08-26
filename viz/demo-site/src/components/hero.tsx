import { ArrowDown, MessageCircle, Sparkles } from "lucide-react"
import heroBg from "@/assets/design/hero-bg.jpg"
import { AudioDemo } from "@/components/audio-demo"
import { LineCta } from "@/components/line-cta"
import { PhoneCta } from "@/components/phone-cta"
import { openChatWidget } from "@/lib/connect-widget"
import { useChatReadiness } from "@/lib/use-chat-ready"

/** ヒーロー: 1 主 CTA(チャット)+ 1 副 CTA(電話 Popover)+ 再現音声プレーヤー */
export function Hero() {
  const chatReadiness = useChatReadiness()
  const isChatReady = chatReadiness === "ready"
  const isChatUnavailable = chatReadiness === "unavailable"

  const handlePrimaryClick = () => {
    if (isChatReady) {
      openChatWidget()
      return
    }
    // チャット不可時はデモ再生セクションへ誘導する
    document.getElementById("crm")?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  return (
    <section id="top" className="relative isolate overflow-hidden bg-brand-navy-deep text-white">
      <img
        src={heroBg}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 -z-20 size-full object-cover"
      />
      {/* 可読性オーバーレイ + 奥行きのためのティールグロー */}
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10"
        style={{
          background:
            "linear-gradient(180deg, oklch(0.2 0.06 258 / 0.88) 0%, oklch(0.23 0.07 255 / 0.62) 45%, oklch(0.2 0.06 258 / 0.92) 100%)",
        }}
      />
      <div
        aria-hidden="true"
        className="absolute -top-32 right-[-10%] -z-10 size-[34rem] rounded-full opacity-50 blur-3xl"
        style={{ background: "radial-gradient(circle, oklch(0.6 0.12 190 / 0.55), transparent 70%)" }}
      />
      <div
        aria-hidden="true"
        className="absolute bottom-[-14rem] left-[-8%] -z-10 size-[30rem] rounded-full opacity-35 blur-3xl"
        style={{ background: "radial-gradient(circle, oklch(0.5 0.12 255 / 0.6), transparent 70%)" }}
      />

      <div className="mx-auto max-w-6xl px-4 pt-16 pb-24 sm:px-6 md:pt-24 md:pb-32">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3.5 py-1 font-mono text-xs tracking-wide text-white/90 backdrop-blur">
          <Sparkles className="size-3.5 text-teal-300" aria-hidden="true" />
          触って試せるデモ ｜ Amazon Connect + Salesforce
        </span>

        <h1 className="mt-7 max-w-3xl text-[2.6rem] font-extrabold leading-[1.12] tracking-[-0.02em] text-balance sm:text-6xl md:text-7xl">
          問い合わせ対応は、
          <br />
          <span className="bg-gradient-to-r from-teal-300 via-emerald-300 to-teal-200 bg-clip-text text-transparent">
            AI が 24 時間
          </span>
          代行する。
        </h1>
        <p className="mt-6 max-w-2xl text-base leading-relaxed text-white/85 md:text-lg">
          賃貸管理会社への問い合わせを、
          <span className="font-semibold text-white">電話・Web チャット・LINE の 3 つの窓口</span>
          で AI が受け付け、CRM へ自動記録するデモです。どの窓口も
          <span className="font-semibold text-white">同じ AI</span>。
          <span className="font-semibold text-white">いま、この場で試せます。</span>
        </p>

        {/* CTA: 1 主(チャット) + 1 副(電話 Popover) */}
        <div className="mt-10 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={handlePrimaryClick}
            disabled={chatReadiness === "checking"}
            className="cta-sheen group inline-flex h-14 items-center gap-2.5 rounded-2xl bg-gradient-to-r from-teal-400 to-emerald-400 px-8 text-base font-bold text-brand-navy-deep shadow-[0_10px_36px_-8px_oklch(0.7_0.14_180/0.65)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_16px_44px_-8px_oklch(0.7_0.14_180/0.8)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-80 sm:px-9"
          >
            {isChatUnavailable ? (
              <>
                <ArrowDown
                  className="size-5 transition-transform duration-200 group-hover:translate-y-0.5"
                  aria-hidden="true"
                />
                チャット準備中 → デモ再生で体験
              </>
            ) : (
              <>
                <MessageCircle className="size-5" aria-hidden="true" />
                {chatReadiness === "checking" ? "チャットを準備しています…" : "チャットで AI に質問する"}
              </>
            )}
          </button>
          <LineCta />
          <PhoneCta />
        </div>
        <p className="mt-4 text-xs leading-relaxed text-white/60">
          {isChatReady
            ? "無料・登録不要。電話・LINE でも同じ AI が応対します(LINE は通話料もかかりません)。"
            : isChatUnavailable
              ? "チャットは現在準備中です。「LINE で試す」「電話で試す」か、CRM 録画で流れをご覧いただけます。"
              : "チャットの起動確認をしています。LINE や電話でもお試しいただけます。"}
        </p>

        {/* 再現音声プレーヤー(かける前に聞ける) */}
        <div className="mt-9">
          <AudioDemo />
        </div>
      </div>
    </section>
  )
}
