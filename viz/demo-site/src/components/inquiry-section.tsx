import { Briefcase, MessageSquare, Phone, RefreshCw, ShieldCheck } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { SectionHeading } from "@/components/section-heading"
import { inquiries } from "@/data/inquiries"
import { cn } from "@/lib/utils"
import type { InquiryChannel, InquiryStatus } from "@/types"

const CHANNEL_META: Record<InquiryChannel, { icon: typeof Phone; className: string }> = {
  電話: { icon: Phone, className: "bg-secondary text-secondary-foreground" },
  チャット: { icon: MessageSquare, className: "bg-accent text-accent-foreground" },
  "電話(仲介)": { icon: Briefcase, className: "border-primary/40 bg-background text-primary" },
}

const STATUS_CLASS: Record<InquiryStatus, string> = {
  完了: "border-emerald-200 bg-emerald-50 text-emerald-800",
  対応中: "border-blue-200 bg-blue-50 text-blue-800",
  転送済み: "border-amber-200 bg-amber-50 text-amber-800",
}

/** 問い合わせ履歴セクション(本日分テーブル) */
export function InquirySection() {
  return (
    <section id="history" className="border-y bg-muted/30">
      <div className="mx-auto max-w-6xl scroll-mt-16 px-4 py-14 sm:px-6 md:py-20">
        <SectionHeading
          index="04"
          title="問い合わせ履歴"
          description="AI が受け付けた本日(2026/08/10)の対応履歴です。入居者ダイヤル・仲介ダイヤル・チャットの 3 系統が 1 つの履歴に集約されます。"
        />

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="gap-1.5 bg-card py-1 font-normal text-muted-foreground">
            <RefreshCw className="size-3.5" aria-hidden="true" />
            30 秒ごとに自動更新(本実装時)
          </Badge>
          <Badge variant="outline" className="gap-1.5 bg-card py-1 font-normal text-muted-foreground">
            <ShieldCheck className="size-3.5 text-emerald-600" aria-hidden="true" />
            個人名・電話番号は表示しない設計
          </Badge>
        </div>

        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="w-20">時刻</TableHead>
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
                return (
                  <TableRow key={inquiry.id}>
                    <TableCell className="font-mono text-muted-foreground">{inquiry.time}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={cn("gap-1 font-normal", channel.className)}>
                        <ChannelIcon className="size-3" aria-hidden="true" />
                        {inquiry.channel}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <p className="font-medium">{inquiry.category}</p>
                      {inquiry.note !== undefined && (
                        <p className="mt-0.5 text-xs text-muted-foreground">{inquiry.note}</p>
                      )}
                    </TableCell>
                    <TableCell>
                      {inquiry.propertyName ?? <span className="text-muted-foreground">—(非表示)</span>}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {inquiry.refNo ?? <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={cn("font-normal", STATUS_CLASS[inquiry.status])}>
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
    </section>
  )
}
