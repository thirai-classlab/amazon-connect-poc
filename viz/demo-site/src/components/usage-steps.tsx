import { ArrowRight, Bot, MonitorCheck, PhoneCall, PlayCircle } from "lucide-react"

const STEPS = [
  {
    icon: PhoneCall,
    title: "電話・チャット・LINE で質問",
    body: "上の「チャット」「LINE で試す」「電話で試す」のどれからでも、「サンライズ渋谷の空室は?」のように話しかけるだけ。どの窓口も同じ AI です。",
  },
  {
    icon: Bot,
    title: "AI がデータを見て回答",
    body: "このページに載っている物件データと FAQ を AI が参照して答えます。",
  },
  {
    icon: MonitorCheck,
    title: "CRM 画面に自動記録",
    body: "対応内容はページ下部の「CRM 画面(管理会社側)」に記録されます。",
  },
] as const

/** 初見者向け「使い方 3 ステップ」ストリップ(ヒーロー直下) */
export function UsageSteps() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-12 sm:px-6">
      <div className="rounded-2xl border bg-gradient-to-r from-brand-navy/[0.04] to-brand-teal/[0.06] p-6 md:p-8">
        <p className="text-sm font-bold tracking-wide text-brand-teal-strong">はじめての方へ — 使い方は 3 ステップ</p>
        <ol className="mt-4 grid gap-4 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-stretch">
          {STEPS.map((step, i) => (
            <li key={step.title} className="contents">
              {i > 0 && (
                <span className="hidden items-center justify-center md:flex" aria-hidden="true">
                  <ArrowRight className="size-5 text-brand-teal-strong/50" />
                </span>
              )}
              <div className="flex gap-3.5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-navy to-brand-teal-strong text-white shadow-sm">
                  <step.icon className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-bold">
                    <span className="mr-1.5 font-mono text-xs text-brand-teal-strong" aria-hidden="true">
                      {i + 1}
                    </span>
                    {step.title}
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{step.body}</p>
                </div>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-5 flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
          <PlayCircle className="mt-0.5 size-4 shrink-0 text-brand-teal-strong" aria-hidden="true" />
          電話をかけられない場合も、
          <a href="#crm" className="font-semibold text-brand-teal-strong hover:underline">
            「▶ デモを再生」
          </a>
          で問い合わせが CRM に記録される流れを体験できます。
        </p>
      </div>
    </div>
  )
}
