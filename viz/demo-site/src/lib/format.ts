/** 表示フォーマット共通ユーティリティ */

/** 95000 → "95,000円" */
export function formatYen(amount: number): string {
  return `${amount.toLocaleString("ja-JP")}円`
}

/** "2026-08-15" → "2026/8/15"。null は fallback を返す */
export function formatDate(isoDate: string | null, fallback = "未設定"): string {
  if (isoDate === null) return fallback
  const [year, month, day] = isoDate.split("-").map(Number)
  return `${year}/${month}/${day}`
}

/** "2026-08-15" → "8/15〜"。null は fallback を返す */
export function formatShortDate(isoDate: string | null, fallback = "未定"): string {
  if (isoDate === null) return fallback
  const [, month, day] = isoDate.split("-").map(Number)
  return `${month}/${day}〜`
}
