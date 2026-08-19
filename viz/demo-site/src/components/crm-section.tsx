import { useEffect, useRef, useState } from "react"
import { MonitorCheck, Play, RotateCcw } from "lucide-react"
import { CalendarPanel } from "@/components/calendar-panel"
import { InquiryPanel } from "@/components/inquiry-panel"
import { MailboxPanel } from "@/components/mailbox-panel"
import { SectionHeading } from "@/components/section-heading"
import { Button } from "@/components/ui/button"
import { DEMO_EVENTS } from "@/data/demo-playback"
import { useInquiries, useReservations } from "@/lib/use-domain-data"
import type { Inquiry, ViewingReservation } from "@/types"

type PlaybackState = "idle" | "playing" | "done"

/** viewport 進入時に 1 回だけ自動再生する(reduced-motion 時はスキップ) */
function useAutoPlayOnEnter(
  sectionRef: React.RefObject<HTMLElement | null>,
  onEnter: () => void,
): void {
  const onEnterRef = useRef(onEnter)
  useEffect(() => {
    onEnterRef.current = onEnter
  })
  useEffect(() => {
    const el = sectionRef.current
    if (el === null || typeof IntersectionObserver === "undefined") return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            onEnterRef.current()
            observer.disconnect()
          }
        }
      },
      // セクションが viewport より縦長でも発火するよう低めの閾値にする
      { threshold: 0.15 },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [sectionRef])
}

/** CRM 画面セクション: カレンダー + 履歴をウィンドウ風フレームで包み、擬似ライブ再生を提供 */
export function CrmSection() {
  const baseInquiries = useInquiries()
  const baseReservations = useReservations()
  const [playback, setPlayback] = useState<PlaybackState>("idle")
  const [liveInquiries, setLiveInquiries] = useState<readonly Inquiry[]>([])
  const [liveReservations, setLiveReservations] = useState<readonly ViewingReservation[]>([])
  const timersRef = useRef<number[]>([])
  const sectionRef = useRef<HTMLElement | null>(null)
  const hasAutoPlayedRef = useRef(false)

  const clearTimers = () => {
    for (const timer of timersRef.current) window.clearTimeout(timer)
    timersRef.current = []
  }

  useEffect(() => clearTimers, [])

  const handlePlay = () => {
    clearTimers()
    setLiveInquiries([])
    setLiveReservations([])
    setPlayback("playing")
    let elapsed = 0
    DEMO_EVENTS.forEach((event, index) => {
      elapsed += event.delayMs
      const timer = window.setTimeout(() => {
        setLiveInquiries((prev) => [event.inquiry, ...prev])
        if (event.reservation !== undefined) {
          const reservation = event.reservation
          setLiveReservations((prev) => [...prev, reservation])
        }
        if (index === DEMO_EVENTS.length - 1) setPlayback("done")
      }, elapsed)
      timersRef.current = [...timersRef.current, timer]
    })
  }

  const handleReset = () => {
    clearTimers()
    setLiveInquiries([])
    setLiveReservations([])
    setPlayback("idle")
  }

  useAutoPlayOnEnter(sectionRef, () => {
    if (hasAutoPlayedRef.current || playback !== "idle") return
    hasAutoPlayedRef.current = true
    handlePlay()
  })

  const liveIds = new Set(liveInquiries.map((inquiry) => inquiry.id))
  const liveReservationIds = new Set(liveReservations.map((reservation) => reservation.id))
  const mergedInquiries = [...liveInquiries, ...baseInquiries]
  const mergedReservations = [...baseReservations, ...liveReservations]

  return (
    <section id="crm" ref={sectionRef} className="scroll-mt-16 border-y bg-muted/40">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-24">
        <div className="reveal" data-reveal>
          <SectionHeading
            index="04"
            title="お問い合わせは CRM に自動記録されます"
            lead="管理会社側には、こう見えます(イメージ画面)。"
            description="AI が受け付けた内見予約と問い合わせ履歴は、管理会社の CRM(顧客管理システム)に自動記録されます。このセクションが画面に入ると、記録されていく流れが自動で再生されます。"
            usedBy={[
              { num: 5, label: "内見予約" },
              { num: 7, label: "担当者転送" },
            ]}
          />
        </div>

        {/* 擬似ライブ再生コントロール */}
        <div className="reveal mb-8 flex flex-wrap items-center gap-3" data-reveal>
          {playback !== "playing" ? (
            <Button
              size="lg"
              onClick={handlePlay}
              className="gap-2 rounded-full bg-gradient-to-r from-brand-navy to-brand-teal-strong px-6 font-bold text-white shadow-lg shadow-brand-navy/20 transition-transform duration-150 hover:-translate-y-0.5 hover:from-brand-navy hover:to-brand-teal-strong"
            >
              <Play className="size-4 fill-current" aria-hidden="true" />
              {playback === "done" ? "もう一度再生" : "デモを再生"}
            </Button>
          ) : (
            <Button size="lg" disabled className="gap-2 rounded-full px-6 font-bold">
              <span className="relative flex size-2.5" aria-hidden="true">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75" />
                <span className="relative inline-flex size-2.5 rounded-full bg-white" />
              </span>
              問い合わせを受付中…
            </Button>
          )}
          {playback !== "idle" && (
            <Button variant="outline" size="lg" onClick={handleReset} className="gap-2 rounded-full font-semibold">
              <RotateCcw className="size-4" aria-hidden="true" />
              リセット
            </Button>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            電話・チャットで実際に問い合わせたときに CRM へ記録される流れを、モックデータで再現します。
          </p>
        </div>

        <div className="space-y-8">
          <div className="reveal" data-reveal>
            <CrmWindow title="内見予約カレンダー" url="crm.example.co.jp/viewings">
              <CalendarPanel reservations={mergedReservations} highlightIds={liveReservationIds} />
            </CrmWindow>
          </div>
          <div className="reveal" data-reveal>
            <CrmWindow title="問い合わせ履歴(本日)" url="crm.example.co.jp/inquiries">
              <InquiryPanel inquiries={mergedInquiries} highlightIds={liveIds} />
            </CrmWindow>
          </div>
          <div className="reveal" data-reveal>
            <CrmWindow title="資料メール送信ボックス" url="crm.example.co.jp/mailbox">
              <MailboxPanel />
            </CrmWindow>
          </div>
        </div>

        <p className="mt-6 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <MonitorCheck className="mt-0.5 size-4 shrink-0 text-brand-teal-strong" aria-hidden="true" />
          ※実運用では実際の問い合わせがリアルタイムに記録されます(この画面は検証用サンプルデータによるイメージです)。
        </p>
      </div>
    </section>
  )
}

/** ブラウザウィンドウ風フレーム(タイトルバー + ダミー URL) */
function CrmWindow({ title, url, children }: { title: string; url: string; children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-2xl border bg-card shadow-xl shadow-brand-navy/[0.07]">
      <div className="flex items-center gap-3 border-b bg-gradient-to-r from-brand-navy-deep to-brand-navy px-4 py-2.5">
        <span className="flex gap-1.5" aria-hidden="true">
          <span className="size-2.5 rounded-full bg-red-400/90" />
          <span className="size-2.5 rounded-full bg-amber-400/90" />
          <span className="size-2.5 rounded-full bg-emerald-400/90" />
        </span>
        <span className="text-xs font-semibold text-white/90">管理会社 CRM — {title}</span>
        <span className="ml-auto hidden rounded-full bg-white/10 px-3 py-0.5 font-mono text-[10px] text-white/60 sm:inline">
          {url}
        </span>
      </div>
      {children}
    </div>
  )
}
