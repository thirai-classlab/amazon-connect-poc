import { computeSiteStats } from "@/lib/property"

/** ヒーロー直下の統計バー(すべてモックデータからの集計) */
export function StatsBar() {
  const stats = computeSiteStats()
  const items = [
    { value: stats.propertyCount, unit: "棟", label: "管理物件" },
    { value: stats.totalRooms, unit: "室", label: "総戸数" },
    { value: stats.vacantCount, unit: "室", label: "現在空室", highlight: true },
    { value: stats.faqCount, unit: "件", label: "AI 対応 FAQ" },
    { value: stats.todayInquiries, unit: "件", label: "本日の問い合わせ" },
  ]

  return (
    <div className="relative z-10 mx-auto -mt-10 max-w-6xl px-4 sm:px-6">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border shadow-xl shadow-brand-navy/10 sm:grid-cols-3 md:grid-cols-5">
        {items.map((item) => (
          <div key={item.label} className="bg-card px-5 py-5 text-center last:col-span-2 sm:last:col-span-1">
            <dd
              className={
                item.highlight === true
                  ? "font-mono text-3xl font-bold text-emerald-600"
                  : "font-mono text-3xl font-bold text-brand-navy"
              }
            >
              {item.value}
              <span className="ml-0.5 text-base font-semibold text-muted-foreground">{item.unit}</span>
            </dd>
            <dt className="mt-1 text-xs font-medium text-muted-foreground">{item.label}</dt>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-right text-[11px] text-muted-foreground">※ 数値はデモ用のサンプルデータです</p>
    </div>
  )
}
