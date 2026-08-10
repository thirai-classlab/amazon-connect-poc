import { useState } from "react"
import {
  ArrowUpRight,
  Building2,
  CalendarCheck2,
  FileText,
  Fingerprint,
  Lock,
  MessageCircleQuestion,
  PhoneForwarded,
  Recycle,
  Wallet,
  Wrench,
} from "lucide-react"
import { ScenarioDialog } from "@/components/scenario-dialog"
import { SectionHeading } from "@/components/section-heading"
import { scenarios, type Scenario } from "@/data/scenarios"

const SCENARIO_ICONS: Record<string, typeof Building2> = {
  vacancy: Building2,
  "property-rule": Recycle,
  faq: MessageCircleQuestion,
  repair: Wrench,
  viewing: CalendarCheck2,
  documents: FileText,
  escalation: PhoneForwarded,
  "rent-status": Wallet,
  "caller-id": Fingerprint,
}

/** 「この AI が試せること 9」シナリオカードグリッド(クリックで 3 段プレビューのモーダル) */
export function ScenarioSection() {
  const [activeScenario, setActiveScenario] = useState<Scenario | null>(null)

  return (
    <section id="scenarios" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16 sm:px-6 md:py-24">
      <div className="reveal" data-reveal>
        <SectionHeading
          index="01"
          title="この AI が試せること"
          lead="9 つの対応機能、すべてこのページから試せます。"
          description="カードを選ぶと「こう話しかける → AI はこう答える → CRM にはこう残る」の 3 段プレビューが開きます。そのままセリフをコピーして、チャットや電話でお試しください。"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {scenarios.map((scenario) => {
          const Icon = SCENARIO_ICONS[scenario.id] ?? Building2
          const isRestricted = scenario.restrictedNote !== undefined
          return (
            <div key={scenario.id} className="reveal" data-reveal>
              <button
                type="button"
                onClick={() => setActiveScenario(scenario)}
                className="group flex size-full flex-col rounded-2xl border bg-card p-5 text-left shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-brand-teal-strong/40 hover:shadow-xl hover:shadow-brand-navy/10 focus-visible:outline-2 focus-visible:outline-ring"
              >
                <div className="flex items-start justify-between">
                  <span className="flex size-11 items-center justify-center rounded-xl bg-gradient-to-br from-brand-navy to-brand-teal-strong text-white shadow-sm transition-transform duration-200 group-hover:scale-105">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="font-mono text-xs font-semibold tracking-widest text-brand-teal-strong/70">
                    #{scenario.num}
                  </span>
                </div>
                <h3 className="mt-3.5 flex items-center gap-1.5 text-base font-bold tracking-tight">
                  {scenario.name}
                  {isRestricted && (
                    <Lock className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  )}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{scenario.tagline}</p>
                {isRestricted && (
                  <p className="mt-2 w-fit rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-semibold text-amber-800">
                    登録済みのお客様のみ / デモは仕組み紹介
                  </p>
                )}
                <span className="mt-auto flex items-center gap-1 pt-4 text-xs font-semibold text-brand-teal-strong transition-colors group-hover:text-brand-navy">
                  セリフ例と CRM 記録を見る
                  <ArrowUpRight
                    className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                    aria-hidden="true"
                  />
                </span>
              </button>
            </div>
          )
        })}
      </div>

      <ScenarioDialog scenario={activeScenario} onClose={() => setActiveScenario(null)} />
    </section>
  )
}
