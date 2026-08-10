import type { Inquiry, ViewingReservation } from "@/types"

/**
 * 「▶ デモを再生」用の擬似ライブイベント台本。
 * 再生すると一定間隔で問い合わせが履歴の先頭に追加され、
 * 内見予約イベントはカレンダーにもチップが同時出現する。
 * 実運用では実際の問い合わせがリアルタイムに記録される部分のモック演出。
 */
export interface DemoEvent {
  /** 直前のイベントからの遅延(ms) */
  delayMs: number
  inquiry: Inquiry
  /** 内見予約イベントの場合のみ: カレンダーへ同時追加する予約 */
  reservation?: ViewingReservation
}

export const DEMO_EVENTS: readonly DemoEvent[] = [
  {
    delayMs: 1200,
    inquiry: {
      id: "demo-1",
      time: "たった今",
      channel: "チャット",
      category: "空室照会",
      propertyName: "サンライズ渋谷",
      refNo: null,
      status: "完了",
      note: "空室 1 室(101・9.5 万円)を即答",
    },
  },
  {
    delayMs: 3200,
    inquiry: {
      id: "demo-2",
      time: "たった今",
      channel: "電話",
      category: "内見予約",
      propertyName: "グランメゾン中目黒 501",
      refNo: "R20260810-00001241",
      status: "完了",
      note: "8/13 14:00 の内見を仮予約で登録 → カレンダーにも反映",
    },
    reservation: {
      id: "demo-v-1",
      propertyId: "p-grandmaison-nakameguro",
      date: "2026-08-13",
      time: "14:00",
      propertyName: "グランメゾン中目黒",
      roomNo: "501",
      status: "仮予約",
      refNo: "R20260810-00001241",
    },
  },
  {
    delayMs: 3200,
    inquiry: {
      id: "demo-3",
      time: "たった今",
      channel: "電話",
      category: "修繕受付(給湯器)",
      propertyName: "ステラコート浅草",
      refNo: "C20260810-00001186",
      status: "対応中",
      note: "応急処置を案内のうえ受付を起票",
    },
  },
  {
    delayMs: 3200,
    inquiry: {
      id: "demo-4",
      time: "たった今",
      channel: "電話(仲介)",
      category: "空室確認(物確)",
      propertyName: "ヴェルデ武蔵小杉",
      refNo: null,
      status: "完了",
      note: "空室 2 室・賃料・入居可能日を即答",
    },
  },
]
