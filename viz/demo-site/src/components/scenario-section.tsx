import { useState } from "react"
import {
  ArrowUpRight,
  Building2,
  CalendarCheck2,
  FileText,
  Fingerprint,
  Lock,
  MessageCircle,
  MessageCircleQuestion,
  Phone,
  PhoneCall,
  PhoneForwarded,
  Recycle,
  Wallet,
  Wrench,
} from "lucide-react"
import {
  BROKER_PHONE_DISPLAY,
  BROKER_PHONE_TEL,
  INTERNATIONAL_CALL_NOTE,
  TENANT_PHONE_DISPLAY,
  TENANT_PHONE_TEL,
} from "@/components/phone-cta"
import { ScenarioDialog } from "@/components/scenario-dialog"
import { SectionHeading } from "@/components/section-heading"
import { openChatWidget, setChannelMode } from "@/lib/connect-widget"
import { useChatReadiness } from "@/lib/use-chat-ready"
import { scenarios, type Scenario, type ScenarioAudience } from "@/data/scenarios"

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

interface ScenarioGroupDef {
  audience: ScenarioAudience
  icon: typeof Phone
  label: string
  coverage: string
  phoneDisplay: string
  phoneTel: string
  /** チャット起動ボタンのラベル(窓口ごとに channelMode を切り替えて開く) */
  chatLabel: string
}

/** 受付窓口ごとのグループ定義(専用番号 + 対応範囲 + チャット導線) */
const SCENARIO_GROUPS: readonly ScenarioGroupDef[] = [
  {
    audience: "broker",
    icon: PhoneCall,
    label: "仲介業者様 受付",
    coverage: "物件確認・空室照会・内見枠の確認/予約",
    phoneDisplay: BROKER_PHONE_DISPLAY,
    phoneTel: BROKER_PHONE_TEL,
    chatLabel: "チャットで試す(物件確認)",
  },
  {
    audience: "tenant",
    icon: Phone,
    label: "入居者様 お問い合わせ",
    coverage: "FAQ・修繕受付・家賃照会・物件ルール",
    phoneDisplay: TENANT_PHONE_DISPLAY,
    phoneTel: TENANT_PHONE_TEL,
    chatLabel: "チャットで試す",
  },
]

/** 「このページで試せる AI コールセンターの機能」: 仲介受付 / 入居者問い合わせの 2 窓口別シナリオカードグリッド(クリックで 3 段プレビューのモーダル) */
export function ScenarioSection() {
  const [activeScenario, setActiveScenario] = useState<Scenario | null>(null)
  const chatReadiness = useChatReadiness()

  /**
   * 窓口別にチャットを開く。仲介受付は channelMode='broker'、入居者は null(既定=入居者扱い)。
   * チャット未 ready(準備中/不可)のときは hero.tsx と同じく CRM デモ再生へ誘導する。
   */
  const handleGroupChat = (audience: ScenarioAudience) => {
    if (chatReadiness === "ready") {
      setChannelMode(audience === "broker" ? "broker" : null)
      openChatWidget()
      return
    }
    document.getElementById("crm")?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  const chatButtonLabel = (chatLabel: string): string => {
    if (chatReadiness === "checking") return "チャットを準備中…"
    if (chatReadiness === "unavailable") return "デモ再生で体験"
    return chatLabel
  }

  return (
    <section id="scenarios" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16 sm:px-6 md:py-24">
      <div className="reveal" data-reveal>
        <SectionHeading
          index="01"
          title="このページで試せる AI コールセンターの機能"
          lead="窓口は「仲介受付」と「入居者問い合わせ」の 2 つ。9 つの対応機能をすべて試せます。"
          description="カードを選ぶと「こう話しかける → AI はこう答える → CRM にはこう残る」の 3 段プレビューが開きます。そのままセリフをコピーして、チャットや各窓口の電話でお試しください。"
        />
      </div>

      <div className="space-y-12">
        {SCENARIO_GROUPS.map((group) => {
          const GroupIcon = group.icon
          const groupScenarios = scenarios.filter(
            (scenario) => scenario.audience === group.audience,
          )
          return (
            <div key={group.audience}>
              <div
                className="reveal mb-5 flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between"
                data-reveal
              >
                <div>
                  <h3 className="flex items-center gap-2.5 text-base font-bold tracking-tight">
                    <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-navy to-brand-teal-strong text-white shadow-sm">
                      <GroupIcon className="size-4" aria-hidden="true" />
                    </span>
                    {group.label}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    {group.coverage}に対応する専用番号です。
                  </p>
                </div>
                <div className="flex flex-col gap-3 sm:items-end">
                  <button
                    type="button"
                    onClick={() => handleGroupChat(group.audience)}
                    disabled={chatReadiness === "checking"}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-navy to-brand-teal-strong px-5 text-sm font-bold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-70"
                  >
                    <MessageCircle className="size-4" aria-hidden="true" />
                    {chatButtonLabel(group.chatLabel)}
                  </button>
                  <div className="sm:text-right">
                    <a
                      href={group.phoneTel}
                      className="font-mono text-lg font-bold tracking-tight text-brand-navy transition-colors hover:text-brand-teal-strong"
                    >
                      {group.phoneDisplay}
                    </a>
                    <p className="mt-0.5 text-[10px] leading-relaxed text-amber-700">
                      {INTERNATIONAL_CALL_NOTE}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {groupScenarios.map((scenario) => {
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
                        <h4 className="mt-3.5 flex items-center gap-1.5 text-base font-bold tracking-tight">
                          {scenario.name}
                          {isRestricted && (
                            <Lock className="size-3.5 text-muted-foreground" aria-hidden="true" />
                          )}
                        </h4>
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
            </div>
          )
        })}
      </div>

      <ScenarioDialog scenario={activeScenario} onClose={() => setActiveScenario(null)} />
    </section>
  )
}
