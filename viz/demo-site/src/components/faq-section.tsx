import { Bot, Check } from "lucide-react"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Badge } from "@/components/ui/badge"
import { SectionHeading } from "@/components/section-heading"
import { faqs } from "@/data/faqs"

/** AI が答えられる FAQ セクション(アコーディオン) */
export function FaqSection() {
  return (
    <section id="faq" className="border-y bg-muted/30">
      <div className="mx-auto max-w-6xl scroll-mt-16 px-4 py-14 sm:px-6 md:py-20">
        <SectionHeading
          index="02"
          title="AI が答えられる質問(FAQ)"
          description="代表的な 3 カテゴリの例です。回答だけでなく、受付登録・予約・転送などの後続アクションまで AI が実行します。"
        />

        <Accordion type="single" collapsible className="rounded-xl border bg-card px-4 sm:px-6">
          {faqs.map((faq, i) => (
            <AccordionItem key={faq.question} value={`faq-${i}`} className={i === faqs.length - 1 ? "border-b-0" : undefined}>
              <AccordionTrigger className="gap-3 py-5 text-left hover:no-underline">
                <span className="flex flex-wrap items-center gap-2.5">
                  <Badge variant="outline" className="shrink-0 font-normal text-primary">
                    {faq.category}
                  </Badge>
                  <span className="text-sm font-medium leading-relaxed sm:text-base">{faq.question}</span>
                </span>
              </AccordionTrigger>
              <AccordionContent className="pb-6">
                <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">{faq.answer}</p>
                <div className="mt-4 max-w-3xl rounded-lg border bg-muted/40 p-4">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Bot className="size-4 text-primary" aria-hidden="true" />
                    AI の動き
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {faq.aiActions.map((action) => (
                      <li key={action} className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                        <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                        {action}
                      </li>
                    ))}
                  </ul>
                </div>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  )
}
