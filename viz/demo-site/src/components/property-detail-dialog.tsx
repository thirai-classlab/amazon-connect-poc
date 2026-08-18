import { useState } from "react"
import { CalendarDays, FileText, Image, MapPin, MessageCircle, Phone, Rotate3d, TrainFront } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { ReservationWeekView } from "@/components/reservation-week-view"
import { BROKER_PHONE_DISPLAY, BROKER_PHONE_TEL } from "@/components/phone-cta"
import { propertyImages } from "@/data/property-images"
import { reservationsForProperty } from "@/data/reservations"
import { roomImage } from "@/data/room-images"
import { openChatWidget } from "@/lib/connect-widget"
import { formatShortDate, formatYen } from "@/lib/format"
import { vacantRooms } from "@/lib/property"
import { useChatReadiness } from "@/lib/use-chat-ready"
import { useReservations } from "@/lib/use-domain-data"
import { cn } from "@/lib/utils"
import type { DocumentKind, Property } from "@/types"

const DOCUMENT_ICONS: Record<DocumentKind, typeof FileText> = {
  マイソク: FileText,
  室内写真: Image,
  VR内見: Rotate3d,
}

/** ライトボックスで拡大表示する 1 枚分の情報 */
interface LightboxImage {
  src: string
  alt: string
  caption: string
}

interface PropertyDetailDialogProps {
  /** 表示対象。null で閉じる */
  property: Property | null
  onClose: () => void
}

/** 物件詳細モーダル: 写真・全室テーブル・内見予約状況(週表示)・ルール・資料 */
export function PropertyDetailDialog({ property: activeProperty, onClose }: PropertyDetailDialogProps) {
  const [lightboxImage, setLightboxImage] = useState<LightboxImage | null>(null)
  // クローズアニメーション中も内容を保持するため、直近の非 null 物件をキャッシュする
  const [cachedProperty, setCachedProperty] = useState<Property | null>(null)
  if (activeProperty !== null && activeProperty !== cachedProperty) {
    setCachedProperty(activeProperty)
  }

  const property = activeProperty ?? cachedProperty
  if (property === null) return null
  const vacancies = vacantRooms(property)

  return (
    <>
      <Dialog
        open={activeProperty !== null}
        onOpenChange={(open) => {
          if (!open) onClose()
        }}
      >
        <DialogContent className="dialog-spring max-h-[88vh] gap-0 overflow-y-auto p-0 sm:max-w-3xl">
          {/* ヘッダー: 外観写真 + 物件名 + 所在地 */}
          <div className="relative">
            <img
              src={propertyImages[property.id]}
              alt={`${property.name} の外観`}
              className="h-40 w-full object-cover sm:h-52"
            />
            <span
              className={cn(
                "absolute top-3 left-3 rounded-full px-3 py-1 text-sm font-bold shadow-md",
                vacancies.length > 0 ? "bg-emerald-500 text-white" : "bg-neutral-500/90 text-white",
              )}
            >
              {vacancies.length > 0 ? `空室 ${vacancies.length} 室` : "満室"}
            </span>
          </div>
          <div className="border-b bg-gradient-to-r from-brand-navy/[0.04] to-brand-teal/[0.07] px-5 py-4 sm:px-6">
            <DialogTitle className="text-xl font-bold tracking-tight">{property.name}</DialogTitle>
            <DialogDescription className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <span className="flex items-center gap-1.5">
                <TrainFront className="size-3.5 shrink-0 text-brand-teal-strong" aria-hidden="true" />
                {property.station}
              </span>
              <span className="flex items-center gap-1.5">
                <MapPin className="size-3.5 shrink-0 text-brand-teal-strong" aria-hidden="true" />
                {property.address}
              </span>
            </DialogDescription>
            <p className="mt-2 flex items-baseline gap-2">
              <span className="text-xs font-medium text-muted-foreground">空室賃料</span>
              <span className="font-mono text-lg font-bold tracking-tight text-brand-navy">{property.rentBand}</span>
            </p>
          </div>

          <div className="px-5 pt-4 pb-5 sm:px-6">
            <PhotoGallery property={property} onOpenImage={setLightboxImage} />

            {/* 全室テーブル */}
            <div className="mt-4 overflow-x-auto rounded-lg border bg-card">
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
                  {property.rooms.map((room) => {
                    const interiorSrc = room.status === "空室" ? roomImage(property.id, room.roomNo) : undefined
                    return (
                      <TableRow key={room.roomNo} className={room.status === "空室" ? "bg-emerald-50/60" : undefined}>
                        <TableCell className="px-2.5 font-mono text-xs font-medium">
                          <span className={cn("flex items-center gap-2", interiorSrc !== undefined && "min-w-[5.5rem]")}>
                            {interiorSrc !== undefined && (
                              <InteriorThumbnail
                                src={interiorSrc}
                                propertyName={property.name}
                                roomNo={room.roomNo}
                                onOpenImage={setLightboxImage}
                              />
                            )}
                            {room.roomNo}
                          </span>
                        </TableCell>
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
                    )
                  })}
                </TableBody>
              </Table>
            </div>

            <ReservationSection property={property} onClose={onClose} />

            <section aria-label="この物件のルール" className="mt-5">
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

            <section aria-label="資料リンク" className="mt-5">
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
        </DialogContent>
      </Dialog>

      {/* 軽量ライトボックス(サムネイルクリックで拡大・詳細モーダルの上に重なる) */}
      <Dialog
        open={lightboxImage !== null}
        onOpenChange={(open) => {
          if (!open) setLightboxImage(null)
        }}
      >
        <DialogContent
          aria-describedby={undefined}
          className="max-w-[min(92vw,48rem)] gap-2.5 p-3 sm:max-w-[min(92vw,48rem)]"
        >
          {lightboxImage !== null && (
            <>
              <DialogTitle className="pr-8 text-sm font-semibold">{lightboxImage.caption}</DialogTitle>
              <img
                src={lightboxImage.src}
                alt={lightboxImage.alt}
                className="max-h-[72vh] w-full rounded-lg object-contain"
              />
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

/** 内見予約状況セクション: 週表示 + AI 予約 CTA */
function ReservationSection({ property, onClose }: { property: Property; onClose: () => void }) {
  const chatReadiness = useChatReadiness()
  const reservations = useReservations()
  const propertyReservations = reservationsForProperty(reservations, property.id)

  const handleChat = () => {
    openChatWidget()
    onClose()
  }

  return (
    <section aria-label="内見予約状況" className="mt-5">
      <h4 className="flex items-center gap-1.5 text-sm font-bold">
        <CalendarDays className="size-4 text-brand-teal-strong" aria-hidden="true" />
        内見予約状況
      </h4>
      <div className="mt-2.5">
        <ReservationWeekView reservations={propertyReservations} />
      </div>

      <div className="mt-3 rounded-xl border border-brand-teal-strong/25 bg-gradient-to-br from-brand-teal/[0.06] to-brand-navy/[0.04] p-4">
        <p className="text-sm font-bold">空き枠は AI に電話・チャットでそのまま予約できます。</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          「{property.name}の内見を予約したい」と伝えるだけで、AI が空き枠の案内から予約登録まで行います。
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button asChild size="sm" className="gap-1.5 rounded-full bg-brand-navy font-bold hover:bg-brand-navy/90">
            <a href={BROKER_PHONE_TEL}>
              <Phone className="size-3.5" aria-hidden="true" />
              電話で予約 {BROKER_PHONE_DISPLAY}
            </a>
          </Button>
          {chatReadiness === "ready" && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleChat}
              className="gap-1.5 rounded-full font-bold text-brand-navy"
            >
              <MessageCircle className="size-3.5" aria-hidden="true" />
              チャットで予約
            </Button>
          )}
        </div>
      </div>
    </section>
  )
}

interface InteriorThumbnailProps {
  src: string
  propertyName: string
  roomNo: string
  onOpenImage: (image: LightboxImage) => void
}

/** 空室行の内装サムネイル(クリックでライトボックス表示) */
function InteriorThumbnail({ src, propertyName, roomNo, onOpenImage }: InteriorThumbnailProps) {
  const alt = `${propertyName} ${roomNo}号室の内装`
  return (
    <button
      type="button"
      onClick={() => onOpenImage({ src, alt, caption: `${propertyName} ${roomNo}号室(内装)` })}
      title="クリックで拡大"
      className="shrink-0 overflow-hidden rounded-md border transition-transform duration-150 hover:scale-105 focus-visible:outline-2 focus-visible:outline-ring"
    >
      <img src={src} alt={alt} loading="lazy" className="h-9 w-12 object-cover" />
    </button>
  )
}

interface PhotoGalleryProps {
  property: Property
  onOpenImage: (image: LightboxImage) => void
}

/** モーダル内ミニギャラリー: 外観 + 空室の内装(クリックでライトボックス表示) */
function PhotoGallery({ property, onOpenImage }: PhotoGalleryProps) {
  const items: Array<LightboxImage & { label: string }> = [
    {
      src: propertyImages[property.id],
      alt: `${property.name} の外観`,
      caption: `${property.name}(外観)`,
      label: "外観",
    },
    ...vacantRooms(property).flatMap((room) => {
      const src = roomImage(property.id, room.roomNo)
      if (src === undefined) return []
      return [
        {
          src,
          alt: `${property.name} ${room.roomNo}号室の内装`,
          caption: `${property.name} ${room.roomNo}号室(内装)`,
          label: `${room.roomNo}号室`,
        },
      ]
    }),
  ]

  return (
    <section aria-label="物件写真">
      <h4 className="text-sm font-bold">写真(外観・空室の内装)</h4>
      <div className="mt-2.5 flex gap-2.5 overflow-x-auto pb-1">
        {items.map((item) => (
          <button
            key={item.caption}
            type="button"
            onClick={() => onOpenImage({ src: item.src, alt: item.alt, caption: item.caption })}
            title="クリックで拡大"
            className="shrink-0 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span className="block overflow-hidden rounded-lg border transition-transform duration-150 hover:scale-105">
              <img src={item.src} alt={item.alt} loading="lazy" className="h-16 w-[5.33rem] object-cover" />
            </span>
            <span className="mt-1 block text-center text-[10px] font-medium text-muted-foreground">{item.label}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
