import { useEffect, useState } from "react"
import { ExternalLink, Inbox, Mail, ShieldCheck } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { useEmails } from "@/lib/use-domain-data"
import { cn } from "@/lib/utils"
import type { EmailLog, EmailSentAt } from "@/types"

/** 実際の送信メールの From(mcp-server の SES 送信元と一致) */
const EMAIL_FROM = "no-reply@poc-classlab.jp"

/**
 * 資料送付メールの本文冒頭の固定文言。
 * mcp-server の `SEND_DOC_EMAIL_INTRO`(tools.mjs)と一致させる。
 */
const SEND_DOC_EMAIL_INTRO = "ご依頼の資料はこちらでご確認いただけます:"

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

/** 再構成したメール本文。将来 Body を保存する場合はここに body を足して差し替える */
interface EmailBody {
  /** 本文冒頭の固定文言 */
  intro: string
  /** 資料への URL(空文字なら資料リンク無し) */
  materialUrl: string
}

/**
 * `EmailLog` に本文フィールドが無いため、固定文 + materialUrl から本文を再構成する。
 * 将来 Body を保存する場合は、この関数の戻り値を実本文へ差し替えれば UI はそのまま使える。
 */
function buildEmailBody(email: EmailLog): EmailBody {
  return { intro: SEND_DOC_EMAIL_INTRO, materialUrl: email.materialUrl }
}

/** メールボックス風の資料メール送信ログ。`useEmails()`(10 秒ポーリング)でライブ更新する */
export function MailboxPanel() {
  const emails = useEmails()
  const [selectedId, setSelectedId] = useState<string | null>(null)

  // 初期選択 = 最新の 1 件。選択中メールがポーリングで消えたら先頭へ戻す。
  useEffect(() => {
    if (emails.length === 0) {
      if (selectedId !== null) setSelectedId(null)
      return
    }
    const exists = emails.some((email) => email.id === selectedId)
    if (!exists) setSelectedId(emails[0].id)
  }, [emails, selectedId])

  const selectedEmail = emails.find((email) => email.id === selectedId) ?? null

  return (
    <div className="p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="gap-1.5 rounded-full bg-card py-1 font-normal text-muted-foreground">
          <ShieldCheck className="size-3.5 text-emerald-600" aria-hidden="true" />
          宛先はマスク表示
        </Badge>
        <p className="text-xs text-muted-foreground">
          AI が問い合わせに応じて自動送信した資料メールの履歴です。件名を選ぶと本文を確認できます。
        </p>
      </div>

      {emails.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card md:flex">
          {/* 左: メール一覧(受信箱リスト)。狭幅では全幅表示 */}
          <ul className="divide-y md:w-2/5 md:shrink-0 md:overflow-y-auto md:border-r lg:w-1/3">
            {emails.map((email) => {
              const isActive = email.id === selectedId
              return (
                <li key={email.id}>
                  <MailListRow
                    email={email}
                    isActive={isActive}
                    onSelect={() => setSelectedId(email.id)}
                  />
                  {/* 狭幅フォールバック: 選択中メールの本文をアコーディオン展開 */}
                  {isActive && (
                    <div className="border-t bg-muted/20 md:hidden">
                      <MailReader email={email} />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>

          {/* 右: 選択中メールの本文(2 ペイン)。狭幅ではアコーディオン側に委ねて非表示 */}
          <div className="hidden min-w-0 flex-1 md:block">
            {selectedEmail === null ? (
              <ReaderPlaceholder />
            ) : (
              <MailReader email={selectedEmail} />
            )}
          </div>
        </div>
      )}
    </div>
  )
}

interface MailListRowProps {
  email: EmailLog
  isActive: boolean
  onSelect: () => void
}

/** 一覧の 1 行(選択可能)。件名・宛先・物件・日時・ステータスの要約 */
function MailListRow({ email, isActive, onSelect }: MailListRowProps) {
  const sentAt = formatSentAt(email.sentAt)

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={isActive ? "true" : undefined}
      className={cn(
        "flex w-full gap-3 p-3.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-teal-strong/40 sm:p-4",
        isActive && "bg-brand-teal/[0.08] md:bg-brand-teal/[0.1]",
      )}
    >
      <span
        className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-teal/[0.12] text-brand-teal-strong"
        aria-hidden="true"
      >
        <Mail className="size-4" />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <p className="min-w-0 flex-1 text-sm font-semibold leading-snug">{email.subject}</p>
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
      </div>
    </button>
  )
}

interface MailReaderProps {
  email: EmailLog
}

/** メールクライアント風の本文ビュー(From / To / 件名 / 日時 / 本文 + 資料リンク) */
function MailReader({ email }: MailReaderProps) {
  const sentAt = formatSentAt(email.sentAt)
  const body = buildEmailBody(email)

  return (
    <article className="flex flex-col gap-4 p-4 sm:p-6">
      <header className="flex flex-col gap-3 border-b pb-4">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <h3 className="min-w-0 flex-1 text-base font-semibold leading-snug">{email.subject}</h3>
        </div>

        <dl className="grid gap-1 text-xs text-muted-foreground">
          <MetaRow label="From" value={EMAIL_FROM} mono />
          <MetaRow label="To" value={email.to} mono />
          {email.propertyName !== "" && <MetaRow label="物件" value={email.propertyName} />}
          {sentAt !== "" && <MetaRow label="日時" value={sentAt} mono />}
        </dl>
      </header>

      <div className="text-sm leading-relaxed text-foreground">
        <p>{body.intro}</p>

        {body.materialUrl !== "" && (
          <div className="mt-3 flex flex-col gap-1.5">
            <a
              href={body.materialUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex w-fit items-center gap-1.5 rounded-full border border-brand-teal-strong/25 bg-brand-teal/[0.07] px-3 py-1.5 text-xs font-semibold text-brand-teal-strong transition-colors hover:border-brand-teal-strong/50 hover:bg-brand-teal/[0.14]"
            >
              <ExternalLink className="size-3.5" aria-hidden="true" />
              資料を開く
            </a>
            <span className="break-all font-mono text-[11px] text-muted-foreground">
              {body.materialUrl}
            </span>
          </div>
        )}
      </div>
    </article>
  )
}

interface MetaRowProps {
  label: string
  value: string
  mono?: boolean
}

/** 本文ヘッダのメタ行(ラベル + 値) */
function MetaRow({ label, value, mono = false }: MetaRowProps) {
  return (
    <div className="flex gap-2">
      <dt className="w-10 shrink-0 font-medium text-muted-foreground/80">{label}</dt>
      <dd className={cn("min-w-0 flex-1 break-words text-foreground/80", mono && "font-mono")}>
        {value}
      </dd>
    </div>
  )
}

/** 2 ペイン右側で未選択のとき(通常は初期選択済みのため表示されない) */
function ReaderPlaceholder() {
  return (
    <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 p-8 text-center">
      <Mail className="size-7 text-muted-foreground/50" aria-hidden="true" />
      <p className="text-sm text-muted-foreground">左の一覧からメールを選択してください</p>
    </div>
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
