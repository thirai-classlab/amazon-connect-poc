import type { EmailLog } from "@/types"

/**
 * 資料メール送信ログのモック(デモ用ダミー)。
 * 宛先はすべてマスク済み形式で、実在アドレスは含めない。
 * Phase 2 では公開 API(`/data/emails`)が返すマスク済み JSON 配列へ置き換える。
 */
export const emails: EmailLog[] = [
  {
    id: "m-05",
    to: "ta***@example.com",
    subject: "【サンライズ渋谷 101】お問い合わせの資料をお送りします",
    materialUrl: "https://demo.example.co.jp/materials/sunrise-shibuya-101.pdf",
    propertyName: "サンライズ渋谷 101",
    sentAt: { date: "2026-08-18", time: "16:44" },
    status: "送信済み",
  },
  {
    id: "m-04",
    to: "ke***@example.com",
    subject: "【グランメゾン中目黒】空室資料(マイソク)のご案内",
    materialUrl: "https://demo.example.co.jp/materials/grand-maison-nakameguro.pdf",
    propertyName: "グランメゾン中目黒",
    sentAt: { date: "2026-08-18", time: "15:12" },
    status: "開封",
  },
  {
    id: "m-03",
    to: "yu***@example.com",
    subject: "【コートヤード恵比寿】室内写真・間取りをお送りします",
    materialUrl: "https://demo.example.co.jp/materials/courtyard-ebisu.pdf",
    propertyName: "コートヤード恵比寿",
    sentAt: { date: "2026-08-18", time: "13:50" },
    status: "配信済み",
  },
  {
    id: "m-02",
    to: "sa***@example.com",
    subject: "【パークサイド代々木】お問い合わせありがとうございます",
    materialUrl: "https://demo.example.co.jp/materials/parkside-yoyogi.pdf",
    propertyName: "パークサイド代々木",
    sentAt: { date: "2026-08-18", time: "11:35" },
    status: "送信済み",
  },
  {
    id: "m-01",
    to: "hi***@example.com",
    subject: "【リヴェール横浜反町】空室資料のご案内",
    materialUrl: "https://demo.example.co.jp/materials/riviere-yokohama-tammachi.pdf",
    propertyName: "リヴェール横浜反町",
    sentAt: { date: "2026-08-18", time: "09:28" },
    status: "送信失敗",
  },
]
