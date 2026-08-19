import { ExternalLink, Inbox, Mail, ShieldCheck } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { useEmails } from "@/lib/use-domain-data"
import { cn } from "@/lib/utils"
import type { EmailLog, EmailSentAt } from "@/types"

/** ステータス→バッジ配色。未知値は neutral(下の getStatusClass)にフォールバック */
const STATUS_CLASS: Record<string, string> = {
  送信済み: "border-blue-200 bg-blue-50 text-blue-800",
  配信済み: "border-teal-200 bg-teal-50 text-teal-800",
  開封: "border-emerald-200 bg-emerald-50 text-emerald-800",
  送信失敗: "border-rose-200 bg-rose-50 text-rose-800",
}

const NEUTRAL_STATUS_CLASS = "border-slate-200 bg-slate-50 text-slate-700"

function getStatusClass(status: string): string {
  return STATUS_CLASS[status] ?? NEUTRAL_STATUS_CLASS
}

/**
 * 送信日時を表示用文字列に整形する。
 * API 実装により `{ date, time }`(分割)か単一文字列で返るため両対応する。
 * 欠落時は空文字を返し、UI 側で非表示にする。
 */
function formatSentAt(sentAt: EmailSentAt | undefined): string {
  if (sentAt === undefined) return ""
  if (typeof sentAt === "string") return sentAt
  const date = sentAt.date ?? ""
  const time = sentAt.time ?? ""
  return `${date} ${time}`.trim()
}

/** メールボックス風の資料メール送信ログ。`useEmails()`(10 秒ポーリング)でライブ更新する */
export function MailboxPanel() {
  const emails = useEmails()

  return (
    <div className="p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="gap-1.5 rounded-full bg-card py-1 font-normal text-muted-foreground">
          <ShieldCheck className="size-3.5 text-emerald-600" aria-hidden="true" />
          宛先はマスク表示
        </Badge>
        <p className="text-xs text-muted-foreground">
          AI が問い合わせに応じて自動送信した資料メールの履歴です。
        </p>
      </div>

      {emails.length === 0 ? (
        <EmptyState />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {emails.map((email) => (
            <MailRow key={email.id} email={email} />
          ))}
        </ul>
      )}
    </div>
  )
}

interface MailRowProps {
  email: EmailLog
}

function MailRow({ email }: MailRowProps) {
  const sentAt = formatSentAt(email.sentAt)

  return (
    <li className="flex gap-3 p-3.5 transition-colors first:rounded-t-xl last:rounded-b-xl hover:bg-muted/40 sm:p-4">
      <span
        className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-teal/[0.12] text-brand-teal-strong"
        aria-hidden="true"
      >
        <Mail className="size-4" />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <p className="min-w-0 flex-1 text-sm font-semibold leading-snug">{email.subject}</p>
          <Badge
            variant="outline"
            className={cn("shrink-0 rounded-full font-medium", getStatusClass(email.status))}
          >
            {email.status}
          </Badge>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="font-mono">To: {email.to}</span>
          {email.propertyName !== "" && (
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true">·</span>
              {email.propertyName}
            </span>
          )}
          {sentAt !== "" && (
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true">·</span>
              <span className="font-mono">{sentAt}</span>
            </span>
          )}
        </div>

        {email.materialUrl !== "" && (
          <a
            href={email.materialUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-brand-teal-strong/25 bg-brand-teal/[0.07] px-2.5 py-1 text-[11px] font-semibold text-brand-teal-strong transition-colors hover:border-brand-teal-strong/50 hover:bg-brand-teal/[0.14]"
          >
            <ExternalLink className="size-3" aria-hidden="true" />
            送付した資料を開く
          </a>
        )}
      </div>
    </li>
  )
}

/** 送信ログが空のときの表示 */
function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/20 px-4 py-12 text-center">
      <Inbox className="size-8 text-muted-foreground/60" aria-hidden="true" />
      <p className="text-sm font-medium text-muted-foreground">送信履歴はまだありません</p>
    </div>
  )
}
