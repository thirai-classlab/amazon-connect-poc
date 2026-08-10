/** フッター(PoC 注記) */
export function SiteFooter() {
  return (
    <footer className="bg-brand-navy-deep text-white/70">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-10 text-xs leading-relaxed sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>
          PoC(概念実証)デモ — 掲載されている物件・予約・問い合わせデータはすべて検証用のサンプルです。
        </p>
        <p className="font-mono text-white/50">AI Contact Center PoC / 2026</p>
      </div>
    </footer>
  )
}
