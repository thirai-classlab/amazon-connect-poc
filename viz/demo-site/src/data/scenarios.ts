/**
 * 「このページで試せる AI コールセンターの機能」シナリオカードのデータ。
 * セリフ例・AI 応答例・CRM 記録例は、物件モック(properties.ts)/
 * FAQ(faqs.ts)/ 問い合わせ履歴(inquiries.ts)の実データに準拠する。
 */

/** 受付窓口の区分(broker: 仲介受付 / tenant: 入居者問い合わせ) */
export type ScenarioAudience = "broker" | "tenant"

/** CRM 記録プレビュー(問い合わせ履歴 1 行分のイメージ) */
export interface ScenarioCrmRecord {
  channel: string
  category: string
  propertyName: string | null
  refNo: string | null
  status: "完了" | "対応中" | "転送済み"
  note?: string
}

export interface Scenario {
  /** 表示番号(#1〜#9) */
  num: number
  id: string
  name: string
  tagline: string
  /** どちらの受付窓口(電話番号)で試すシナリオか */
  audience: ScenarioAudience
  /** こう話しかける */
  sayExample: string
  /** AI はこう答える */
  aiReply: string
  /** CRM にはこう残る */
  crmRecord: ScenarioCrmRecord
  /** 関連データセクションへのリンク */
  related?: { sectionId: string; label: string }
  /** チャットでは試せない場合の注記(本人特定系) */
  restrictedNote?: string
}

export const scenarios: Scenario[] = [
  {
    num: 1,
    id: "vacancy",
    name: "空室確認(物確)",
    audience: "broker",
    tagline: "物件名を言うだけで空室・賃料・入居可能日を即答",
    sayExample: "サンライズ渋谷の空室はありますか?",
    aiReply:
      "サンライズ渋谷は現在 101 号室が空室です。間取りは 1K、賃料 9.5 万円(共益費 8,000 円)で、8 月 15 日からご入居いただけます。",
    crmRecord: {
      channel: "電話(仲介)",
      category: "空室確認(物確)",
      propertyName: "サンライズ渋谷",
      refNo: null,
      status: "完了",
      note: "空室 1 室・賃料・入居可能日を即答",
    },
    related: { sectionId: "properties", label: "物件・空室一覧" },
  },
  {
    num: 2,
    id: "property-rule",
    name: "物件ルール",
    audience: "tenant",
    tagline: "ゴミ出し・ペット・設備など物件ごとのルールに回答",
    sayExample: "サンライズ渋谷のゴミ出しルールを教えて",
    aiReply:
      "サンライズ渋谷の可燃ごみは月曜・木曜の朝 8 時までに、建物東側の集積所へお出しください。粗大ごみは区の事前申込制です。",
    crmRecord: {
      channel: "電話",
      category: "FAQ(ゴミ出しルール)",
      propertyName: "サンライズ渋谷",
      refNo: null,
      status: "完了",
    },
    related: { sectionId: "properties", label: "物件カードの「この物件のルール」欄" },
  },
  {
    num: 3,
    id: "faq",
    name: "FAQ(よくある質問)",
    audience: "tenant",
    tagline: "支払日・手続きなど社内 FAQ を根拠に回答",
    sayExample: "家賃の支払日はいつですか?",
    aiReply:
      "家賃は毎月 27 日に口座振替でお支払いいただきます。27 日が休業日の場合は翌営業日のお引き落としです。",
    crmRecord: {
      channel: "チャット",
      category: "FAQ(家賃)",
      propertyName: null,
      refNo: null,
      status: "完了",
    },
    related: { sectionId: "faq", label: "AI が答えられる質問(FAQ)" },
  },
  {
    num: 4,
    id: "repair",
    name: "修繕受付",
    audience: "tenant",
    tagline: "応急処置を案内し、そのまま受付番号を発行",
    sayExample: "蛇口から水漏れしています",
    aiReply:
      "まずシンク下の止水栓を右に回して水を止めてください。修繕受付を登録しました。受付番号は C20260810-00001185 です。緊急の場合は担当者へおつなぎします。",
    crmRecord: {
      channel: "電話",
      category: "修繕受付(水漏れ)",
      propertyName: "コートヤード恵比寿",
      refNo: "C20260810-00001185",
      status: "対応中",
      note: "応急処置を案内のうえ Case 起票",
    },
    related: { sectionId: "faq", label: "FAQ「蛇口から水漏れ」の AI の動き" },
  },
  {
    num: 5,
    id: "viewing",
    name: "内見予約",
    audience: "broker",
    tagline: "空室を確認し、その場で予約とカレンダー登録",
    sayExample: "グランメゾン中目黒 501 号室を内見したいです",
    aiReply:
      "8 月 13 日 14 時にご予約をお取りしました。受付番号は R20260810-00001241 です。キーボックスの暗証番号は予約確定後にご案内します。",
    crmRecord: {
      channel: "電話",
      category: "内見予約",
      propertyName: "グランメゾン中目黒 501",
      refNo: "R20260810-00001241",
      status: "完了",
      note: "内見カレンダーにも自動反映",
    },
    related: { sectionId: "crm", label: "CRM の内見予約カレンダー" },
  },
  {
    num: 6,
    id: "documents",
    name: "資料案内",
    audience: "broker",
    tagline: "マイソク・室内写真・VR 内見の資料を案内",
    sayExample: "サンライズ渋谷のマイソクをもらえますか?",
    aiReply:
      "サンライズ渋谷 101 号室のマイソク PDF をご用意しています。チャットではリンクをそのままお送りできます。室内写真と VR 内見もございます。",
    crmRecord: {
      channel: "チャット",
      category: "資料案内(マイソク)",
      propertyName: "サンライズ渋谷",
      refNo: null,
      status: "完了",
    },
    related: { sectionId: "properties", label: "物件カードの「資料」欄" },
  },
  {
    num: 7,
    id: "escalation",
    name: "担当者転送",
    audience: "tenant",
    tagline: "緊急・複雑な用件は内容を引き継いで担当者へ",
    sayExample: "緊急です。担当の方に代わってください",
    aiReply:
      "かしこまりました。担当者へおつなぎします。ここまでのやり取りは引き継ぎ済みですので、最初からご説明いただく必要はありません。",
    crmRecord: {
      channel: "電話",
      category: "緊急対応",
      propertyName: "グランメゾン中目黒",
      refNo: null,
      status: "転送済み",
      note: "緊急度判定により担当者へ転送",
    },
    related: { sectionId: "crm", label: "CRM の問い合わせ履歴(転送済み)" },
  },
  {
    num: 8,
    id: "rent-status",
    name: "家賃照会",
    audience: "tenant",
    tagline: "本人特定済みなら個別の支払状況まで回答",
    sayExample: "今月の家賃、引き落とされていますか?",
    aiReply:
      "ご本人確認がとれています。8 月分のお家賃はお支払い済みです。ご不明点があれば担当者へおつなぎします。",
    crmRecord: {
      channel: "電話",
      category: "家賃照会",
      propertyName: null,
      refNo: null,
      status: "完了",
      note: "本人特定済み(詳細は個人情報のため非表示)",
    },
    restrictedNote:
      "登録済みのお客様のみご利用いただけます。個人情報のため、支払状況の実データはデモでは表示していません。",
  },
  {
    num: 9,
    id: "caller-id",
    name: "電話の自動本人特定",
    audience: "tenant",
    tagline: "登録済みの番号からの着信を自動で本人特定",
    sayExample: "(登録済みの電話番号から発信するだけ)",
    aiReply:
      "お電話ありがとうございます。お客様情報を確認しました。ご用件をどうぞ。— 名乗りや契約情報の確認なしで、そのまま用件に入れます。",
    crmRecord: {
      channel: "電話",
      category: "着信時 本人特定",
      propertyName: null,
      refNo: null,
      status: "完了",
      note: "電話番号はハッシュ化して照合(名前・番号は保存しない)",
    },
    restrictedNote:
      "登録済みのお客様のみ。個人情報はデモでは非表示のため、仕組みのみ紹介しています。",
  },
]
