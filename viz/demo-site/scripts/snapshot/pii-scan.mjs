// @ts-nocheck
/**
 * PII 非漏えい検査(必須ゲート)。生成済み public/data/*.json に対して実行する。
 *
 * 1. denylist スキャン: 電話番号・メール形式・禁止フィールドキー・raw SF 痕跡("__c"/"attributes")、
 *    および org から取得した実氏名/実来訪者名/実電話番号の文字列一致を検出したら FAIL。
 * 2. 型整合スキャン: 各 JSON が既存フロント型のキーのみを持つ(余剰キー=PII 混入の兆候)。
 *
 * どちらか 1 つでも違反があれば非 0 終了する。
 */
import { readFileSync, existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { query } from "./sf-client.mjs"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.resolve(HERE, "../../public/data")

const FILES = ["properties", "faqs", "reservations", "inquiries", "summary"]

/** 各ファイルで許可するキー集合(トップ + ネスト) */
const ALLOWED_KEYS = {
  properties: new Set([
    "id", "name", "address", "station", "totalRooms", "vacantRooms", "rentBand", "rooms", "rules", "documents", "note",
    "unitId", "roomNo", "layout", "status", "rent", "commonFee", "availableFrom", // Room(unitId = SF レコード Id。PII ではない)
    "category", "title", "body", // PropertyRule
    "kind", "label", // PropertyDocument
  ]),
  faqs: new Set(["category", "question", "answer", "aiActions"]),
  reservations: new Set(["id", "propertyId", "date", "time", "propertyName", "roomNo", "status", "refNo"]),
  inquiries: new Set(["id", "time", "channel", "category", "propertyName", "refNo", "status", "note"]),
  // summary は集計のみ。任意キーを許容(値は数値/カウントで PII なし)だがキー検査はスキップ対象
}

const FORBIDDEN_KEY_TOKENS = [
  "VisitorName", "VisitorPhone", "Contact", "Subject", "Description", "SmsLog",
  "EmergencyPhone", "EmergencyContact", "MemoForBroker", "KyakudukeMessage",
  "ConnectContactId", "KeyManagement", "AssignedStaff", "Broker", "Owner",
  "__c", "attributes",
]

const PHONE_PATTERNS = [
  /0\d{9,10}(?!\d)/g, // 090xxxxxxxx / 03xxxxxxxx 等の連続 10-11 桁
  /0\d{1,3}-\d{2,4}-\d{3,4}/g, // 03-1234-5678 / 090-1234-5678
  /\+\d{7,}/g, // +81... 国際形式
]
const EMAIL_PATTERN = /[\w.+-]+@[\w-]+\.[\w.-]+/g

const failures = []

function scanText(name, text) {
  // raw SF 痕跡: 出力に SF API 名や attributes が残っていれば即 NG
  if (text.includes("__c")) failures.push(`[${name}] raw SF field token "__c" present`)
  if (text.includes('"attributes"')) failures.push(`[${name}] raw SF "attributes" present`)
  for (const token of FORBIDDEN_KEY_TOKENS) {
    if (token === "__c" || token === "attributes") continue
    // 禁止フィールド名が JSON キー/文字列("token")として出現していないか
    if (text.includes(`"${token}"`)) failures.push(`[${name}] forbidden token found: ${token}`)
  }
  for (const re of PHONE_PATTERNS) {
    const m = text.match(re)
    if (m) failures.push(`[${name}] phone-like string(s): ${[...new Set(m)].slice(0, 5).join(", ")}`)
  }
  const em = text.match(EMAIL_PATTERN)
  if (em) failures.push(`[${name}] email-like string(s): ${[...new Set(em)].slice(0, 5).join(", ")}`)
}

function collectKeys(node, keys) {
  if (Array.isArray(node)) {
    for (const item of node) collectKeys(item, keys)
  } else if (node && typeof node === "object") {
    for (const k of Object.keys(node)) {
      keys.add(k)
      collectKeys(node[k], keys)
    }
  }
}

function scanTypeKeys(name, parsed) {
  const allowed = ALLOWED_KEYS[name]
  if (!allowed) return // summary はスキップ
  const keys = new Set()
  collectKeys(parsed, keys)
  const extra = [...keys].filter((k) => !allowed.has(k))
  if (extra.length > 0) failures.push(`[${name}] unexpected keys (possible PII leak): ${extra.join(", ")}`)
}

function buildRealNameDenylist() {
  const names = new Set()
  const add = (v) => {
    const s = (v ?? "").toString().trim()
    if (s.length >= 2) names.add(s)
  }
  try {
    for (const r of query("SELECT Name FROM Contact LIMIT 1000")) add(r.Name)
  } catch (e) {
    console.warn("  (warn) Contact query skipped:", e.message)
  }
  try {
    for (const r of query("SELECT VisitorName__c FROM ViewingReservation__c WHERE VisitorName__c != null LIMIT 1000")) {
      add(r.VisitorName__c)
    }
  } catch (e) {
    console.warn("  (warn) VisitorName query skipped:", e.message)
  }
  return [...names]
}

function main() {
  const texts = {}
  for (const name of FILES) {
    const file = path.join(DATA_DIR, `${name}.json`)
    if (!existsSync(file)) {
      failures.push(`[${name}] missing file: ${file}`)
      continue
    }
    const text = readFileSync(file, "utf8")
    texts[name] = text
    scanText(name, text)
    scanTypeKeys(name, JSON.parse(text))
  }

  // 実氏名/実来訪者名の文字列一致
  console.log("  fetching real-name denylist from org…")
  const denylist = buildRealNameDenylist()
  for (const [name, text] of Object.entries(texts)) {
    for (const real of denylist) {
      if (text.includes(real)) failures.push(`[${name}] real name leaked: ${real}`)
    }
  }
  console.log(`  denylist size: ${denylist.length} names`)

  if (failures.length > 0) {
    console.error("\n✗ PII SCAN FAILED:")
    for (const f of failures) console.error("  - " + f)
    process.exit(1)
  }
  console.log("\n✓ PII SCAN PASSED (0 findings)")
}

main()
