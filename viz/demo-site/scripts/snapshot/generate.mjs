// @ts-nocheck
/**
 * スナップショット生成器(案C)。
 * connect-poc org を read-only クエリ → マスク → 静的 JSON(public/data/*.json)を生成。
 * 公開フロントに SF 認証情報も公開エンドポイントも作らない。
 *
 * 実行: node scripts/snapshot/generate.mjs
 * 生成後は自動で pii-scan.mjs を通す(NG があれば非 0 終了)。
 */
import { writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { query } from "./sf-client.mjs"
import {
  PROPERTY_SOQL,
  UNIT_SOQL,
  PROPERTY_RULE_SOQL,
  FAQ_SOQL,
  RESERVATION_SOQL,
  CASE_SOQL,
  CASE_COUNT_BY_CATEGORY_SOQL,
  CASE_COUNT_BY_STATUS_SOQL,
  CASE_COUNT_BY_CHANNEL_SOQL,
} from "./queries.mjs"
import {
  buildProperties,
  buildFaqs,
  buildReservations,
  buildInquiries,
  buildSummary,
} from "./mask.mjs"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT_DIR = path.resolve(HERE, "../../public/data")

function write(name, data) {
  const file = path.join(OUT_DIR, `${name}.json`)
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, "utf8")
  const n = Array.isArray(data) ? data.length : "-"
  console.log(`  wrote ${name}.json (${n} records)`)
}

function tallyAgg(records, keyField) {
  const out = {}
  for (const r of records) out[r[keyField] ?? "不明"] = Number(r.c)
  return out
}

async function main() {
  console.log("[snapshot] querying connect-poc org (read-only)…")
  const propertyRecords = query(PROPERTY_SOQL)
  const unitRecords = query(UNIT_SOQL)
  const ruleRecords = query(PROPERTY_RULE_SOQL)
  const faqRecords = query(FAQ_SOQL)
  const reservationRecords = query(RESERVATION_SOQL)
  const caseRecords = query(CASE_SOQL)

  const properties = buildProperties(propertyRecords, unitRecords, ruleRecords)
  const faqs = buildFaqs(faqRecords)
  const reservations = buildReservations(reservationRecords)
  const inquiries = buildInquiries(caseRecords)

  const caseCounts = {
    total: query(CASE_COUNT_BY_STATUS_SOQL).reduce((n, r) => n + Number(r.c), 0),
    byCategory: tallyAgg(query(CASE_COUNT_BY_CATEGORY_SOQL), "cat"),
    byStatus: tallyAgg(query(CASE_COUNT_BY_STATUS_SOQL), "st"),
    byChannel: tallyAgg(query(CASE_COUNT_BY_CHANNEL_SOQL), "ch"),
  }
  const summary = buildSummary({ properties, reservations, faqs, caseCounts })

  console.log("[snapshot] writing JSON to public/data/…")
  write("properties", properties)
  write("faqs", faqs)
  write("reservations", reservations)
  write("inquiries", inquiries)
  write("summary", summary)
  write("_meta", {
    generatedAt: new Date().toISOString(),
    org: "connect-poc",
    method: "masked-snapshot (case C)",
    counts: {
      properties: properties.length,
      units: unitRecords.length,
      faqs: faqs.length,
      reservations: reservations.length,
      inquiries: inquiries.length,
    },
  })

  console.log("[snapshot] running PII scan…")
  execFileSync("node", [path.join(HERE, "pii-scan.mjs")], { stdio: "inherit" })
  console.log("[snapshot] done.")
}

main().catch((err) => {
  console.error("[snapshot] FAILED:", err.message)
  process.exit(1)
})
