import { SectionHeading } from "@/components/section-heading"
import {
  CALENDAR_MONTH,
  CALENDAR_YEAR,
  TODAY_DATE,
  reservations,
} from "@/data/reservations"
import { cn } from "@/lib/utils"
import type { ReservationStatus, ViewingReservation } from "@/types"

const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"] as const

const STATUS_CHIP_CLASS: Record<ReservationStatus, string> = {
  予約: "border-blue-200 bg-blue-50 text-blue-800",
  実施: "border-emerald-200 bg-emerald-50 text-emerald-800",
  キャンセル: "border-neutral-200 bg-neutral-100 text-neutral-500 line-through",
}

const STATUS_DOT_CLASS: Record<ReservationStatus, string> = {
  予約: "bg-blue-500",
  実施: "bg-emerald-500",
  キャンセル: "bg-neutral-400",
}

interface CalendarCell {
  day: number | null
  isoDate: string | null
}

/** 月カレンダーのセル配列(日曜始まり・6 週分まで)を生成する */
function buildMonthCells(year: number, month: number): CalendarCell[] {
  const firstDay = new Date(year, month - 1, 1).getDay()
  const daysInMonth = new Date(year, month, 0).getDate()
  const cells: CalendarCell[] = []
  for (let i = 0; i < firstDay; i += 1) {
    cells.push({ day: null, isoDate: null })
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const isoDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    cells.push({ day, isoDate })
  }
  while (cells.length % 7 !== 0) {
    cells.push({ day: null, isoDate: null })
  }
  return cells
}

function reservationsOn(isoDate: string | null): ViewingReservation[] {
  if (isoDate === null) return []
  return reservations.filter((r) => r.date === isoDate)
}

/** 内見予約カレンダーセクション(2026 年 8 月・月表示) */
export function CalendarSection() {
  const cells = buildMonthCells(CALENDAR_YEAR, CALENDAR_MONTH)
  const statusCounts: Record<ReservationStatus, number> = { 予約: 0, 実施: 0, キャンセル: 0 }
  for (const r of reservations) statusCounts[r.status] += 1

  return (
    <section id="calendar" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-14 sm:px-6 md:py-20">
      <SectionHeading
        index="03"
        title="内見予約カレンダー"
        description="電話・チャットの AI が登録した内見予約の一覧です(2026 年 8 月・モックデータ)。"
      />

      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        <p className="font-mono text-lg font-semibold tracking-tight">
          {CALENDAR_YEAR}年{CALENDAR_MONTH}月
        </p>
        <ul className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground" aria-label="凡例">
          {(Object.keys(statusCounts) as ReservationStatus[]).map((status) => (
            <li key={status} className="flex items-center gap-1.5">
              <span className={cn("size-2.5 rounded-full", STATUS_DOT_CLASS[status])} aria-hidden="true" />
              {status} {statusCounts[status]} 件
            </li>
          ))}
        </ul>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <div className="min-w-[720px]">
          <div className="grid grid-cols-7 border-b bg-muted/40">
            {WEEKDAY_LABELS.map((label, i) => (
              <div
                key={label}
                className={cn(
                  "px-2 py-2 text-center text-xs font-medium text-muted-foreground",
                  i === 0 && "text-red-600/70",
                  i === 6 && "text-blue-600/70",
                )}
              >
                {label}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {cells.map((cell, index) => {
              const dayReservations = reservationsOn(cell.isoDate)
              const isToday = cell.isoDate === TODAY_DATE
              return (
                <div
                  key={index}
                  className={cn(
                    "min-h-24 border-b border-r p-1.5 [&:nth-child(7n)]:border-r-0",
                    index >= cells.length - 7 && "border-b-0",
                    cell.day === null && "bg-muted/25",
                  )}
                >
                  {cell.day !== null && (
                    <>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            "flex size-6 items-center justify-center rounded-full font-mono text-xs",
                            isToday ? "bg-primary font-semibold text-primary-foreground" : "text-foreground/80",
                          )}
                        >
                          {cell.day}
                        </span>
                        {isToday && <span className="text-[10px] font-medium text-primary">今日</span>}
                      </div>
                      <ul className="mt-1 space-y-1">
                        {dayReservations.map((r) => (
                          <li key={r.id}>
                            <span
                              className={cn(
                                "block truncate rounded border px-1.5 py-0.5 text-[11px] leading-4",
                                STATUS_CHIP_CLASS[r.status],
                              )}
                              title={`${r.time} ${r.propertyName} ${r.roomNo}号室(${r.status}${r.refNo !== undefined ? ` / ${r.refNo}` : ""})`}
                            >
                              <span className="font-mono">{r.time}</span> {r.propertyName} {r.roomNo}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <p className="mt-3 text-xs text-muted-foreground">
        ※ 受付番号付きの予約(例: R20260810-00001240)は AI 経由の自動登録です。
      </p>
    </section>
  )
}
