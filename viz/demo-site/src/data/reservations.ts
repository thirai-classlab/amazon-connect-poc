import type { ViewingReservation } from "@/types"

/**
 * 実行時の現在日付(JST)。SPA なので module 評価時に一度だけ算出し、
 * リロードで更新される。`sv-SE` ロケールは `YYYY-MM-DD` 形式を返す。
 */
const TODAY_ISO_JST = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" })

/** カレンダー表示の基準年(今年・JST) */
export const CALENDAR_YEAR = Number(TODAY_ISO_JST.slice(0, 4))
/** カレンダー表示の基準月(今月・1-12・JST) */
export const CALENDAR_MONTH = Number(TODAY_ISO_JST.slice(5, 7))
/** 「今日」(YYYY-MM-DD・JST) */
export const TODAY_DATE = TODAY_ISO_JST

/**
 * 内見予約モックデータ(2026 年 8 月・27 件)。
 * 全物件 2〜5 件ずつ・4 ステータス(仮予約/確定/実施済/キャンセル)混在。
 * 「今日」(8/10)より前は 実施済 or キャンセル、以降は 仮予約 / 確定 / キャンセル。
 * CRM セクションの月カレンダーと物件詳細モーダルの週表示は本配列を共有する。
 * Phase 2 では ViewingReservation__c の月次クエリに置き換える。
 */
export const reservations: ViewingReservation[] = [
  // ── サンライズ渋谷(3 件)
  {
    id: "v-13",
    propertyId: "p-sunrise-shibuya",
    date: "2026-08-05",
    time: "10:00",
    propertyName: "サンライズ渋谷",
    roomNo: "101",
    status: "実施済",
  },
  {
    id: "v-12",
    propertyId: "p-sunrise-shibuya",
    date: "2026-08-11",
    time: "15:00",
    propertyName: "サンライズ渋谷",
    roomNo: "101",
    status: "仮予約",
    refNo: "R20260810-00001243",
  },
  {
    id: "v-07",
    propertyId: "p-sunrise-shibuya",
    date: "2026-08-12",
    time: "11:00",
    propertyName: "サンライズ渋谷",
    roomNo: "101",
    status: "確定",
    refNo: "R20260810-00001240",
  },

  // ── グランメゾン中目黒(5 件・4 ステータス混在)
  {
    id: "v-01",
    propertyId: "p-grandmaison-nakameguro",
    date: "2026-08-03",
    time: "11:00",
    propertyName: "グランメゾン中目黒",
    roomNo: "201",
    status: "実施済",
  },
  {
    id: "v-16",
    propertyId: "p-grandmaison-nakameguro",
    date: "2026-08-08",
    time: "16:00",
    propertyName: "グランメゾン中目黒",
    roomNo: "501",
    status: "キャンセル",
  },
  {
    id: "v-14",
    propertyId: "p-grandmaison-nakameguro",
    date: "2026-08-12",
    time: "14:00",
    propertyName: "グランメゾン中目黒",
    roomNo: "201",
    status: "確定",
  },
  {
    id: "v-15",
    propertyId: "p-grandmaison-nakameguro",
    date: "2026-08-14",
    time: "10:30",
    propertyName: "グランメゾン中目黒",
    roomNo: "202",
    status: "仮予約",
    refNo: "R20260810-00001244",
  },
  {
    id: "v-08",
    propertyId: "p-grandmaison-nakameguro",
    date: "2026-08-15",
    time: "15:30",
    propertyName: "グランメゾン中目黒",
    roomNo: "501",
    status: "仮予約",
  },

  // ── コートヤード恵比寿(4 件)
  {
    id: "v-02",
    propertyId: "p-courtyard-ebisu",
    date: "2026-08-04",
    time: "14:00",
    propertyName: "コートヤード恵比寿",
    roomNo: "101",
    status: "実施済",
  },
  {
    id: "v-17",
    propertyId: "p-courtyard-ebisu",
    date: "2026-08-13",
    time: "15:30",
    propertyName: "コートヤード恵比寿",
    roomNo: "301",
    status: "確定",
  },
  {
    id: "v-18",
    propertyId: "p-courtyard-ebisu",
    date: "2026-08-16",
    time: "11:00",
    propertyName: "コートヤード恵比寿",
    roomNo: "101",
    status: "仮予約",
  },
  {
    id: "v-10",
    propertyId: "p-courtyard-ebisu",
    date: "2026-08-22",
    time: "13:30",
    propertyName: "コートヤード恵比寿",
    roomNo: "301",
    status: "仮予約",
    refNo: "R20260810-00001245",
  },

  // ── パークサイド代々木(3 件)
  {
    id: "v-05",
    propertyId: "p-parkside-yoyogi",
    date: "2026-08-08",
    time: "13:00",
    propertyName: "パークサイド代々木",
    roomNo: "101",
    status: "実施済",
  },
  {
    id: "v-19",
    propertyId: "p-parkside-yoyogi",
    date: "2026-08-13",
    time: "13:00",
    propertyName: "パークサイド代々木",
    roomNo: "301",
    status: "確定",
  },
  {
    id: "v-20",
    propertyId: "p-parkside-yoyogi",
    date: "2026-08-20",
    time: "16:30",
    propertyName: "パークサイド代々木",
    roomNo: "101",
    status: "仮予約",
  },

  // ── ヴェルデ武蔵小杉(4 件・4 ステータス混在)
  {
    id: "v-04",
    propertyId: "p-verde-musashikosugi",
    date: "2026-08-07",
    time: "16:00",
    propertyName: "ヴェルデ武蔵小杉",
    roomNo: "301",
    status: "実施済",
  },
  {
    id: "v-21",
    propertyId: "p-verde-musashikosugi",
    date: "2026-08-17",
    time: "14:00",
    propertyName: "ヴェルデ武蔵小杉",
    roomNo: "101",
    status: "確定",
  },
  {
    id: "v-22",
    propertyId: "p-verde-musashikosugi",
    date: "2026-08-21",
    time: "10:30",
    propertyName: "ヴェルデ武蔵小杉",
    roomNo: "301",
    status: "仮予約",
  },
  {
    id: "v-11",
    propertyId: "p-verde-musashikosugi",
    date: "2026-08-25",
    time: "17:00",
    propertyName: "ヴェルデ武蔵小杉",
    roomNo: "101",
    status: "キャンセル",
  },

  // ── ステラコート浅草(3 件)
  {
    id: "v-03",
    propertyId: "p-stella-asakusa",
    date: "2026-08-06",
    time: "10:30",
    propertyName: "ステラコート浅草",
    roomNo: "302",
    status: "キャンセル",
  },
  {
    id: "v-23",
    propertyId: "p-stella-asakusa",
    date: "2026-08-11",
    time: "13:30",
    propertyName: "ステラコート浅草",
    roomNo: "101",
    status: "確定",
  },
  {
    id: "v-24",
    propertyId: "p-stella-asakusa",
    date: "2026-08-18",
    time: "15:00",
    propertyName: "ステラコート浅草",
    roomNo: "302",
    status: "仮予約",
  },

  // ── リヴェール横浜反町(3 件)
  {
    id: "v-26",
    propertyId: "p-riviere-yokohama-tammachi",
    date: "2026-08-06",
    time: "15:00",
    propertyName: "リヴェール横浜反町",
    roomNo: "101",
    status: "実施済",
  },
  {
    id: "v-06",
    propertyId: "p-riviere-yokohama-tammachi",
    date: "2026-08-10",
    time: "14:00",
    propertyName: "リヴェール横浜反町",
    roomNo: "101",
    status: "確定",
  },
  {
    id: "v-25",
    propertyId: "p-riviere-yokohama-tammachi",
    date: "2026-08-15",
    time: "11:30",
    propertyName: "リヴェール横浜反町",
    roomNo: "303",
    status: "仮予約",
  },

  // ── メゾン・ド・ソレイユ(2 件)
  {
    id: "v-09",
    propertyId: "p-maison-de-soleil",
    date: "2026-08-19",
    time: "10:00",
    propertyName: "メゾン・ド・ソレイユ",
    roomNo: "102",
    status: "確定",
  },
  {
    id: "v-27",
    propertyId: "p-maison-de-soleil",
    date: "2026-08-24",
    time: "14:30",
    propertyName: "メゾン・ド・ソレイユ",
    roomNo: "102",
    status: "仮予約",
  },
]

/**
 * 指定物件の予約のみ(日付昇順・同日は時刻昇順)を返す純関数。
 * 引数の配列を filter するため、モック配列でも hook 経由の live 配列でも使える。
 */
export function reservationsForProperty(
  source: readonly ViewingReservation[],
  propertyId: string,
): ViewingReservation[] {
  return source
    .filter((r) => r.propertyId === propertyId)
    .toSorted((a, b) => (a.date === b.date ? a.time.localeCompare(b.time) : a.date.localeCompare(b.date)))
}
