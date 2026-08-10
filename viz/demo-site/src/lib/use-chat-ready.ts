import { useEffect, useState } from "react"
import { isChatWidgetAvailable } from "@/lib/connect-widget"

const POLL_INTERVAL_MS = 500
const POLL_TIMEOUT_MS = 10_000

export type ChatReadiness = "checking" | "ready" | "unavailable"

/**
 * Amazon Connect チャットウィジェットの起動可否を監視する。
 * ドメイン未許可などでウィジェットが出ない場合は "unavailable" に確定し、
 * UI 側で「準備中」表示へ切り替えるために使う。
 */
export function useChatReadiness(): ChatReadiness {
  const [readiness, setReadiness] = useState<ChatReadiness>("checking")

  useEffect(() => {
    if (isChatWidgetAvailable()) {
      setReadiness("ready")
      return
    }
    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      if (isChatWidgetAvailable()) {
        setReadiness("ready")
        window.clearInterval(timer)
        return
      }
      if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
        setReadiness("unavailable")
        window.clearInterval(timer)
      }
    }, POLL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [])

  return readiness
}
