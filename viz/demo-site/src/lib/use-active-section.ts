import { useEffect, useState } from "react"

/**
 * ナビ対象セクションの現在地(ビューポート内で最も手前のセクション id)を返す。
 * ヘッダーのナビ現在地ハイライトに使用する。
 */
export function useActiveSection(sectionIds: readonly string[]): string | null {
  const [activeId, setActiveId] = useState<string | null>(null)

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return

    const visibility = new Map<string, number>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          visibility.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0)
        }
        let bestId: string | null = null
        let bestRatio = 0
        for (const id of sectionIds) {
          const ratio = visibility.get(id) ?? 0
          if (ratio > bestRatio) {
            bestRatio = ratio
            bestId = id
          }
        }
        setActiveId(bestId)
      },
      { threshold: [0.1, 0.25, 0.5], rootMargin: "-56px 0px -30% 0px" },
    )

    for (const id of sectionIds) {
      const el = document.getElementById(id)
      if (el !== null) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [sectionIds])

  return activeId
}
