/** フッター(PoC 注記) */
export function SiteFooter() {
  return (
    <footer className="border-t bg-muted/30">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 text-xs leading-relaxed text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>PoC(概念実証)デモ — 掲載されている物件・予約・問い合わせデータはすべて検証用のサンプルです。</p>
        <p className="font-mono">Amazon Connect × Salesforce PoC / 2026</p>
      </div>
    </footer>
  )
}
