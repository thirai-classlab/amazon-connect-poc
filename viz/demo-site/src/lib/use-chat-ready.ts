import { useEffect, useState } from "react"
import { checkWidgetConfig, isChatWidgetAvailable } from "@/lib/connect-widget"

const POLL_INTERVAL_MS = 500
const POLL_TIMEOUT_MS = 10_000

export type ChatReadiness = "checking" | "ready" | "unavailable"

/**
 * Amazon Connect チャットウィジェットの起動可否を監視する。
 * 1. 設定 API の事前照会が "broken"(スニペット失効など)なら即 "unavailable"
 * 2. それ以外は起動ボタンの描画をポーリングし、出現で "ready"、タイムアウトで "unavailable"
 * UI 側で「準備中」表示へ切り替えるために使う。
 */
export function useChatReadiness(): ChatReadiness {
  const [readiness, setReadiness] = useState<ChatReadiness>("checking")

  useEffect(() => {
    let isCancelled = false
    let timer: number | undefined

    checkWidgetConfig().then((status) => {
      if (isCancelled) return
      if (status === "broken") {
        setReadiness("unavailable")
        return
      }
      if (isChatWidgetAvailable()) {
        setReadiness("ready")
        return
      }
      const startedAt = Date.now()
      timer = window.setInterval(() => {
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
    })

    return () => {
      isCancelled = true
      if (timer !== undefined) window.clearInterval(timer)
    }
  }, [])

  return readiness
}
