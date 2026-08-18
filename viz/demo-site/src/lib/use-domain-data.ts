/**
 * ドメインデータ hook。
 *
 * useState(モック)で初期化するため初回描画は即モック(スピナー不要)。
 * VITE_DATA_MODE=live(既定)のとき useEffect で live 解決時のみ setState する(additive)。
 * 取得失敗時は repository が fallback(モック)を返すため、フォールバックが自動成立する。
 * VITE_DATA_MODE=mock のときは live 試行を一切行わず、現状挙動と完全一致する。
 */
import { useEffect, useState } from "react"
import type { Faq, Inquiry, Property, ViewingReservation } from "@/types"
import { faqs as mockFaqs } from "@/data/faqs"
import { inquiries as mockInquiries } from "@/data/inquiries"
import { properties as mockProperties } from "@/data/properties"
import { reservations as mockReservations } from "@/data/reservations"
import { fetchFaqs, fetchInquiries, fetchProperties, fetchReservations } from "@/lib/repository"

const DATA_MODE = import.meta.env.VITE_DATA_MODE ?? "live"

function useDomainData<T>(
  mock: readonly T[],
  fetcher: () => Promise<readonly T[]>,
): readonly T[] {
  const [data, setData] = useState<readonly T[]>(mock)

  useEffect(() => {
    if (DATA_MODE === "mock") return
    let active = true
    void fetcher().then((live) => {
      if (active) setData(live)
    })
    return () => {
      active = false
    }
  }, [fetcher])

  return data
}

export function useProperties(): readonly Property[] {
  return useDomainData(mockProperties, fetchProperties)
}

export function useFaqs(): readonly Faq[] {
  return useDomainData(mockFaqs, fetchFaqs)
}

export function useReservations(): readonly ViewingReservation[] {
  return useDomainData(mockReservations, fetchReservations)
}

export function useInquiries(): readonly Inquiry[] {
  return useDomainData(mockInquiries, fetchInquiries)
}
