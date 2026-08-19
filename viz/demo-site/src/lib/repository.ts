/**
 * ドメインデータ取得層(ライブ API 方式)。
 *
 * VITE_API_BASE が設定されているときは公開 API(`${VITE_API_BASE}/data/<domain>`)を
 * 完全ノーキャッシュ(cache: "no-store")で fetch する。未設定時は開発時の従来挙動を維持し、
 * 同一オリジンの静的 JSON(`/data/<domain>.json`)へフォールバックする。
 * 失敗・不正時は必ず既存モック配列へフォールバックする。
 * 公開フロントに SF 認証情報を出さず、マスク済み JSON 配列のみを扱う。
 */
import type { EmailLog, Faq, Inquiry, Property, ViewingReservation } from "@/types"
import { emails as mockEmails } from "@/data/emails"
import { faqs as mockFaqs } from "@/data/faqs"
import { inquiries as mockInquiries } from "@/data/inquiries"
import { properties as mockProperties } from "@/data/properties"
import { reservations as mockReservations } from "@/data/reservations"

const API_BASE = import.meta.env.VITE_API_BASE

/**
 * ドメイン名から取得 URL を決める。
 * VITE_API_BASE 設定時は API エンドポイント(`${API_BASE}/data/<name>`、拡張子なし)、
 * 未設定時は従来の静的 JSON(`/data/<name>.json`)を返す。
 */
function domainUrl(name: string): string {
  if (API_BASE) return `${API_BASE}/data/${name}`
  return `/data/${name}.json`
}

/**
 * 取得先(API / 静的 JSON)から配列を返す。以下のいずれでも fallback(モック)を返す:
 * ネットワーク例外 / 非 2xx / 配列でない / 空配列。
 */
async function fetchDomain<T>(name: string, fallback: readonly T[]): Promise<readonly T[]> {
  try {
    const res = await fetch(domainUrl(name), { cache: "no-store" })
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

export function fetchEmails(): Promise<readonly EmailLog[]> {
  return fetchDomain<EmailLog>("emails", mockEmails)
}
