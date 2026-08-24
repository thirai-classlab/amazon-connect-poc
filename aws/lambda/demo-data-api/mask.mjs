// @ts-nocheck
/**
 * !!! 複製ファイル / 同期必須 !!!
 * 出典: viz/demo-site/scripts/snapshot/mask.mjs からの複製。
 * 唯一の差分は import 元(スナップショット側は "./sf-client.mjs"、Lambda 側は "./rel.mjs")。
 * マスクロジックはスナップショットと完全一致させること(公開データのマスクが一意になる前提)。
 * 片方を変更したら必ずもう片方へ反映すること。
 *
 * SF レコード → 公開フロント型への整形(マスク)。
 * 出力は viz/demo-site/src/types.ts の各型のキーのみを持つ(余剰キー=PII 混入の兆候)。
 */
import { rel } from "./rel.mjs"

/**
 * 物件名 → 既存フロント slug(= property-images.ts / room-images.ts のキー体系)。
 * 画像は Phase 1 では既存モック画像を継続利用するため、id は slug のまま保つ必要がある。
 */
const PROPERTY_SLUGS = {
  "サンライズ渋谷": "p-sunrise-shibuya",
  "グランメゾン中目黒": "p-grandmaison-nakameguro",
  "コートヤード恵比寿": "p-courtyard-ebisu",
  "パークサイド代々木": "p-parkside-yoyogi",
  "ヴェルデ武蔵小杉": "p-verde-musashikosugi",
  "ステラコート浅草": "p-stella-asakusa",
  "リヴェール横浜反町": "p-riviere-yokohama-tammachi",
  "メゾン・ド・ソレイユ": "p-maison-de-soleil",
}

/** 未知物件は名前ハッシュから決定的 slug を生成(既存画像は無いが型は保つ) */
export function slugForProperty(name) {
  if (name && PROPERTY_SLUGS[name]) return PROPERTY_SLUGS[name]
  let h = 0
  for (const ch of String(name ?? "")) h = (h * 31 + ch.codePointAt(0)) >>> 0
  return `p-x${h.toString(36)}`
}

/** ISO(UTC) → JST の {date:"YYYY-MM-DD", time:"HH:mm"} */
export function toJst(iso) {
  if (!iso) return { date: null, time: null }
  // sv-SE ロケールは "YYYY-MM-DD HH:mm:ss" を返す
  const s = new Date(iso).toLocaleString("sv-SE", { timeZone: "Asia/Tokyo" })
  const [date, clock] = s.split(" ")
  return { date, time: clock.slice(0, 5) }
}

/**
 * 自由記述フィールドから電話番号らしき文字列を除去する。
 * ルール本文等に公的窓口番号(例: 区の粗大ゴミ受付センター)が含まれることがあり、
 * 個人 PII ではないが公開ゲート(pii-scan)を確実に通すため保守的に伏せる。
 */
export function redactText(text) {
  if (!text) return text
  return String(text)
    .replace(/0\d{1,3}-\d{2,4}-\d{3,4}/g, "[電話番号省略]")
    .replace(/0\d{9,10}(?!\d)/g, "[電話番号省略]")
    .replace(/\+\d{7,}/g, "[電話番号省略]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[メール省略]")
}

/** Unit.Status__c → RoomStatus("空室"|"入居中")。空室以外はすべて入居中に丸める(型は 2 値) */
function toRoomStatus(status) {
  return status === "空室" ? "空室" : "入居中"
}

/**
 * 1 部屋(Unit)の資料 URL 列の「有無」からラベル配列を合成する。
 * 実 URL は SF 内部(認証必須=公開すると 401)のため一切出力せず、種別と表示ラベルのみを返す。
 */
function roomDocuments(u) {
  const docs = []
  if (u.MaisokuUrl__c) docs.push({ kind: "マイソク", label: "募集図面(マイソク)" })
  if (u.ImageUrl__c) docs.push({ kind: "室内写真", label: "室内写真" })
  if (u.VrImageUrl__c) docs.push({ kind: "VR内見", label: "VR内見(360°)" })
  return docs
}

/** 95000 → "9.5万円" */
function man(amount) {
  const v = Math.round((amount / 10000) * 10) / 10
  return `${v.toLocaleString("ja-JP", { maximumFractionDigits: 1 })}万円`
}

/** 空室賃料から表示帯を作る(例 "9.5万円" / "16.8〜26万円") */
function rentBand(vacant) {
  const rents = vacant.map((r) => r.rent).filter((n) => typeof n === "number")
  if (rents.length === 0) return "—"
  const lo = Math.min(...rents)
  const hi = Math.max(...rents)
  return lo === hi ? man(lo) : `${man(lo).replace("万円", "")}〜${man(hi)}`
}

/** PropertyRule.RuleType__c → RuleCategory("ゴミ出し"|"ペット"|"設備"|"手続き") */
function toRuleCategory(ruleType) {
  switch (ruleType) {
    case "ゴミ出し":
      return "ゴミ出し"
    case "ペット":
      return "ペット"
    case "設備マニュアル":
    case "駐車場":
      return "設備"
    case "手続き案内":
    default:
      return "手続き"
  }
}

/**
 * 物件 + 配下部屋 + ルール → Property[]。
 * @param {Array} propertyRecords
 * @param {Array} unitRecords
 * @param {Array} ruleRecords
 */
export function buildProperties(propertyRecords, unitRecords, ruleRecords) {
  const unitsByProp = new Map()
  for (const u of unitRecords) {
    const list = unitsByProp.get(u.Property__c) ?? []
    list.push(u)
    unitsByProp.set(u.Property__c, list)
  }
  const rulesByName = new Map()
  for (const r of ruleRecords) {
    const pname = rel(r, ["Property__r", "Name"])
    if (!pname) continue
    const list = rulesByName.get(pname) ?? []
    list.push(r)
    rulesByName.set(pname, list)
  }

  return propertyRecords.map((p) => {
    const id = slugForProperty(p.Name)
    const rawUnits = unitsByProp.get(p.Id) ?? []
    const rooms = rawUnits.map((u) => ({
      // unitId = Unit の SF レコード Id(18 桁)。資料表示ページ /u/:unitId の照合キー(PII ではない)
      unitId: u.Id,
      roomNo: u.RoomNumber__c,
      layout: u.Layout__c ?? "",
      status: toRoomStatus(u.Status__c),
      rent: u.Rent__c ?? 0,
      commonFee: u.CommonFee__c ?? 0,
      availableFrom: u.AvailableDate__c ?? null,
      // 部屋別の資料有無(URL は出さず種別ラベルのみ)
      documents: roomDocuments(u),
    }))
    const vacant = rooms.filter((r) => r.status === "空室")

    const rules = (rulesByName.get(p.Name) ?? []).map((r) => ({
      category: toRuleCategory(r.RuleType__c),
      title: redactText(r.Name ?? ""),
      body: redactText(r.Body__c ?? ""),
    }))

    // 資料: URL 文字列は出さず、有無/件数からラベルだけを合成する
    const maisokuCount = rawUnits.filter((u) => Boolean(u.MaisokuUrl__c)).length
    const imageCount = rawUnits.filter((u) => Boolean(u.ImageUrl__c)).length
    const vrCount = rawUnits.filter((u) => Boolean(u.VrImageUrl__c)).length
    const documents = []
    if (maisokuCount > 0) documents.push({ kind: "マイソク", label: `マイソク PDF(${maisokuCount}室)` })
    if (imageCount > 0) documents.push({ kind: "室内写真", label: `室内写真 ${imageCount} 枚` })
    if (vrCount > 0) documents.push({ kind: "VR内見", label: "VR 内見(360°)" })

    const station =
      p.NearestStation__c && p.WalkMinutes__c != null
        ? `${p.NearestStation__c}(徒歩${p.WalkMinutes__c}分)`
        : (p.NearestStation__c ?? "")

    return {
      id,
      name: p.Name,
      address: p.Address__c ?? "",
      station,
      totalRooms: rooms.length,
      vacantRooms: vacant.length,
      rentBand: rentBand(vacant),
      rooms,
      rules,
      documents,
    }
  })
}

/** FAQ カテゴリ別の AI アクション定型文(SF に該当項目が無いため種別から合成) */
const AI_ACTIONS = {
  修繕: [
    "応急処置(止水栓の場所と閉め方)を案内",
    "修繕受付を登録し受付番号を発行(CRM に自動起票)",
    "緊急度が高い場合は担当者・24時間窓口へ転送",
  ],
  家賃: [
    "支払日・支払方法を回答",
    "本人特定済みの場合は個別の支払状況も照会可能(個人情報のためデモ非表示)",
  ],
  "物確・内見": [
    "空室状況を即時照会(物件データを参照)",
    "内見予約を登録し受付番号を発行",
    "キーボックスの暗証番号は予約確定後に案内",
  ],
}

/** Faq__c(公開) → Faq[]。Audience__c は型に無いため出力しない */
export function buildFaqs(faqRecords) {
  return faqRecords.map((f) => ({
    category: f.Category__c,
    question: redactText(f.Question__c ?? ""),
    answer: redactText(f.Answer__c ?? ""),
    aiActions: AI_ACTIONS[f.Category__c] ?? ["FAQ の回答文に基づき回答"],
  }))
}

/** ViewingReservation__c → ViewingReservation[](来訪者 PII は取得も出力もしない) */
export function buildReservations(reservationRecords) {
  return reservationRecords.map((v) => {
    const { date, time } = toJst(v.ReservedAt__c)
    const propertyName = rel(v, ["Unit__r", "Property__r", "Name"]) ?? ""
    const receipt = rel(v, ["Case__r", "ReceiptNumber__c"])
    const base = {
      id: v.Id,
      propertyId: slugForProperty(propertyName),
      date: date ?? "",
      time: time ?? "",
      propertyName,
      roomNo: rel(v, ["Unit__r", "RoomNumber__c"]) ?? "",
      status: v.Status__c,
    }
    // refNo は任意項目。値があるときだけ付与する(型の optional に合わせる)
    return receipt ? { ...base, refNo: receipt } : base
  })
}

/** Case Status(標準) → InquiryStatus */
function toInquiryStatus(status, escalated) {
  if (escalated === true) return "転送済み"
  if (status === "Closed") return "完了"
  return "対応中"
}

/** Case Channel__c + RecordType → InquiryChannel。物確・内見の電話は仲介として表現 */
function toInquiryChannel(channel, category) {
  if (channel === "チャット") return "チャット"
  if (channel === "電話") return category === "物確・内見" ? "電話(仲介)" : "電話"
  // その他 / null は電話(既定)に丸める
  return "電話"
}

/** カテゴリ+状態からの汎用 note(Subject/Description は使わない) */
function noteFor(category, status) {
  const done = status === "完了"
  switch (category) {
    case "修繕":
      return done ? "応急処置を案内のうえ Case 起票・対応完了" : "応急処置を案内のうえ Case 起票"
    case "家賃":
      return "本人特定のうえ支払状況を案内(詳細は個人情報のため非表示)"
    case "物確・内見":
      return "空室状況・賃料・入居可能日を即答"
    case "更新・解約":
      return "更新/解約の手続き案内を実施"
    case "鍵・入退室":
      return "鍵・入退室に関する案内を実施"
    case "クレーム":
      return done ? "内容を記録し対応完了" : "内容を記録し担当へ連携"
    default:
      return done ? "受付・回答を完了" : "内容を受付し対応中"
  }
}

/** Case → Inquiry[]。氏名・電話・件名・本文・SMS 履歴は取得も出力もしない */
export function buildInquiries(caseRecords) {
  return caseRecords.map((c) => {
    const { date, time } = toJst(c.CreatedDate)
    const category = rel(c, ["RecordType", "Name"]) ?? "その他"
    const status = toInquiryStatus(c.Status, c.EscalatedToHuman__c)
    return {
      id: c.Id,
      date: date ?? "",
      time: time ?? "",
      channel: toInquiryChannel(c.Channel__c, category),
      category,
      propertyName: rel(c, ["Unit__r", "Property__r", "Name"]) ?? null,
      refNo: c.ReceiptNumber__c ?? null,
      status,
      note: noteFor(category, status),
    }
  })
}

/**
 * メールアドレスをマスクする: ローカル部の先頭 2 文字 + "***@" + ドメイン。
 * 例: "okyakusama@example.com" → "ok***@example.com" / "a@example.com" → "a***@example.com"。
 * @ が無い・空値は生アドレスを出さず保守的に伏せる。
 */
export function maskEmail(email) {
  if (!email) return null
  const s = String(email)
  const at = s.indexOf("@")
  if (at === -1) return "***"
  const local = s.slice(0, at)
  const domain = s.slice(at + 1)
  return `${local.slice(0, 2)}***@${domain}`
}

/**
 * EmailLog__c → 公開メールボックス表示型。To は必ずマスクして生アドレスを出さない。
 * MaterialUrl__c は Vercel 公開資料ページ(認証不要)のためそのまま出力する。
 * @param {Array} records
 */
export function buildEmails(records) {
  return records.map((r) => {
    const { date, time } = toJst(r.SentAt__c)
    return {
      id: r.Name,
      to: maskEmail(r.To__c),
      subject: r.Subject__c ?? "",
      materialUrl: r.MaterialUrl__c ?? null,
      propertyName: r.PropertyName__c ?? null,
      sentAt: { date: date ?? "", time: time ?? "" },
      status: r.Status__c ?? null,
    }
  })
}

/** 集計 JSON を作る(行レベル PII ゼロ) */
export function buildSummary({ properties, reservations, faqs, caseCounts }) {
  const totalUnits = properties.reduce((n, p) => n + p.totalRooms, 0)
  const vacantUnits = properties.reduce((n, p) => n + p.vacantRooms, 0)

  const tally = (arr, key) => {
    const out = {}
    for (const x of arr) {
      const k = x[key] ?? "不明"
      out[k] = (out[k] ?? 0) + 1
    }
    return out
  }

  return {
    properties: { total: properties.length, totalUnits, vacantUnits },
    reservations: {
      total: reservations.length,
      byStatus: tally(reservations, "status"),
    },
    faqs: { total: faqs.length },
    inquiries: caseCounts, // { total, byCategory, byStatus, byChannel }
  }
}
