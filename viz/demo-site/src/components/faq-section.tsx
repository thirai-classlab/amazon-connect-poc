import { Bot, Check, MessageCircleQuestion } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { SectionHeading } from "@/components/section-heading"
import { useFaqs } from "@/lib/use-domain-data"

/** AI が答えられる FAQ セクション(全文を最初から表示するカード 3 枚) */
export function FaqSection() {
  const faqs = useFaqs()
  return (
    <section id="faq" className="scroll-mt-16 border-y bg-muted/40">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-24">
        <div className="reveal" data-reveal>
          <SectionHeading
            index="03"
            title="AI が答えられる質問(FAQ)"
            lead="AI が回答の根拠にしている社内 FAQ です。"
            description="代表的な 3 カテゴリの例。AI は回答するだけでなく、受付登録・予約・担当者への転送などの後続アクションまで実行します。"
            usedBy={[
              { num: 3, label: "FAQ" },
              { num: 4, label: "修繕受付" },
            ]}
          />
        </div>

        <div className="grid gap-5 lg:grid-cols-3">
          {faqs.map((faq) => (
            <article
              key={faq.question}
              data-reveal
              className="reveal flex flex-col rounded-2xl border bg-card p-6 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:shadow-lg hover:shadow-brand-navy/10"
            >
              <Badge
                variant="outline"
                className="w-fit rounded-full border-brand-teal-strong/30 bg-brand-teal/10 font-medium text-brand-teal-strong"
              >
                {faq.category}
              </Badge>
              <h3 className="mt-3 flex items-start gap-2 text-base font-bold leading-relaxed">
                <MessageCircleQuestion
                  className="mt-0.5 size-5 shrink-0 text-brand-teal-strong"
                  aria-hidden="true"
                />
                {faq.question}
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{faq.answer}</p>
              <div className="mt-auto pt-5">
                <div className="rounded-xl bg-gradient-to-br from-brand-navy/[0.05] to-brand-teal/[0.08] p-4">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                    <Bot className="size-4 text-brand-teal-strong" aria-hidden="true" />
                    AI の動き
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {faq.aiActions.map((action) => (
                      <li
                        key={action}
                        className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground"
                      >
                        <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                        {action}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
