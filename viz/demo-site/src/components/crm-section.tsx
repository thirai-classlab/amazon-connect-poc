import { MonitorCheck } from "lucide-react"
import { CalendarPanel } from "@/components/calendar-panel"
import { InquiryPanel } from "@/components/inquiry-panel"
import { MailboxPanel } from "@/components/mailbox-panel"
import { SectionHeading } from "@/components/section-heading"
import { useInquiries, useReservations } from "@/lib/use-domain-data"

const EMPTY_HIGHLIGHTS: ReadonlySet<string> = new Set()

/** CRM 画面セクション: Salesforce のライブデータをウィンドウ風フレームで包んで表示 */
export function CrmSection() {
  const inquiries = useInquiries()
  const reservations = useReservations()

  return (
    <section id="crm" className="scroll-mt-16 border-y bg-muted/40">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-24">
        <div className="reveal" data-reveal>
          <SectionHeading
            index="05"
            title="お問い合わせは CRM に自動記録されます"
            lead="管理会社側には、こう見えます。"
            description="AI が受け付けた内見予約と問い合わせ履歴は、管理会社の CRM(顧客管理システム)に自動記録されます。この画面は Salesforce のライブデータを 10 秒ごとに自動更新して表示しています。"
            usedBy={[
              { num: 5, label: "内見予約" },
              { num: 7, label: "担当者転送" },
            ]}
          />
        </div>

        <div className="space-y-8">
          <div className="reveal" data-reveal>
            <CrmWindow title="内見予約カレンダー" url="crm.example.co.jp/viewings">
              <CalendarPanel reservations={reservations} highlightIds={EMPTY_HIGHLIGHTS} />
            </CrmWindow>
          </div>
          <div className="reveal" data-reveal>
            <CrmWindow title="問い合わせ履歴(最新)" url="crm.example.co.jp/inquiries">
              <InquiryPanel inquiries={inquiries} highlightIds={EMPTY_HIGHLIGHTS} />
            </CrmWindow>
          </div>
          <div className="reveal" data-reveal>
            <CrmWindow title="資料メール送信ボックス" url="crm.example.co.jp/mailbox">
              <MailboxPanel />
            </CrmWindow>
          </div>
        </div>

        <p className="mt-6 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <MonitorCheck className="mt-0.5 size-4 shrink-0 text-brand-teal-strong" aria-hidden="true" />
          ※ この画面は Salesforce のライブデータを 10 秒ごとに自動取得して表示しています。実際の問い合わせがそのまま記録されます。
        </p>
      </div>
    </section>
  )
}

/** ブラウザウィンドウ風フレーム(タイトルバー + ダミー URL) */
function CrmWindow({ title, url, children }: { title: string; url: string; children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-2xl border bg-card shadow-xl shadow-brand-navy/[0.07]">
      <div className="flex items-center gap-3 border-b bg-gradient-to-r from-brand-navy-deep to-brand-navy px-4 py-2.5">
        <span className="flex gap-1.5" aria-hidden="true">
          <span className="size-2.5 rounded-full bg-red-400/90" />
          <span className="size-2.5 rounded-full bg-amber-400/90" />
          <span className="size-2.5 rounded-full bg-emerald-400/90" />
        </span>
        <span className="text-xs font-semibold text-white/90">管理会社 CRM — {title}</span>
        <span className="ml-auto hidden rounded-full bg-white/10 px-3 py-0.5 font-mono text-[10px] text-white/60 sm:inline">
          {url}
        </span>
      </div>
      {children}
    </div>
  )
}
