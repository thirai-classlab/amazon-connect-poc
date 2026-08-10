import { useEffect, useRef, useState } from "react"

const DEFAULT_DURATION_MS = 1400

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

/**
 * viewport 進入時に 0 → target へカウントアップする値を返す。
 * prefers-reduced-motion 時は即座に target を返す。
 * 返した ref を数値表示要素(またはその親)に付与して使う。
 */
export function useCountUp(target: number, durationMs = DEFAULT_DURATION_MS) {
  const ref = useRef<HTMLSpanElement | null>(null)
  const [value, setValue] = useState(0)
  const hasStartedRef = useRef(false)

  useEffect(() => {
    const el = ref.current
    if (el === null) return

    const prefersReduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    if (prefersReduced || typeof IntersectionObserver === "undefined") {
      setValue(target)
      return
    }

    let rafId = 0
    const start = () => {
      if (hasStartedRef.current) return
      hasStartedRef.current = true
      const startedAt = performance.now()
      const tick = (now: number) => {
        const progress = Math.min((now - startedAt) / durationMs, 1)
        setValue(Math.round(target * easeOutCubic(progress)))
        if (progress < 1) rafId = requestAnimationFrame(tick)
      }
      rafId = requestAnimationFrame(tick)
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            start()
            observer.disconnect()
          }
        }
      },
      { threshold: 0.4 },
    )
    observer.observe(el)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(rafId)
    }
  }, [target, durationMs])

  return { ref, value }
}
