import { faqs } from "@/data/faqs"
import { inquiries } from "@/data/inquiries"
import { properties } from "@/data/properties"
import type { Property, Room } from "@/types"

/** 空室のみを返す */
export function vacantRooms(property: Property): Room[] {
  return property.rooms.filter((room) => room.status === "空室")
}

/** 95000 → "9.5万円"(カード表示用の短縮表記) */
export function formatMan(amount: number): string {
  const man = amount / 10_000
  const rounded = Math.round(man * 10) / 10
  return `${rounded.toLocaleString("ja-JP", { maximumFractionDigits: 1 })}万円`
}

export interface SiteStats {
  propertyCount: number
  totalRooms: number
  vacantCount: number
  faqCount: number
  todayInquiries: number
}

/** ヒーロー直下の統計バー用の集計値(すべてモックデータから算出) */
export function computeSiteStats(): SiteStats {
  let totalRooms = 0
  let vacantCount = 0
  for (const property of properties) {
    totalRooms += property.totalRooms
    vacantCount += vacantRooms(property).length
  }
  return {
    propertyCount: properties.length,
    totalRooms,
    vacantCount,
    faqCount: faqs.length,
    todayInquiries: inquiries.length,
  }
}
