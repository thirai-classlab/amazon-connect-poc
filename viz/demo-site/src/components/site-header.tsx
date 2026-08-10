import { Badge } from "@/components/ui/badge"

const NAV_ITEMS = [
  { href: "#properties", label: "物件・空室" },
  { href: "#faq", label: "FAQ" },
  { href: "#calendar", label: "内見カレンダー" },
  { href: "#history", label: "問い合わせ履歴" },
  { href: "#how-it-works", label: "仕組み" },
] as const

/** 固定ヘッダー(ロゴ + アンカーナビ + 稼働ステータス) */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <a href="#top" className="flex items-center gap-2.5 rounded-md focus-visible:outline-2 focus-visible:outline-ring">
          <span
            aria-hidden="true"
            className="flex size-7 items-center justify-center rounded-md bg-primary font-mono text-sm font-semibold text-primary-foreground"
          >
            P
          </span>
          <span className="text-sm font-semibold tracking-tight sm:text-base">賃貸管理 AI 問い合わせ PoC</span>
        </a>
        <nav aria-label="ページ内ナビゲーション" className="hidden items-center gap-1 lg:flex">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              {item.label}
            </a>
          ))}
        </nav>
        <Badge variant="outline" className="gap-1.5 py-1 font-normal text-muted-foreground">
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
