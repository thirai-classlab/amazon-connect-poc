import { useId, useState } from "react"
import { ChevronDown, FileText, Image, MapPin, Rotate3d, TrainFront } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { propertyImages } from "@/data/property-images"
import { formatShortDate, formatYen } from "@/lib/format"
import { formatMan, vacantRooms } from "@/lib/property"
import { cn } from "@/lib/utils"
import type { DocumentKind, Property } from "@/types"

const DOCUMENT_ICONS: Record<DocumentKind, typeof FileText> = {
  マイソク: FileText,
  室内写真: Image,
  VR内見: Rotate3d,
}

/** 物件カード: 写真 + 空室バッジ + 空室チップを一覧時点で表示し、展開で全室テーブル */
export function PropertyCard({ property }: { property: Property }) {
  const [isExpanded, setIsExpanded] = useState(false)
  const detailId = useId()
  const vacancies = vacantRooms(property)
  const hasVacancy = vacancies.length > 0

  return (
    <article className="group overflow-hidden rounded-2xl border bg-card shadow-sm transition-all duration-200 hover:-translate-y-1 hover:shadow-xl hover:shadow-brand-navy/10">
      {/* 写真(4:3)+ 空室バッジオーバーレイ */}
      <div className="relative aspect-[4/3] overflow-hidden">
        <img
          src={propertyImages[property.id]}
          alt={`${property.name} の外観`}
          loading="lazy"
          className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
        <span
          className={cn(
            "absolute top-3 left-3 rounded-full px-3 py-1 text-sm font-bold shadow-md",
            hasVacancy ? "bg-emerald-500 text-white" : "bg-neutral-500/90 text-white",
          )}
        >
          {hasVacancy ? `空室 ${vacancies.length} 室` : "満室"}
        </span>
      </div>

      <div className="flex flex-col gap-3 p-5">
        <div>
          <h3 className="text-lg font-bold leading-snug">{property.name}</h3>
          <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <TrainFront className="size-3.5 shrink-0 text-brand-teal-strong" aria-hidden="true" />
            {property.station}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <MapPin className="size-3.5 shrink-0 text-brand-teal-strong" aria-hidden="true" />
            {property.address}
          </p>
        </div>

        <div className="flex items-baseline justify-between">
          <span className="text-xs font-medium text-muted-foreground">空室賃料</span>
          <span className="font-mono text-xl font-bold tracking-tight text-brand-navy">{property.rentBand}</span>
        </div>

        {/* 空室チップ: 展開しなくても号室・間取り・賃料が見える */}
        {hasVacancy ? (
          <ul className="flex flex-wrap gap-1.5" aria-label="空室一覧">
            {vacancies.map((room) => (
              <li
                key={room.roomNo}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-900"
              >
                <span className="font-mono font-semibold">{room.roomNo}</span>
                {room.layout}・{formatMan(room.rent)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">現在空室はありません。</p>
        )}

        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          aria-controls={detailId}
          className="mt-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border bg-background px-3 py-2 text-sm font-semibold text-brand-navy transition-colors duration-150 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
        >
          全 {property.totalRooms} 室の詳細を見る
          <ChevronDown
            className={cn("size-4 transition-transform duration-200", isExpanded && "rotate-180")}
            aria-hidden="true"
          />
        </button>
      </div>

      {/* インライン展開(grid-rows アニメーション) */}
      <div
        id={detailId}
        className={cn(
          "grid transition-[grid-template-rows] duration-300 ease-out",
          isExpanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="overflow-hidden">
          <PropertyDetail property={property} />
        </div>
      </div>
    </article>
  )
}

function PropertyDetail({ property }: { property: Property }) {
  return (
    <div className="border-t bg-muted/30 px-5 pt-4 pb-5">
      <div className="overflow-x-auto rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="px-2.5 text-xs">号室</TableHead>
              <TableHead className="px-2.5 text-xs">間取り</TableHead>
              <TableHead className="px-2.5 text-xs">状態</TableHead>
              <TableHead className="px-2.5 text-right text-xs">賃料(共益費)</TableHead>
              <TableHead className="px-2.5 text-xs">入居可</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {property.rooms.map((room) => (
              <TableRow key={room.roomNo} className={room.status === "空室" ? "bg-emerald-50/60" : undefined}>
                <TableCell className="px-2.5 font-mono text-xs font-medium">{room.roomNo}</TableCell>
                <TableCell className="px-2.5 text-xs">{room.layout}</TableCell>
                <TableCell className="px-2.5">
                  {room.status === "空室" ? (
                    <Badge className="rounded-full bg-emerald-500 text-xs font-medium hover:bg-emerald-500">
                      空室
                    </Badge>
                  ) : (
                    <span className="text-xs text-muted-foreground">入居中</span>
                  )}
                </TableCell>
                <TableCell className="px-2.5 text-right font-mono text-xs">
                  {formatYen(room.rent)}
                  <span className="block text-[10px] text-muted-foreground">+{formatYen(room.commonFee)}</span>
                </TableCell>
                <TableCell className="px-2.5 text-xs">
                  {room.status === "空室" ? (
                    <span className={room.availableFrom === null ? "text-muted-foreground" : undefined}>
                      {formatShortDate(room.availableFrom)}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <section aria-label="この物件のルール" className="mt-4">
        <h4 className="text-sm font-bold">この物件のルール</h4>
        {property.rules.length > 0 ? (
          <ul className="mt-2.5 space-y-2.5">
            {property.rules.map((rule) => (
              <li key={rule.title} className="flex gap-2.5">
                <Badge
                  variant="outline"
                  className="h-fit shrink-0 rounded-full border-brand-teal-strong/30 font-medium text-brand-teal-strong"
                >
                  {rule.category}
                </Badge>
                <div>
                  <p className="text-sm font-medium">{rule.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{rule.body}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">
            個別ルールの登録はありません(自治体・管理会社の共通ルールで応対します)。
          </p>
        )}
      </section>

      <section aria-label="資料リンク" className="mt-4">
        <h4 className="text-sm font-bold">資料</h4>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {property.documents.map((doc) => {
            const Icon = DOCUMENT_ICONS[doc.kind]
            return (
              <span
                key={doc.label}
                title="モックのためダミーリンクです"
                className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-xs font-medium text-foreground"
              >
                <Icon className="size-3.5 text-brand-teal-strong" aria-hidden="true" />
                {doc.label}
                <Badge variant="secondary" className="rounded-full font-normal">
                  ダミー
                </Badge>
              </span>
            )
          })}
        </div>
      </section>

      {property.note !== undefined && (
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">※ {property.note}</p>
      )}
    </div>
  )
}
