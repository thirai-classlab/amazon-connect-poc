// @ts-nocheck
/**
 * sf CLI (connect-poc org) の薄いラッパ。
 * 認証はキャッシュ済み sf CLI に委ね、公開フロントには一切秘密を出さない(案C)。
 * すべて read-only の SOQL。書き込み・メタデータ変更は行わない。
 */
import { execFileSync } from "node:child_process"

const TARGET_ORG = "connect-poc"

/**
 * SOQL を実行し records 配列を返す。
 * sf の --json 出力は端末色コードで壊れることがあるため色を無効化して実行する。
 * @param {string} soql
 * @returns {Array<Record<string, unknown>>}
 */
export function query(soql) {
  const raw = execFileSync(
    "sf",
    ["data", "query", "--query", soql, "--target-org", TARGET_ORG, "--json"],
    {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, FORCE_COLOR: "0", SF_NO_COLOR: "1" },
    },
  )
  const parsed = JSON.parse(raw)
  if (parsed.status !== 0) {
    throw new Error(`sf data query failed: ${JSON.stringify(parsed).slice(0, 400)}`)
  }
  return parsed.result.records
}

/** リレーション参照を安全にたどる(null は undefined を返す) */
export function rel(record, path) {
  let cur = record
  for (const key of path) {
    if (cur === null || cur === undefined) return undefined
    cur = cur[key]
  }
  return cur === null ? undefined : cur
}
