import { Badge } from "@/components/ui/badge"
import { useActiveSection } from "@/lib/use-active-section"
import { cn } from "@/lib/utils"

const NAV_ITEMS = [
  { id: "scenarios", label: "試せる機能" },
  { id: "line", label: "LINE で試す" },
  { id: "matrix", label: "対応表" },
  { id: "properties", label: "物件・空室" },
  { id: "crm", label: "CRM 画面" },
  { id: "how-it-works", label: "仕組み" },
] as const

const SECTION_IDS = NAV_ITEMS.map((item) => item.id)

/** ガラス風固定ヘッダー(ロゴ + 現在地ハイライト付きナビ + 稼働ステータス) */
export function SiteHeader() {
  const activeId = useActiveSection(SECTION_IDS)

  return (
    <header className="sticky top-0 z-40 border-b border-white/40 bg-white/70 shadow-[0_1px_12px_oklch(0.3_0.09_255/0.06)] backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <a
          href="#top"
          className="flex items-center gap-2.5 rounded-md focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span
            aria-hidden="true"
            className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-brand-navy to-brand-teal-strong font-mono text-sm font-bold text-white shadow-sm"
          >
            AI
          </span>
          <span className="text-sm font-bold tracking-tight sm:text-base">賃貸管理 AI 受付デモ</span>
        </a>
        <nav aria-label="ページ内ナビゲーション" className="hidden items-center gap-1 lg:flex">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={activeId === item.id ? "true" : undefined}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-sm transition-colors duration-150",
                activeId === item.id
                  ? "bg-brand-navy/10 font-semibold text-brand-navy"
                  : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
              )}
            >
              {item.label}
            </a>
          ))}
        </nav>
        <Badge
          variant="outline"
          className="gap-1.5 rounded-full border-emerald-200 bg-emerald-50/80 py-1 font-medium text-emerald-800"
        >
          <span className="relative flex size-2" aria-hidden="true">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
          </span>
          AI 受付 24 時間稼働中
        </Badge>
      </div>
    </header>
  )
}
