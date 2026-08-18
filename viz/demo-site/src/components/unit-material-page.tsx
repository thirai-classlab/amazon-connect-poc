import { useEffect, useState } from "react"
import { ArrowLeft, FileText, ImageOff, MapPin, Rotate3d, SearchX, TrainFront } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { SiteFooter } from "@/components/site-footer"
import { SiteHeader } from "@/components/site-header"
import { roomImage } from "@/data/room-images"
import { fetchProperties } from "@/lib/repository"
import { formatDate, formatYen } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { DocumentKind, Property, Room } from "@/types"

interface UnitMaterialPageProps {
  /** パス /u/:unitId から抽出した Unit レコード Id */
  unitId: string
}

/** unitId 一致の部屋と、その所属物件を全物件から探す */
interface UnitMatch {
  property: Property
  room: Room
}

function findUnit(properties: readonly Property[], unitId: string): UnitMatch | null {
  for (const property of properties) {
    const room = property.rooms.find((r) => r.unitId === unitId)
    if (room !== undefined) return { property, room }
  }
  return null
}

type LoadState =
  | { status: "loading" }
  | { status: "found"; match: UnitMatch }
  | { status: "notFound" }

/**
 * 資料表示ページ /u/:unitId。
 * ボイス/チャットボットが資料送付を求められた際に返す公開ページ。
 * 実 SF URL は使わず、マスク済みスナップショット(有無フラグ)+ 既存デモ画像で資料を表示する。
 */
export function UnitMaterialPage({ unitId }: UnitMaterialPageProps) {
  const [state, setState] = useState<LoadState>({ status: "loading" })

  useEffect(() => {
    let active = true
    void fetchProperties().then((properties) => {
      if (!active) return
      const match = findUnit(properties, unitId)
      setState(match !== null ? { status: "found", match } : { status: "notFound" })
    })
    return () => {
      active = false
    }
  }, [unitId])

  return (
    <div className="min-h-dvh bg-muted/30">
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6 md:py-14">
        <a
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-teal-strong transition-colors hover:text-brand-navy"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          デモトップへ戻る
        </a>

        {state.status === "loading" && <LoadingCard />}
        {state.status === "notFound" && <NotFoundCard />}
        {state.status === "found" && <UnitContent match={state.match} />}
      </main>
      <SiteFooter />
    </div>
  )
}

function LoadingCard() {
  return (
    <div className="mt-6 animate-pulse rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground shadow-sm">
      資料を読み込んでいます…
    </div>
  )
}

function NotFoundCard() {
  return (
    <div className="mt-6 rounded-2xl border bg-card p-8 text-center shadow-sm">
      <SearchX className="mx-auto size-10 text-muted-foreground" aria-hidden="true" />
      <h1 className="mt-4 text-xl font-bold tracking-tight">お探しの資料が見つかりませんでした</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        リンクの有効期限が切れているか、URL が正しくない可能性があります。
        お手数ですが、AI 受付に再度お問い合わせください。
      </p>
      <Button asChild className="mt-5 rounded-full bg-brand-navy font-bold hover:bg-brand-navy/90">
        <a href="/">デモトップへ戻る</a>
      </Button>
    </div>
  )
}

/** 見つかった部屋の資料本体(物件情報 + 部屋概要 + 資料セクション) */
function UnitContent({ match }: { match: UnitMatch }) {
  const { property, room } = match
  const isVacant = room.status === "空室"
  const documents = room.documents ?? []

  return (
    <article className="mt-6 space-y-6">
      {/* 物件・部屋ヘッダー */}
      <header className="overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="border-b bg-gradient-to-r from-brand-navy/[0.05] to-brand-teal/[0.08] px-5 py-5 sm:px-6">
          <div className="flex items-center gap-2">
            <Badge
              className={cn(
                "rounded-full text-xs font-bold",
                isVacant ? "bg-emerald-500 hover:bg-emerald-500" : "bg-neutral-500 hover:bg-neutral-500",
              )}
            >
              {isVacant ? "空室・募集中" : "入居中"}
            </Badge>
            <span className="font-mono text-sm font-bold tracking-tight text-brand-navy">
              {room.roomNo}号室
            </span>
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight">{property.name}</h1>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <TrainFront className="size-3.5 shrink-0 text-brand-teal-strong" aria-hidden="true" />
              {property.station}
            </span>
            <span className="flex items-center gap-1.5">
              <MapPin className="size-3.5 shrink-0 text-brand-teal-strong" aria-hidden="true" />
              {property.address}
            </span>
          </div>
        </div>

        {/* 部屋概要 */}
        <dl className="grid grid-cols-2 gap-px bg-border sm:grid-cols-4">
          <SummaryItem label="間取り" value={room.layout || "—"} />
          <SummaryItem label="賃料" value={formatYen(room.rent)} />
          <SummaryItem label="共益費" value={formatYen(room.commonFee)} />
          <SummaryItem
            label="入居可能日"
            value={isVacant ? formatDate(room.availableFrom, "相談") : "—"}
          />
        </dl>
      </header>

      {/* 資料セクション */}
      <section aria-label="資料" className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
        <h2 className="text-lg font-bold tracking-tight">資料</h2>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          この部屋の募集図面・室内写真・VR内見をご確認いただけます(PoC 検証用のデモ表示)。
        </p>

        {documents.length > 0 ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {documents.map((doc) => (
              <DocumentCard key={doc.kind} kind={doc.kind} label={doc.label} property={property} room={room} />
            ))}
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-dashed bg-muted/40 p-6 text-center text-sm text-muted-foreground">
            この部屋の資料は準備中です。
          </div>
        )}
      </section>

      <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">
        ※ 本ページは PoC(概念実証)デモです。掲載画像は生成したサンプルで、実際の内装とは異なります。
      </p>
    </article>
  )
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-card px-4 py-3">
      <dt className="text-[11px] font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-mono text-sm font-bold tracking-tight text-brand-navy">{value}</dd>
    </div>
  )
}

/** 室内写真は画像を直接表示するためここには含めない(種別カードで表す 2 種のみ) */
const DOCUMENT_ICONS: Record<Exclude<DocumentKind, "室内写真">, typeof FileText> = {
  マイソク: FileText,
  VR内見: Rotate3d,
}

interface DocumentCardProps {
  kind: DocumentKind
  label: string
  property: Property
  room: Room
}

/** 資料カード。室内写真は既存デモ画像を実表示、その他は種別カードで表す(実 SF URL は使わない) */
function DocumentCard({ kind, label, property, room }: DocumentCardProps) {
  if (kind === "室内写真") {
    const src = roomImage(property.id, room.roomNo)
    return (
      <figure className="overflow-hidden rounded-xl border bg-card">
        {src !== undefined ? (
          <img
            src={src}
            alt={`${property.name} ${room.roomNo}号室の室内写真`}
            className="aspect-[4/3] w-full object-cover"
          />
        ) : (
          <div className="flex aspect-[4/3] w-full items-center justify-center bg-muted text-muted-foreground">
            <ImageOff className="size-8" aria-hidden="true" />
          </div>
        )}
        <figcaption className="px-3.5 py-2.5 text-sm font-semibold text-foreground">{label}</figcaption>
      </figure>
    )
  }

  const Icon = DOCUMENT_ICONS[kind as Exclude<DocumentKind, "室内写真">]
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border bg-gradient-to-br from-brand-navy/[0.03] to-brand-teal/[0.06] p-6 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-brand-teal/10 text-brand-teal-strong">
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <p className="text-sm font-semibold text-foreground">{label}</p>
      <p className="text-[11px] text-muted-foreground">デモページのためサンプル表示です</p>
    </div>
  )
}
