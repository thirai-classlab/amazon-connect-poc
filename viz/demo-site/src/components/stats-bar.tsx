import { BadgeCheck } from "lucide-react"
import { useCountUp } from "@/lib/use-count-up"

interface FactItem {
  value: number
  unit: string
  prefix?: string
  label: string
}

/** 実測の数値(モック統計ではなく事実のみ) */
const FACTS: FactItem[] = [
  { value: 3, unit: "チャネル", label: "電話・チャット・LINE" },
  { value: 24, unit: "時間", label: "AI 応対(年中無休)" },
  { value: 9, unit: "機能", label: "試せる対応機能" },
  { value: 60, unit: "室", prefix: "8棟", label: "物件データ収載" },
]

function CountUpValue({ fact }: { fact: FactItem }) {
  const { ref, value } = useCountUp(fact.value)
  return (
    <span ref={ref} className="font-mono text-3xl font-bold tracking-tight text-brand-navy">
      {fact.prefix !== undefined && (
        <span className="mr-0.5 text-xl font-semibold">{fact.prefix}</span>
      )}
      {value}
      <span className="ml-0.5 text-base font-semibold text-muted-foreground">{fact.unit}</span>
    </span>
  )
}

/** ヒーロー直下: PoC 実測の数値バー(カウントアップ付き) */
export function StatsBar() {
  return (
    <div className="relative z-10 mx-auto -mt-12 max-w-6xl px-4 sm:px-6">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border shadow-xl shadow-brand-navy/10 md:grid-cols-5">
        {FACTS.map((fact) => (
          <div key={fact.label} className="bg-card px-5 py-5 text-center">
            <dd>
              <CountUpValue fact={fact} />
            </dd>
            <dt className="mt-1 text-xs font-medium text-muted-foreground">{fact.label}</dt>
          </div>
        ))}
        <div className="bg-card px-5 py-5 text-center">
          <dd className="flex items-center justify-center gap-1.5 py-1">
            <BadgeCheck className="size-6 text-emerald-600" aria-hidden="true" />
            <span className="whitespace-nowrap text-base font-bold tracking-tight text-brand-navy sm:text-lg">
              全シナリオ合格
            </span>
          </dd>
          <dt className="mt-1 text-xs font-medium text-muted-foreground">全シナリオ 動作確認済み</dt>
        </div>
      </dl>
    </div>
  )
}
