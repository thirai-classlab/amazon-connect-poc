import type { Inquiry } from "@/types"

/**
 * 本日(2026-08-10)の問い合わせ履歴モック。
 * 個人名・電話番号は保持しない設計(ハッシュ化した連絡先キーで照合)をモックでも徹底。
 * チャネルは「電話(入居者)/ チャット / 電話(仲介)」の 3 系統。
 *
 * Phase 2 では Case + ContactTraceRecord の当日クエリ(30 秒ポーリング)に置き換える。
 */
export const inquiries: Inquiry[] = [
  {
    id: "q-08",
    time: "16:42",
    channel: "チャット",
    category: "内見予約",
    propertyName: "サンライズ渋谷 101",
    refNo: "R20260810-00001240",
    status: "完了",
    note: "8/12 11:00 の内見を登録",
  },
  {
    id: "q-07",
    time: "15:58",
    channel: "電話(仲介)",
    category: "空室確認(物確)",
    propertyName: "グランメゾン中目黒",
    refNo: null,
    status: "完了",
    note: "空室 3 室・賃料・入居可能日を即答",
  },
  {
    id: "q-06",
    time: "15:10",
    channel: "電話",
    category: "修繕受付(水漏れ)",
    propertyName: "コートヤード恵比寿",
    refNo: "C20260810-00001185",
    status: "対応中",
    note: "応急処置を案内のうえ Case 起票",
  },
  {
    id: "q-05",
    time: "13:47",
    channel: "チャット",
    category: "空室照会",
    propertyName: "パークサイド代々木",
    refNo: null,
    status: "完了",
  },
  {
    id: "q-04",
    time: "11:32",
    channel: "電話(仲介)",
    category: "空室確認(物確)",
    propertyName: "リヴェール横浜反町",
    refNo: null,
    status: "完了",
    note: "物件名のみで空室 2 室を即答",
  },
  {
    id: "q-03",
    time: "10:15",
    channel: "電話",
    category: "FAQ(ゴミ出しルール)",
    propertyName: "サンライズ渋谷",
    refNo: null,
    status: "完了",
  },
  {
    id: "q-02",
    time: "09:26",
    channel: "電話",
    category: "緊急対応",
    propertyName: "グランメゾン中目黒",
    refNo: null,
    status: "転送済み",
    note: "緊急度判定により担当者へ転送",
  },
  {
    id: "q-01",
    time: "09:02",
    channel: "電話",
    category: "家賃照会",
    propertyName: null,
    refNo: null,
    status: "完了",
    note: "本人特定済み(詳細は個人情報のため非表示)",
  },
]
