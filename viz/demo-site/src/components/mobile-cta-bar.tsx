import { useEffect, useState } from "react"
import { MessageCircle, Phone, PlayCircle } from "lucide-react"
import { TENANT_PHONE_TEL } from "@/components/phone-cta"
import { openChatWidget } from "@/lib/connect-widget"
import { useChatReadiness } from "@/lib/use-chat-ready"

const SHOW_AFTER_SCROLL_PX = 560

/** モバイル用 下部固定 CTA バー(ヒーローを過ぎたら出現。チャット / 電話の 2 ボタン) */
export function MobileCtaBar() {
  const chatReadiness = useChatReadiness()
  const isChatReady = chatReadiness === "ready"
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    const handleScroll = () => setIsVisible(window.scrollY > SHOW_AFTER_SCROLL_PX)
    handleScroll()
    window.addEventListener("scroll", handleScroll, { passive: true })
    return () => window.removeEventListener("scroll", handleScroll)
  }, [])

  const handleChat = () => {
    if (isChatReady) {
      openChatWidget()
      return
    }
    document.getElementById("crm")?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  return (
    <div
      aria-hidden={!isVisible}
      className={`fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-brand-navy-deep/95 px-3 pt-2.5 shadow-[0_-8px_30px_oklch(0.2_0.06_258/0.35)] backdrop-blur-lg transition-transform duration-300 max-[600px]:pr-[4.75rem] lg:hidden ${
        isVisible ? "translate-y-0" : "translate-y-full"
      }`}
      style={{ paddingBottom: "calc(0.625rem + env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto flex max-w-md gap-2.5">
        <button
          type="button"
          onClick={handleChat}
          tabIndex={isVisible ? 0 : -1}
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-teal-400 to-emerald-400 text-sm font-bold text-brand-navy-deep shadow-md active:scale-[0.98]"
        >
          {isChatReady ? (
            <>
              <MessageCircle className="size-4.5" aria-hidden="true" />
              チャットで質問
            </>
          ) : (
            <>
              <PlayCircle className="size-4.5" aria-hidden="true" />
              デモ再生で体験
            </>
          )}
        </button>
        <a
          href={TENANT_PHONE_TEL}
          tabIndex={isVisible ? 0 : -1}
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-white/30 bg-white/10 text-sm font-bold text-white active:scale-[0.98]"
        >
          <Phone className="size-4.5" aria-hidden="true" />
          電話で試す
        </a>
      </div>
    </div>
  )
}
