import { useEffect } from "react"

const REVEAL_SELECTOR = "[data-reveal]"
const REVEAL_CLASS = "is-revealed"
const REVEAL_THRESHOLD = 0.12

/**
 * `data-reveal` 属性を持つ要素をスクロール連動でフェードインさせる。
 * App ルートで 1 回だけ呼ぶ(要素側は className="reveal" + data-reveal)。
 */
export function useRevealOnScroll(): void {
  useEffect(() => {
    const elements = Array.from(document.querySelectorAll<HTMLElement>(REVEAL_SELECTOR))
    if (elements.length === 0) return

    if (typeof IntersectionObserver === "undefined") {
      for (const el of elements) el.classList.add(REVEAL_CLASS)
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add(REVEAL_CLASS)
            observer.unobserve(entry.target)
          }
        }
      },
      { threshold: REVEAL_THRESHOLD, rootMargin: "0px 0px -40px 0px" },
    )
    for (const el of elements) observer.observe(el)
    return () => observer.disconnect()
  }, [])
}
