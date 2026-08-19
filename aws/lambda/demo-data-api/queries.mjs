// @ts-nocheck
/**
 * !!! 複製ファイル / 同期必須 !!!
 * 出典: viz/demo-site/scripts/snapshot/queries.mjs からの複製。
 * スナップショット生成器と本 Lambda は同一のホワイトリスト SOQL を使う(取得段階で PII を遮断する原則を共有する)。
 * 片方を変更したら必ずもう片方へ反映すること。
 *
 * ホワイトリスト SOQL 定義。
 *
 * 大原則: PII 列は SELECT に入れない(= 取得しない)。出力での伏せ字ではなく取得段階で遮断する。
 * 除外している主な列(意図的に SELECT しない):
 *   Property__c : EmergencyContact__c / EmergencyPhone__c / Owner__c / 法定点検系(DesignatedInspections__c 等)
 *   Unit__c     : MemoForBroker__c / KyakudukeMessage__c / KeyManagement__c / 各種初期費用の内部メモ
 *   ViewingReservation__c : VisitorName__c / VisitorPhone__c / AssignedStaff__c / Broker__c / ConnectContactId__c
 *   Case        : ContactId(Contact.Name/Phone) / Subject / Description / SmsLog__c
 *
 * URL 列(MaisokuUrl__c 等)は SF 内部 URL(認証必須=公開すると 401)のため、
 * 取得はするが「有無(boolean/件数)」だけを出力に使い、URL 文字列は一切出力しない。
 */

/** 物件: 非 PII のみ。戸数・空室数は配下 Unit__c から算出するためここでは集計項目を取らない */
export const PROPERTY_SOQL = `
  SELECT Id, Name, Address__c, NearestStation__c, WalkMinutes__c
  FROM Property__c
  ORDER BY Name
`

/** 部屋: 募集情報の非 PII のみ。URL は有無判定にのみ使用(出力に文字列は出さない) */
export const UNIT_SOQL = `
  SELECT Id, Property__c, RoomNumber__c, Status__c, Floor__c, Layout__c,
         AreaSqm__c, Rent__c, CommonFee__c, AvailableDate__c,
         MaisokuUrl__c, ImageUrl__c, VrImageUrl__c
  FROM Unit__c
  ORDER BY Property__c, RoomNumber__c
`

/** 物件ルール: 種別・内容(いずれも非 PII) */
export const PROPERTY_RULE_SOQL = `
  SELECT Property__r.Name, Name, RuleType__c, Body__c
  FROM PropertyRule__c
  ORDER BY Property__r.Name
`

/** FAQ: 公開中のみ。氏名等は元来持たない */
export const FAQ_SOQL = `
  SELECT Category__c, Question__c, Answer__c, Audience__c
  FROM Faq__c
  WHERE IsPublished__c = true
  ORDER BY Category__c
`

/** 内見予約: 来訪者名/連絡先・担当・仲介・ConnectContactId は SELECT しない */
export const RESERVATION_SOQL = `
  SELECT Id, ReservedAt__c, EndAt__c, Status__c, Channel__c,
         Unit__r.RoomNumber__c, Unit__r.Property__r.Name,
         Case__r.ReceiptNumber__c
  FROM ViewingReservation__c
  ORDER BY ReservedAt__c
`

/** 問い合わせ(Case): Contact/Subject/Description/SmsLog は SELECT しない。最新順に限定 */
export const CASE_SOQL = `
  SELECT Id, CreatedDate, Channel__c, Status, EscalatedToHuman__c,
         ReceiptNumber__c, RecordType.Name, Unit__r.Property__r.Name
  FROM Case
  ORDER BY CreatedDate DESC
  LIMIT 12
`

/**
 * 送信メールログ: デモの「メールボックス」表示用。最新 50 件に限定。
 * To__c(送信先メール)は PII だが、メールボックス表示に不可欠なため SELECT する。
 * 生アドレスは公開せず、出力段階(mask.mjs buildEmails)で必ずマスクする(ローカル部先頭2文字 + ***@ドメイン)。
 * MaterialUrl__c は Vercel 公開資料ページ(認証不要)のため出力可(SF 内部 URL とは異なる)。
 */
export const EMAIL_LOG_SOQL = `
  SELECT Name, To__c, Subject__c, MaterialUrl__c, PropertyName__c, SentAt__c, Status__c
  FROM EmailLog__c
  ORDER BY SentAt__c DESC
  LIMIT 50
`

/** 集計(行レベル PII ゼロ・COUNT のみ) */
export const CASE_COUNT_BY_CATEGORY_SOQL = `
  SELECT RecordType.Name cat, COUNT(Id) c FROM Case GROUP BY RecordType.Name
`
export const CASE_COUNT_BY_STATUS_SOQL = `
  SELECT Status st, COUNT(Id) c FROM Case GROUP BY Status
`
export const CASE_COUNT_BY_CHANNEL_SOQL = `
  SELECT Channel__c ch, COUNT(Id) c FROM Case GROUP BY Channel__c
`
