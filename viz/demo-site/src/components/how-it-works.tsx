import { ArrowRight, Bot, Database, Headset, Info } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { SectionHeading } from "@/components/section-heading"

const STEPS = [
  {
    icon: Headset,
    title: "電話・チャットで受付",
    body: "入居者ダイヤル / 仲介ダイヤル / Web チャットの 3 チャネルを Amazon Connect が 24 時間受付。",
  },
  {
    icon: Bot,
    title: "AI が応対",
    body: "問い合わせの意図を判定し、物件・FAQ・物件ルールを参照して回答。緊急時は担当者へ転送。",
  },
  {
    icon: Database,
    title: "Salesforce に記録",
    body: "Case(受付)や内見予約を自動起票し、受付番号を発行。履歴は管理画面に集約。",
  },
] as const

/** 仕組み説明パネル(3 ステップ) */
export function HowItWorks() {
  return (
    <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-14 sm:px-6 md:py-20">
      <SectionHeading index="05" title="仕組み" description="このデモの裏側は次の 3 ステップで動いています。" />

      <div className="grid items-stretch gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr]">
        {STEPS.map((step, i) => (
          <div key={step.title} className="contents">
            {i > 0 && (
              <div className="hidden items-center justify-center md:flex" aria-hidden="true">
                <ArrowRight className="size-5 text-muted-foreground/60" />
              </div>
            )}
            <Card className="bg-muted/30">
              <CardContent className="p-5">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <step.icon className="size-4.5" aria-hidden="true" />
                  </span>
                  <p className="text-sm font-semibold">
                    <span className="mr-1.5 font-mono text-xs text-primary" aria-hidden="true">
                      {i + 1}
                    </span>
                    {step.title}
                  </p>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{step.body}</p>
              </CardContent>
            </Card>
          </div>
        ))}
      </div>

      <p className="mt-5 flex max-w-3xl items-start gap-2 text-xs leading-relaxed text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        本人特定済みのお客様には家賃の支払状況の照会も可能です(個人情報のため本デモでは非表示にしています)。
      </p>
    </section>
  )
}
