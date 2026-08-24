import { useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { TODAY_DATE } from "@/data/reservations"
import { cn } from "@/lib/utils"
import type { ReservationStatus, ViewingReservation } from "@/types"

const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"] as const

/** 営業時間 10:00〜18:00・30 分粒度(承認済み設計の計算型空き枠と同一ルール) */
const BUSINESS_START_HOUR = 10
const BUSINESS_END_HOUR = 18
/** 1 予約が占有する 30 分枠の数(1 時間ブロック想定) */
const SLOTS_PER_RESERVATION = 2

/** 30 分刻みの枠開始時刻("10:00" 〜 "17:30") */
const SLOT_TIMES: readonly string[] = Array.from(
  { length: (BUSINESS_END_HOUR - BUSINESS_START_HOUR) * 2 },
  (_, index) => {
    const hour = BUSINESS_START_HOUR + Math.floor(index / 2)
    const minute = index % 2 === 0 ? "00" : "30"
    return `${String(hour).padStart(2, "0")}:${minute}`
  },
)

/** 枠を占有するステータス(キャンセルは占有しない) */
type OccupyingStatus = Exclude<ReservationStatus, "キャンセル">

interface OccupyingReservation extends ViewingReservation {
  status: OccupyingStatus
}

function isOccupying(reservation: ViewingReservation): reservation is OccupyingReservation {
  return reservation.status !== "キャンセル"
}

/** 週グリッドの占有ブロック色 */
const STATUS_BLOCK_CLASS: Record<OccupyingStatus, string> = {
  仮予約: "bg-amber-300/90",
  確定: "bg-blue-400/90",
  実施済: "bg-emerald-300/80",
}

const STATUS_CHIP_CLASS: Record<ReservationStatus, string> = {
  仮予約: "border-amber-200 bg-amber-50 text-amber-900",
  確定: "border-blue-200 bg-blue-50 text-blue-800",
  実施済: "border-emerald-200 bg-emerald-50 text-emerald-800",
  キャンセル: "border-neutral-200 bg-neutral-100 text-neutral-500 line-through",
}

function toIso(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${date.getFullYear()}-${month}-${day}`
}

/** 対象月を含む日曜始まりの週(7 日分の ISO 日付)の配列を生成する */
function buildWeeks(year: number, month: number): string[][] {
  const firstDow = new Date(year, month - 1, 1).getDay()
  const daysInMonth = new Date(year, month, 0).getDate()
  const weekCount = Math.ceil((firstDow + daysInMonth) / 7)
  return Array.from({ length: weekCount }, (_, week) =>
    Array.from({ length: 7 }, (_, dow) => toIso(new Date(year, month - 1, 1 - firstDow + week * 7 + dow))),
  )
}

/** "YYYY-MM-DD" → "8/15" */
function formatMd(isoDate: string): string {
  return `${Number(isoDate.slice(5, 7))}/${Number(isoDate.slice(8, 10))}`
}

/** "YYYY-MM-DD" → "8/15(土)" */
function formatMdDow(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number)
  return `${month}/${day}(${WEEKDAY_LABELS[new Date(year, month - 1, day).getDay()]})`
}

/** "日付 枠開始時刻" → 予約 の占有マップを構築する(キャンセルは除外) */
function buildOccupancy(
  reservations: readonly ViewingReservation[],
): ReadonlyMap<string, OccupyingReservation> {
  const occupancy = new Map<string, OccupyingReservation>()
  for (const reservation of reservations) {
    if (!isOccupying(reservation)) continue
    const startIndex = SLOT_TIMES.indexOf(reservation.time)
    if (startIndex === -1) continue
    for (let offset = 0; offset < SLOTS_PER_RESERVATION; offset += 1) {
      const slot = SLOT_TIMES[startIndex + offset]
      if (slot !== undefined) occupancy.set(`${reservation.date} ${slot}`, reservation)
    }
  }
  return occupancy
}

interface ReservationWeekViewProps {
  /** 対象物件の予約(日付・時刻昇順) */
  reservations: readonly ViewingReservation[]
}

/** 物件の予約から表示起点日を選ぶ: 今日以降で最も近い予約、無ければ直近の予約、無ければ今日 */
function pickFocusDate(reservations: readonly ViewingReservation[]): string {
  const dates = reservations
    .map((reservation) => reservation.date)
    .filter(Boolean)
    .sort()
  if (dates.length === 0) return TODAY_DATE
  return dates.find((date) => date >= TODAY_DATE) ?? dates[dates.length - 1]
}

/** 物件詳細モーダル用の内見予約 週表示: 30 分枠グリッド + 週内予約リスト */
export function ReservationWeekView({ reservations }: ReservationWeekViewProps) {
  // 動的な「今週」ではなく、この物件の予約がある月/週を起点に表示する(空表示を避ける)
  const focusIso = pickFocusDate(reservations)
  const focusYear = Number(focusIso.slice(0, 4))
  const focusMonth = Number(focusIso.slice(5, 7))
  const weeks = buildWeeks(focusYear, focusMonth)
  const [weekIndex, setWeekIndex] = useState(() =>
    Math.max(
      0,
      weeks.findIndex((week) => week.includes(focusIso)),
    ),
  )
  const week = weeks[weekIndex]
  const occupancy = buildOccupancy(reservations)
  const monthPrefix = `${focusYear}-${String(focusMonth).padStart(2, "0")}`

  const statusCounts: Record<ReservationStatus, number> = { 仮予約: 0, 確定: 0, 実施済: 0, キャンセル: 0 }
  for (const reservation of reservations) statusCounts[reservation.status] += 1

  const weekReservations = reservations.filter((reservation) => week.includes(reservation.date))

  return (
    <div>
      {/* 月サマリ + 凡例 */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">
          {focusMonth}月の内見予約 {reservations.length} 件
        </span>
        <ul className="flex flex-wrap items-center gap-3" aria-label="凡例">
          {(Object.keys(STATUS_BLOCK_CLASS) as Array<keyof typeof STATUS_BLOCK_CLASS>).map((status) => (
            <li key={status} className="flex items-center gap-1">
              <span className={cn("size-2.5 rounded-[3px]", STATUS_BLOCK_CLASS[status])} aria-hidden="true" />
              {status} {statusCounts[status]}
            </li>
          ))}
          <li className="flex items-center gap-1">
            <span className="size-2.5 rounded-[3px] border bg-card" aria-hidden="true" />
            空き枠
          </li>
        </ul>
      </div>

      {/* 週送りコントロール */}
      <div className="mt-3 flex items-center justify-between">
        <p className="font-mono text-sm font-bold tracking-tight">
          {formatMd(week[0])} 〜 {formatMd(week[6])}
        </p>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setWeekIndex((prev) => Math.max(0, prev - 1))}
            disabled={weekIndex === 0}
            aria-label="前の週"
            className="rounded-md border bg-card p-1.5 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-35 disabled:hover:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setWeekIndex((prev) => Math.min(weeks.length - 1, prev + 1))}
            disabled={weekIndex === weeks.length - 1}
            aria-label="次の週"
            className="rounded-md border bg-card p-1.5 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-35 disabled:hover:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 30 分枠グリッド(横スクロール可) */}
      <div className="mt-2 overflow-x-auto rounded-xl border bg-card">
        <div className="min-w-[30rem]">
          <div className="grid grid-cols-[2.75rem_repeat(7,1fr)] border-b bg-muted/40">
            <div className="py-1.5 text-center text-[10px] text-muted-foreground">時刻</div>
            {week.map((isoDate, dow) => {
              const isInMonth = isoDate.startsWith(monthPrefix)
              const isToday = isoDate === TODAY_DATE
              return (
                <div
                  key={isoDate}
                  className={cn(
                    "border-l py-1.5 text-center text-[11px] font-semibold",
                    isInMonth ? "text-foreground/80" : "text-muted-foreground/50",
                    dow === 0 && isInMonth && "text-red-600/70",
                    dow === 6 && isInMonth && "text-blue-600/70",
                    isToday && "bg-brand-teal/10",
                  )}
                >
                  {formatMd(isoDate)}
                  <span className="block text-[10px] font-normal">
                    {isToday ? "今日" : WEEKDAY_LABELS[dow]}
                  </span>
                </div>
              )
            })}
          </div>
          {SLOT_TIMES.map((slot, slotIndex) => (
            <div key={slot} className="grid grid-cols-[2.75rem_repeat(7,1fr)]">
              <div className="relative border-b border-transparent text-center font-mono text-[10px] leading-4 text-muted-foreground">
                {slot.endsWith(":00") ? slot : ""}
              </div>
              {week.map((isoDate) => {
                const reservation = occupancy.get(`${isoDate} ${slot}`)
                const nextSlot = SLOT_TIMES[slotIndex + 1]
                const continuesBelow =
                  reservation !== undefined &&
                  nextSlot !== undefined &&
                  occupancy.get(`${isoDate} ${nextSlot}`) === reservation
                const isInMonth = isoDate.startsWith(monthPrefix)
                const isPast = isoDate < TODAY_DATE
                return (
                  <div
                    key={isoDate}
                    title={
                      reservation !== undefined
                        ? `${formatMdDow(isoDate)} ${reservation.time}〜 ${reservation.roomNo}号室 内見(${reservation.status})`
                        : isInMonth && !isPast
                          ? `${formatMdDow(isoDate)} ${slot} 空き枠`
                          : undefined
                    }
                    className={cn(
                      "h-4 border-b border-l",
                      slot.endsWith(":00") ? "border-b-border/35" : "border-b-border",
                      slotIndex === SLOT_TIMES.length - 1 && "border-b-0",
                      reservation !== undefined
                        ? STATUS_BLOCK_CLASS[reservation.status]
                        : !isInMonth
                          ? "bg-muted/50"
                          : isPast
                            ? "bg-muted/30"
                            : "bg-card",
                      continuesBelow && "border-b-transparent",
                    )}
                  />
                )
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="mt-1.5 text-[11px] text-muted-foreground">
        営業時間 10:00〜18:00・30 分刻み。色付きが予約済み、白が空き枠です(過去日はグレー)。
      </p>

      {/* この週の予約リスト(キャンセル含む) */}
      {weekReservations.length > 0 ? (
        <ul className="mt-3 space-y-1.5" aria-label="この週の予約">
          {weekReservations.map((reservation) => (
            <li key={reservation.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span
                className={cn(
                  "rounded-full border px-2 py-0.5 font-medium",
                  STATUS_CHIP_CLASS[reservation.status],
                )}
              >
                {reservation.status}
              </span>
              <span className="font-mono font-medium">
                {formatMdDow(reservation.date)} {reservation.time}〜
              </span>
              <span>{reservation.roomNo} 号室</span>
              {reservation.refNo !== undefined && (
                <span className="font-mono text-[10px] text-muted-foreground">AI受付 {reservation.refNo}</span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">この週の内見予約はまだありません(全枠空き)。</p>
      )}
    </div>
  )
}
