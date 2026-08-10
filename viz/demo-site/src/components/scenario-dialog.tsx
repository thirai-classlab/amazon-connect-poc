import { useEffect, useState } from "react"
import {
  ArrowDown,
  ArrowRight,
  Bot,
  Check,
  Copy,
  Lock,
  MessageCircle,
  MonitorCheck,
  PlayCircle,
  User,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { openChatWidget } from "@/lib/connect-widget"
import { scrollToSectionWithFlash } from "@/lib/scroll-flash"
import { useChatReadiness } from "@/lib/use-chat-ready"
import { cn } from "@/lib/utils"
import type { Scenario } from "@/data/scenarios"

const COPY_FEEDBACK_MS = 2000

const STATUS_STYLES: Record<Scenario["crmRecord"]["status"], string> = {
  完了: "bg-emerald-100 text-emerald-800",
  対応中: "bg-amber-100 text-amber-800",
  転送済み: "bg-violet-100 text-violet-800",
}

interface ScenarioDialogProps {
  scenario: Scenario | null
  onClose: () => void
}

/** シナリオ詳細モーダル: セリフ例 → AI 応答例 → CRM 記録プレビューの 3 段 + チャット導線 */
export function ScenarioDialog({ scenario: activeScenario, onClose }: ScenarioDialogProps) {
  const chatReadiness = useChatReadiness()
  const isChatReady = chatReadiness === "ready"
  const [hasCopied, setHasCopied] = useState(false)
  // クローズアニメーション中も内容を保持するため、直近の非 null シナリオをキャッシュする
  const [cachedScenario, setCachedScenario] = useState<Scenario | null>(null)
  if (activeScenario !== null && activeScenario !== cachedScenario) {
    setCachedScenario(activeScenario)
  }

  useEffect(() => {
    if (!hasCopied) return
    const timer = window.setTimeout(() => setHasCopied(false), COPY_FEEDBACK_MS)
    return () => window.clearTimeout(timer)
  }, [hasCopied])

  const scenario = activeScenario ?? cachedScenario
  if (scenario === null) return null
  const isRestricted = scenario.restrictedNote !== undefined

  const copySayExample = async (): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(scenario.sayExample)
      setHasCopied(true)
      return true
    } catch {
      return false
    }
  }

  const handleTryChat = async () => {
    await copySayExample()
    openChatWidget()
    onClose()
  }

  const handleFallbackDemo = () => {
    onClose()
    scrollToSectionWithFlash("crm")
  }

  const handleRelatedLink = () => {
    if (scenario.related === undefined) return
    onClose()
    scrollToSectionWithFlash(scenario.related.sectionId)
  }

  return (
    <Dialog
      open={activeScenario !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="dialog-spring max-h-[88vh] gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <div className="border-b bg-gradient-to-r from-brand-navy/[0.04] to-brand-teal/[0.07] px-6 py-5">
          <p className="font-mono text-xs font-semibold tracking-widest text-brand-teal-strong">
            #{scenario.num} / 9
          </p>
          <DialogTitle className="mt-1 text-xl font-bold tracking-tight">{scenario.name}</DialogTitle>
          <DialogDescription className="mt-1 text-sm">{scenario.tagline}</DialogDescription>
        </div>

        <div className="space-y-1 px-6 py-5">
          {/* 1. こう話しかける */}
          <div>
            <StageLabel icon={User} label="こう話しかける" step={1} />
            <div className="mt-2 flex items-start justify-between gap-3 rounded-xl rounded-tl-sm border bg-muted/50 p-4">
              <p className="text-sm font-semibold leading-relaxed">「{scenario.sayExample}」</p>
              {!isRestricted && (
                <button
                  type="button"
                  onClick={() => void copySayExample()}
                  title="セリフをコピー"
                  aria-label="セリフをコピー"
                  className="shrink-0 rounded-md border bg-card p-1.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {hasCopied ? (
                    <Check className="size-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3.5" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
          </div>

          <StageArrow />

          {/* 2. AI はこう答える */}
          <div>
            <StageLabel icon={Bot} label="AI はこう答える" step={2} />
            <div className="mt-2 rounded-xl rounded-tl-sm border border-brand-teal-strong/25 bg-gradient-to-br from-brand-teal/[0.06] to-brand-navy/[0.04] p-4">
              <p className="text-sm leading-relaxed text-foreground">{scenario.aiReply}</p>
            </div>
          </div>

          <StageArrow />

          {/* 3. CRM にはこう残る */}
          <div>
            <StageLabel icon={MonitorCheck} label="CRM にはこう残る" step={3} />
            <div className="mt-2 overflow-hidden rounded-xl border">
              <div className="flex items-center gap-2 border-b bg-gradient-to-r from-brand-navy-deep to-brand-navy px-3.5 py-2">
                <span className="flex gap-1" aria-hidden="true">
                  <span className="size-2 rounded-full bg-red-400/90" />
                  <span className="size-2 rounded-full bg-amber-400/90" />
                  <span className="size-2 rounded-full bg-emerald-400/90" />
                </span>
                <span className="text-[11px] font-semibold text-white/90">管理会社 CRM — 問い合わせ履歴</span>
              </div>
              <div className="bg-card px-4 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">たった今</span>
                  <Badge variant="outline" className="rounded-full text-[11px] font-medium">
                    {scenario.crmRecord.channel}
                  </Badge>
                  <span className="text-sm font-semibold">{scenario.crmRecord.category}</span>
                  <span
                    className={cn(
                      "ml-auto rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                      STATUS_STYLES[scenario.crmRecord.status],
                    )}
                  >
                    {scenario.crmRecord.status}
                  </span>
                </div>
                <dl className="mt-2.5 space-y-1 text-xs">
                  {scenario.crmRecord.propertyName !== null && (
                    <div className="flex gap-2">
                      <dt className="w-16 shrink-0 text-muted-foreground">物件</dt>
                      <dd className="font-medium">{scenario.crmRecord.propertyName}</dd>
                    </div>
                  )}
                  {scenario.crmRecord.refNo !== null && (
                    <div className="flex gap-2">
                      <dt className="w-16 shrink-0 text-muted-foreground">受付番号</dt>
                      <dd className="font-mono font-medium text-brand-navy">{scenario.crmRecord.refNo}</dd>
                    </div>
                  )}
                  {scenario.crmRecord.note !== undefined && (
                    <div className="flex gap-2">
                      <dt className="w-16 shrink-0 text-muted-foreground">メモ</dt>
                      <dd className="text-muted-foreground">{scenario.crmRecord.note}</dd>
                    </div>
                  )}
                </dl>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t bg-muted/30 px-6 py-4">
          {isRestricted ? (
            <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
              <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {scenario.restrictedNote}
            </p>
          ) : isChatReady ? (
            <Button
              size="lg"
              onClick={() => void handleTryChat()}
              className="cta-sheen w-full gap-2 rounded-xl bg-gradient-to-r from-brand-navy to-brand-teal-strong font-bold shadow-md transition-transform duration-150 hover:-translate-y-0.5"
            >
              <MessageCircle className="size-4" aria-hidden="true" />
              {hasCopied ? "セリフをコピーしました — チャットに貼り付け" : "セリフをコピーしてチャットで試す"}
            </Button>
          ) : (
            <Button
              size="lg"
              variant="outline"
              onClick={handleFallbackDemo}
              className="w-full gap-2 rounded-xl font-bold"
            >
              <PlayCircle className="size-4" aria-hidden="true" />
              チャット準備中 — CRM デモ再生で流れを見る
            </Button>
          )}
          {scenario.related !== undefined && (
            <button
              type="button"
              onClick={handleRelatedLink}
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-teal-strong transition-colors hover:text-brand-navy"
            >
              関連データを見る: {scenario.related.label}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function StageLabel({
  icon: Icon,
  label,
  step,
}: {
  icon: typeof User
  label: string
  step: number
}) {
  return (
    <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
      <span className="flex size-5 items-center justify-center rounded-full bg-gradient-to-br from-brand-navy to-brand-teal-strong font-mono text-[10px] text-white">
        {step}
      </span>
      <Icon className="size-3.5 text-brand-teal-strong" aria-hidden="true" />
      {label}
    </p>
  )
}

function StageArrow() {
  return (
    <div className="flex justify-center py-1.5" aria-hidden="true">
      <ArrowDown className="size-4 text-brand-teal-strong/50" />
    </div>
  )
}
