/**
 * ドメインデータ取得層(案C = マスク済みスナップショット方式)。
 *
 * `${VITE_API_BASE || "/data"}/<domain>.json` から同一オリジンの静的 JSON を fetch し、
 * 失敗・不正時は必ず既存モック配列へフォールバックする。
 * 公開フロントに SF 認証情報を出さず、公開 SF エンドポイントも呼ばない(静的 JSON のみ)。
 */
import type { Faq, Inquiry, Property, ViewingReservation } from "@/types"
import { faqs as mockFaqs } from "@/data/faqs"
import { inquiries as mockInquiries } from "@/data/inquiries"
import { properties as mockProperties } from "@/data/properties"
import { reservations as mockReservations } from "@/data/reservations"

const DATA_BASE = import.meta.env.VITE_API_BASE ?? "/data"

/**
 * 静的 JSON を取得して配列を返す。以下のいずれでも fallback(モック)を返す:
 * ネットワーク例外 / 非 2xx / 配列でない / 空配列。
 */
async function fetchDomain<T>(name: string, fallback: readonly T[]): Promise<readonly T[]> {
  try {
    const res = await fetch(`${DATA_BASE}/${name}.json`, { cache: "no-cache" })
    if (!res.ok) return fallback
    const data: unknown = await res.json()
    if (!Array.isArray(data) || data.length === 0) return fallback
    return data as T[]
  } catch {
    return fallback
  }
}

export function fetchProperties(): Promise<readonly Property[]> {
  return fetchDomain<Property>("properties", mockProperties)
}

export function fetchFaqs(): Promise<readonly Faq[]> {
  return fetchDomain<Faq>("faqs", mockFaqs)
}

export function fetchReservations(): Promise<readonly ViewingReservation[]> {
  return fetchDomain<ViewingReservation>("reservations", mockReservations)
}

export function fetchInquiries(): Promise<readonly Inquiry[]> {
  return fetchDomain<Inquiry>("inquiries", mockInquiries)
}
