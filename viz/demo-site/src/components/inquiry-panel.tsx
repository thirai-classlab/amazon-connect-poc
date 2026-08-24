import { Briefcase, MessageSquare, Phone, ShieldCheck } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { cn } from "@/lib/utils"
import type { Inquiry, InquiryChannel, InquiryStatus } from "@/types"

const CHANNEL_META: Record<InquiryChannel, { icon: typeof Phone; className: string }> = {
  電話: { icon: Phone, className: "border-blue-200 bg-blue-50 text-blue-800" },
  チャット: { icon: MessageSquare, className: "border-teal-200 bg-teal-50 text-teal-800" },
  "電話(仲介)": { icon: Briefcase, className: "border-indigo-200 bg-indigo-50 text-indigo-800" },
}

const STATUS_CLASS: Record<InquiryStatus, string> = {
  完了: "border-emerald-200 bg-emerald-50 text-emerald-800",
  対応中: "border-blue-200 bg-blue-50 text-blue-800",
  転送済み: "border-amber-200 bg-amber-50 text-amber-800",
}

interface InquiryPanelProps {
  inquiries: readonly Inquiry[]
  /** デモ再生で追加された問い合わせ id(アニメーション対象) */
  highlightIds: ReadonlySet<string>
}

/** 実作成日(YYYY-MM-DD)を M/D に整形し「M/D HH:mm」で返す。日付が無ければ時刻のみ */
function formatInquiryWhen(inquiry: Inquiry): string {
  if (!inquiry.date) return inquiry.time
  const parts = inquiry.date.split("-")
  const monthDay = parts.length === 3 ? `${Number(parts[1])}/${Number(parts[2])}` : inquiry.date
  return `${monthDay} ${inquiry.time}`.trim()
}

/** 問い合わせ履歴パネル(CRM ウィンドウ内・最新の問い合わせ) */
export function InquiryPanel({ inquiries, highlightIds }: InquiryPanelProps) {
  return (
    <div className="p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="gap-1.5 rounded-full bg-card py-1 font-normal text-muted-foreground">
          <ShieldCheck className="size-3.5 text-emerald-600" aria-hidden="true" />
          個人名・電話番号は表示しない設計
        </Badge>
        <p className="text-xs text-muted-foreground">
          入居者ダイヤル・仲介ダイヤル・チャットの 3 系統が 1 つの履歴に集約されます(最新の問い合わせ)。
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border">
        <Table className="min-w-[780px]">
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="w-28">日時</TableHead>
              <TableHead>チャネル</TableHead>
              <TableHead>種別</TableHead>
              <TableHead>物件</TableHead>
              <TableHead>受付番号</TableHead>
              <TableHead>ステータス</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {inquiries.map((inquiry) => {
              const channel = CHANNEL_META[inquiry.channel]
              const ChannelIcon = channel.icon
              const isLive = highlightIds.has(inquiry.id)
              return (
                <TableRow key={inquiry.id} className={cn(isLive && "demo-enter demo-flash")}>
                  <TableCell className="font-mono text-muted-foreground">
                    {isLive ? (
                      <span className="inline-flex items-center gap-1.5 font-sans text-xs font-bold text-brand-teal-strong">
                        <span className="relative flex size-2" aria-hidden="true">
                          <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-teal-strong opacity-60" />
                          <span className="relative inline-flex size-2 rounded-full bg-brand-teal-strong" />
                        </span>
                        {formatInquiryWhen(inquiry)}
                      </span>
                    ) : (
                      formatInquiryWhen(inquiry)
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={cn("gap-1.5 rounded-full py-1 font-medium", channel.className)}>
                      <ChannelIcon className="size-3" aria-hidden="true" />
                      {inquiry.channel}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <p className="text-sm font-semibold">{inquiry.category}</p>
                    {inquiry.note !== undefined && (
                      <p className="mt-0.5 text-xs text-muted-foreground">{inquiry.note}</p>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {inquiry.propertyName ?? <span className="text-muted-foreground">—(非表示)</span>}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {inquiry.refNo ?? <span className="text-muted-foreground">—</span>}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={cn("rounded-full font-medium", STATUS_CLASS[inquiry.status])}>
                      {inquiry.status}
                    </Badge>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
