import { CalendarDays, MapPin, TrainFront } from "lucide-react"
import { propertyImages } from "@/data/property-images"
import { formatMan, vacantRooms } from "@/lib/property"
import { cn } from "@/lib/utils"
import type { Property } from "@/types"

interface PropertyCardProps {
  property: Property
  /** カード(写真・詳細ボタン)クリックで詳細モーダルを開く */
  onOpenDetail: (property: Property) => void
}

/** 物件カード: 写真 + 空室バッジ + 空室チップを一覧時点で表示し、クリックで詳細モーダルへ */
export function PropertyCard({ property, onOpenDetail }: PropertyCardProps) {
  const vacancies = vacantRooms(property)
  const hasVacancy = vacancies.length > 0

  return (
    <article className="group overflow-hidden rounded-2xl border bg-card shadow-sm transition-all duration-200 hover:-translate-y-1 hover:shadow-xl hover:shadow-brand-navy/10">
      {/* 写真(4:3)+ 空室バッジオーバーレイ。クリックで詳細モーダル */}
      <button
        type="button"
        onClick={() => onOpenDetail(property)}
        aria-label={`${property.name} の詳細と内見予約状況を見る`}
        className="relative block aspect-[4/3] w-full cursor-pointer overflow-hidden focus-visible:outline-2 focus-visible:outline-ring"
      >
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
      </button>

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

        {/* 空室チップ: モーダルを開かなくても号室・間取り・賃料が見える */}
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
          onClick={() => onOpenDetail(property)}
          className="mt-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border bg-background px-3 py-2 text-sm font-semibold text-brand-navy transition-colors duration-150 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
        >
          <CalendarDays className="size-4 text-brand-teal-strong" aria-hidden="true" />
          全 {property.totalRooms} 室の詳細・内見予約状況
        </button>
      </div>
    </article>
  )
}
