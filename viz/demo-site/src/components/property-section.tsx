import { useState } from "react"
import { FileText, Image, MapPin, Rotate3d, TrainFront } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Separator } from "@/components/ui/separator"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { SectionHeading } from "@/components/section-heading"
import { properties } from "@/data/properties"
import { formatDate, formatYen } from "@/lib/format"
import type { DocumentKind, Property } from "@/types"

const DOCUMENT_ICONS: Record<DocumentKind, typeof FileText> = {
  マイソク: FileText,
  室内写真: Image,
  VR内見: Rotate3d,
}

const RULE_BADGE_LABEL: Record<string, string> = {
  ゴミ出し: "ゴミ出し",
  ペット: "ペット",
  設備: "設備",
  手続き: "手続き",
}

/** 物件・部屋一覧セクション(カード → 詳細ダイアログ) */
export function PropertySection() {
  const [selected, setSelected] = useState<Property | null>(null)

  return (
    <section id="properties" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-14 sm:px-6 md:py-20">
      <SectionHeading
        index="01"
        title="物件・空室一覧"
        description="AI が参照している管理物件 8 棟(Salesforce org の検証データと同一構成)。カードを選ぶと部屋の空き状況・物件ルール・資料を確認できます。"
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {properties.map((property) => (
          <button
            key={property.id}
            type="button"
            onClick={() => setSelected(property)}
            className="group rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            aria-label={`${property.name}の詳細を開く`}
          >
            <Card className="h-full gap-0 py-0 transition-all group-hover:-translate-y-0.5 group-hover:border-primary/40 group-hover:shadow-md">
              <CardContent className="flex h-full flex-col gap-2 p-5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold leading-snug">{property.name}</h3>
                  <Badge
                    variant={property.vacantRooms > 0 ? "default" : "secondary"}
                    className="shrink-0 font-normal"
                  >
                    空室 {property.vacantRooms}
                  </Badge>
                </div>
                <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                  <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  {property.address}
                </p>
                <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                  <TrainFront className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  {property.station}
                </p>
                <div className="mt-auto flex items-baseline justify-between pt-2">
                  <span className="text-xs text-muted-foreground">全 {property.totalRooms} 室</span>
                  <span className="font-mono text-sm font-semibold text-primary">{property.rentBand}</span>
                </div>
              </CardContent>
            </Card>
          </button>
        ))}
      </div>

      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
          {selected !== null && <PropertyDetail property={selected} />}
        </DialogContent>
      </Dialog>
    </section>
  )
}

function PropertyDetail({ property }: { property: Property }) {
  return (
    <>
      <DialogHeader className="text-left">
        <div className="flex flex-wrap items-center gap-2">
          <DialogTitle className="text-xl">{property.name}</DialogTitle>
          <Badge variant={property.vacantRooms > 0 ? "default" : "secondary"} className="font-normal">
            空室 {property.vacantRooms} / 全 {property.totalRooms} 室
          </Badge>
        </div>
        <DialogDescription className="flex flex-col gap-1 pt-1 text-left">
          <span className="flex items-center gap-1.5">
            <MapPin className="size-3.5" aria-hidden="true" />
            {property.address}
          </span>
          <span className="flex items-center gap-1.5">
            <TrainFront className="size-3.5" aria-hidden="true" />
            {property.station}
          </span>
        </DialogDescription>
      </DialogHeader>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>号室</TableHead>
              <TableHead>間取り</TableHead>
              <TableHead>状態</TableHead>
              <TableHead className="text-right">賃料</TableHead>
              <TableHead className="text-right">共益費</TableHead>
              <TableHead>入居可能日</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {property.rooms.map((room) => (
              <TableRow key={room.roomNo} className={room.status === "空室" ? "bg-accent/50" : undefined}>
                <TableCell className="font-mono font-medium">{room.roomNo}</TableCell>
                <TableCell>{room.layout}</TableCell>
                <TableCell>
                  {room.status === "空室" ? (
                    <Badge className="font-normal">空室</Badge>
                  ) : (
                    <span className="text-muted-foreground">入居中</span>
                  )}
                </TableCell>
                <TableCell className="text-right font-mono">{formatYen(room.rent)}</TableCell>
                <TableCell className="text-right font-mono">{formatYen(room.commonFee)}</TableCell>
                <TableCell>
                  {room.status === "空室" ? (
                    <span className={room.availableFrom === null ? "text-muted-foreground" : undefined}>
                      {formatDate(room.availableFrom)}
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

      <Separator />

      <section aria-label="この物件のルール">
        <h4 className="text-sm font-semibold">この物件のルール</h4>
        {property.rules.length > 0 ? (
          <ul className="mt-3 space-y-3">
            {property.rules.map((rule) => (
              <li key={rule.title} className="flex gap-3">
                <Badge variant="outline" className="h-fit shrink-0 font-normal text-primary">
                  {RULE_BADGE_LABEL[rule.category]}
                </Badge>
                <div>
                  <p className="text-sm font-medium">{rule.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{rule.body}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            この物件の個別ルール登録はありません(自治体・管理会社の共通ルールで応対します)。
          </p>
        )}
      </section>

      <Separator />

      <section aria-label="資料リンク">
        <h4 className="text-sm font-semibold">資料</h4>
        <div className="mt-3 flex flex-wrap gap-2">
          {property.documents.map((doc) => {
            const Icon = DOCUMENT_ICONS[doc.kind]
            return (
              <Button
                key={doc.label}
                variant="outline"
                size="sm"
                className="font-normal"
                title="モックのためダミーリンクです"
                onClick={(event) => event.preventDefault()}
              >
                <Icon className="text-primary" aria-hidden="true" />
                {doc.label}
                <Badge variant="secondary" className="ml-1 font-normal">
                  ダミー
                </Badge>
              </Button>
            )
          })}
        </div>
      </section>

      {property.note !== undefined && (
        <p className="text-xs leading-relaxed text-muted-foreground">※ {property.note}</p>
      )}
    </>
  )
}
