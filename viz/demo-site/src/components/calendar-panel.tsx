import { CALENDAR_MONTH, CALENDAR_YEAR, TODAY_DATE } from "@/data/reservations"
import { cn } from "@/lib/utils"
import type { ReservationStatus, ViewingReservation } from "@/types"

const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"] as const

const STATUS_CHIP_CLASS: Record<ReservationStatus, string> = {
  仮予約: "border-amber-200 bg-amber-50 text-amber-900",
  確定: "border-blue-200 bg-blue-50 text-blue-800",
  実施済: "border-emerald-200 bg-emerald-50 text-emerald-800",
  キャンセル: "border-neutral-200 bg-neutral-100 text-neutral-500 line-through",
}

const STATUS_DOT_CLASS: Record<ReservationStatus, string> = {
  仮予約: "bg-amber-400",
  確定: "bg-blue-500",
  実施済: "bg-emerald-500",
  キャンセル: "bg-neutral-400",
}

interface CalendarCell {
  day: number | null
  isoDate: string | null
}

/** 月カレンダーのセル配列(日曜始まり)を生成する */
function buildMonthCells(year: number, month: number): CalendarCell[] {
  const firstDay = new Date(year, month - 1, 1).getDay()
  const daysInMonth = new Date(year, month, 0).getDate()
  const cells: CalendarCell[] = []
  for (let i = 0; i < firstDay; i += 1) cells.push({ day: null, isoDate: null })
  for (let day = 1; day <= daysInMonth; day += 1) {
    const isoDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    cells.push({ day, isoDate })
  }
  while (cells.length % 7 !== 0) cells.push({ day: null, isoDate: null })
  return cells
}

interface CalendarPanelProps {
  reservations: readonly ViewingReservation[]
  /** デモ再生で追加された予約 id(アニメーション対象) */
  highlightIds: ReadonlySet<string>
}

/** 内見予約カレンダーパネル(CRM ウィンドウ内・2026 年 8 月) */
export function CalendarPanel({ reservations, highlightIds }: CalendarPanelProps) {
  const cells = buildMonthCells(CALENDAR_YEAR, CALENDAR_MONTH)
  const statusCounts: Record<ReservationStatus, number> = { 仮予約: 0, 確定: 0, 実施済: 0, キャンセル: 0 }
  for (const r of reservations) statusCounts[r.status] += 1

  return (
    <div className="p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        <p className="font-mono text-lg font-bold tracking-tight">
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

      <div className="overflow-x-auto rounded-xl border">
        <div className="min-w-[760px]">
          <div className="grid grid-cols-7 border-b bg-muted/40">
            {WEEKDAY_LABELS.map((label, i) => (
              <div
                key={label}
                className={cn(
                  "px-2 py-2 text-center text-xs font-semibold text-muted-foreground",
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
              const dayReservations = reservations.filter((r) => r.date === cell.isoDate)
              const isToday = cell.isoDate === TODAY_DATE
              return (
                <div
                  key={index}
                  className={cn(
                    "min-h-26 border-b border-r p-1.5 [&:nth-child(7n)]:border-r-0",
                    index >= cells.length - 7 && "border-b-0",
                    cell.day === null && "bg-muted/25",
                    isToday && "bg-brand-teal/[0.06]",
                  )}
                >
                  {cell.day !== null && (
                    <>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            "flex size-6 items-center justify-center rounded-full font-mono text-xs",
                            isToday ? "bg-brand-navy font-bold text-white" : "text-foreground/80",
                          )}
                        >
                          {cell.day}
                        </span>
                        {isToday && <span className="text-[10px] font-bold text-brand-navy">今日</span>}
                      </div>
                      <ul className="mt-1 space-y-1">
                        {dayReservations.map((r) => (
                          <li key={r.id} className="group/chip relative">
                            <span
                              className={cn(
                                "block truncate rounded-md border px-1.5 py-1 text-[11px] leading-4",
                                STATUS_CHIP_CLASS[r.status],
                                highlightIds.has(r.id) && "demo-enter demo-flash ring-2 ring-brand-teal-strong/60",
                              )}
                            >
                              <span className="font-mono font-medium">{r.time}</span> {r.propertyName} {r.roomNo}
                            </span>
                            {/* ホバー詳細ツールチップ */}
                            <span
                              role="tooltip"
                              className="pointer-events-none absolute bottom-full left-0 z-20 mb-1.5 hidden w-max max-w-56 rounded-lg bg-brand-navy-deep px-3 py-2 text-[11px] leading-relaxed text-white shadow-xl group-hover/chip:block"
                            >
                              <span className="font-bold">
                                {r.propertyName} {r.roomNo} 号室
                              </span>
                              <br />
                              {CALENDAR_MONTH}/{Number(r.date.slice(-2))} {r.time} 内見({r.status})
                              {r.refNo !== undefined && (
                                <>
                                  <br />
                                  受付番号: <span className="font-mono">{r.refNo}</span>
                                </>
                              )}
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
        ※ 受付番号付きの予約(例: R20260810-00001240)は AI 経由の自動登録です。チップにカーソルを合わせると詳細が見られます。
      </p>
    </div>
  )
}
