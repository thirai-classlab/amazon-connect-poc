/** ドメイン型定義 — Phase 2 では Salesforce オブジェクトの API レスポンス型に置き換える */

export type RoomStatus = "空室" | "入居中"

/** 部屋(Phase 2: Room__c) */
export interface Room {
  roomNo: string
  layout: string
  status: RoomStatus
  /** 賃料(円) */
  rent: number
  /** 共益費(円) */
  commonFee: number
  /** 入居可能日(YYYY-MM-DD)。null = 未設定 */
  availableFrom: string | null
  /**
   * 部屋(Unit)の Salesforce レコード Id(18 桁)。資料表示ページ /u/:unitId の照合キー。
   * SF レコード Id は PII ではない。スナップショット(実データ)にのみ存在し、モックには無いため optional。
   */
  unitId?: string
  /** この部屋に紐づく資料の有無(URL は出さず有無のみ)。無い/モックでは省略される */
  documents?: PropertyDocument[]
}

export type RuleCategory = "ゴミ出し" | "ペット" | "設備" | "手続き"

/** 物件ルール(Phase 2: PropertyRule__c) */
export interface PropertyRule {
  category: RuleCategory
  title: string
  body: string
}

export type DocumentKind = "マイソク" | "室内写真" | "VR内見"

/** 物件資料(Phase 2: ContentDocumentLink 等) */
export interface PropertyDocument {
  kind: DocumentKind
  label: string
}

/** 物件(Phase 2: Property__c) */
export interface Property {
  id: string
  name: string
  address: string
  station: string
  totalRooms: number
  vacantRooms: number
  /** 空室賃料帯の表示用文字列 */
  rentBand: string
  rooms: Room[]
  rules: PropertyRule[]
  documents: PropertyDocument[]
  note?: string
}

export type FaqCategory = "修繕" | "家賃" | "物確・内見"

/** FAQ(Phase 2: Knowledge__kav / Amazon Q in Connect KB) */
export interface Faq {
  category: FaqCategory
  question: string
  answer: string
  aiActions: string[]
}

/** 内見予約ステータス(承認済み設計の 4 段階: 仮予約 → 確定 → 実施済 / キャンセル) */
export type ReservationStatus = "仮予約" | "確定" | "実施済" | "キャンセル"

/** 内見予約(Phase 2: ViewingReservation__c) */
export interface ViewingReservation {
  id: string
  /** 紐づく物件 id(Property.id)。物件詳細モーダルでの絞り込みに使用 */
  propertyId: string
  /** YYYY-MM-DD */
  date: string
  /** HH:mm(開始時刻。枠は 1 時間 = 30 分粒度 2 枠) */
  time: string
  propertyName: string
  roomNo: string
  status: ReservationStatus
  /** 受付番号(AI 経由の場合のみ) */
  refNo?: string
}

export type InquiryChannel = "電話" | "チャット" | "電話(仲介)"

export type InquiryStatus = "完了" | "対応中" | "転送済み"

/** 問い合わせ履歴(Phase 2: Case + ContactTraceRecord)。個人名・電話番号は保持しない */
export interface Inquiry {
  id: string
  /** YYYY-MM-DD(SF の実作成日。未設定なら空) */
  date?: string
  /** HH:mm */
  time: string
  channel: InquiryChannel
  category: string
  propertyName: string | null
  refNo: string | null
  status: InquiryStatus
  note?: string
}

/**
 * 資料メール送信ログの送信日時。API 実装により `{ date, time }`(分割)か
 * 単一文字列のいずれかで返るため両対応する。欠落時は undefined。
 */
export type EmailSentAt = { date: string; time: string } | string

/**
 * 資料メール送信ログ(Phase 2: EmailMessage / 送信ログ)。
 * `to` は API 側でマスク済み(例 `ta***@example.com`)。個人を特定する生アドレスは保持しない。
 */
export interface EmailLog {
  id: string
  /** マスク済み宛先(例 `ta***@example.com`) */
  to: string
  subject: string
  /** 資料(マイソク / 室内写真 等)への URL */
  materialUrl: string
  propertyName: string
  /** 送信日時。`{ date, time }` か文字列。無い場合は省略 */
  sentAt?: EmailSentAt
  status: string
}
