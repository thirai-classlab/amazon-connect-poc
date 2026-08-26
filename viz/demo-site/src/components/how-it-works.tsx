import { Info } from "lucide-react"
import stepAnswer from "@/assets/design/step-answer.jpg"
import stepIntake from "@/assets/design/step-intake.jpg"
import stepRecord from "@/assets/design/step-record.jpg"
import { SectionHeading } from "@/components/section-heading"

const STEPS = [
  {
    image: stepIntake,
    alt: "電話とチャットの問い合わせを AI が受け付けるイラスト",
    title: "電話・チャット・LINE で受付",
    body: "電話(入居者・仲介の 2 ダイヤル)・Web チャット・LINE の 3 チャネルを AI コンタクトセンター(Amazon Connect)が 24 時間受付。",
  },
  {
    image: stepAnswer,
    alt: "AI ロボットが物件データを参照するイラスト",
    title: "AI がデータを見て応対",
    body: "問い合わせの意図を判定し、物件・FAQ・物件ルールのデータを参照して回答。緊急時は担当者へ転送します。",
  },
  {
    image: stepRecord,
    alt: "AI ロボットが受付内容を記録するイラスト",
    title: "CRM に自動記録",
    body: "受付(Case)や内見予約を自動起票して受付番号を発行。履歴は管理会社の CRM 画面に集約されます。",
  },
] as const

/** 仕組み説明セクション(挿絵付き 3 ステップ) */
export function HowItWorks() {
  return (
    <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16 sm:px-6 md:py-24">
      <div className="reveal" data-reveal>
        <SectionHeading
          index="06"
          title="仕組み"
          lead="このデモの裏側は、3 ステップで動いています。"
        />
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        {STEPS.map((step, i) => (
          <article
            key={step.title}
            data-reveal
            className="reveal overflow-hidden rounded-2xl border bg-card shadow-sm transition-all duration-200 hover:-translate-y-1 hover:shadow-lg hover:shadow-brand-navy/10"
          >
            <div className="aspect-[16/10] overflow-hidden border-b bg-white">
              <img src={step.image} alt={step.alt} loading="lazy" className="size-full object-cover" />
            </div>
            <div className="p-5">
              <p className="text-base font-bold">
                <span className="mr-2 font-mono text-sm text-brand-teal-strong" aria-hidden="true">
                  {String(i + 1).padStart(2, "0")}
                </span>
                {step.title}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
            </div>
          </article>
        ))}
      </div>

      <p className="mt-6 flex max-w-3xl items-start gap-2 text-xs leading-relaxed text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        本人特定済みのお客様には家賃の支払状況の照会も可能です(個人情報のため本デモでは非表示にしています)。
      </p>
    </section>
  )
}
