import type { ViewingReservation } from "@/types"

/** カレンダー表示の基準月(2026 年 8 月) */
export const CALENDAR_YEAR = 2026
export const CALENDAR_MONTH = 8
/** デモ上の「今日」 */
export const TODAY_DATE = "2026-08-10"

/**
 * 内見予約モックデータ(2026 年 8 月・11 件)。
 * Phase 2 では ViewingReservation__c の月次クエリに置き換える。
 */
export const reservations: ViewingReservation[] = [
  { id: "v-01", date: "2026-08-03", time: "11:00", propertyName: "グランメゾン中目黒", roomNo: "201", status: "実施" },
  { id: "v-02", date: "2026-08-04", time: "14:00", propertyName: "コートヤード恵比寿", roomNo: "101", status: "実施" },
  { id: "v-03", date: "2026-08-06", time: "10:30", propertyName: "ステラコート浅草", roomNo: "302", status: "キャンセル" },
  { id: "v-04", date: "2026-08-07", time: "16:00", propertyName: "ヴェルデ武蔵小杉", roomNo: "301", status: "実施" },
  { id: "v-05", date: "2026-08-08", time: "13:00", propertyName: "パークサイド代々木", roomNo: "101", status: "実施" },
  { id: "v-06", date: "2026-08-10", time: "14:00", propertyName: "リヴェール横浜反町", roomNo: "101", status: "予約" },
  {
    id: "v-07",
    date: "2026-08-12",
    time: "11:00",
    propertyName: "サンライズ渋谷",
    roomNo: "101",
    status: "予約",
    refNo: "R20260810-00001240",
  },
  { id: "v-08", date: "2026-08-15", time: "15:30", propertyName: "グランメゾン中目黒", roomNo: "501", status: "予約" },
  { id: "v-09", date: "2026-08-19", time: "10:00", propertyName: "メゾン・ド・ソレイユ", roomNo: "102", status: "予約" },
  { id: "v-10", date: "2026-08-22", time: "13:30", propertyName: "コートヤード恵比寿", roomNo: "301", status: "予約" },
  { id: "v-11", date: "2026-08-25", time: "17:00", propertyName: "ヴェルデ武蔵小杉", roomNo: "101", status: "キャンセル" },
]
