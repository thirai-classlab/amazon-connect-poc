import { useState } from "react"
import { Building2, MessageCircle, Phone, PhoneCall, Recycle, Wrench } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { openChatWidget } from "@/lib/connect-widget"

const TENANT_PHONE_DISPLAY = "+1 402-810-7536"
const TENANT_PHONE_TEL = "tel:+14028107536"

const EXAMPLE_CHIPS = [
  { icon: Building2, label: "サンライズ渋谷の空室はありますか?" },
  { icon: Recycle, label: "ゴミ出しのルールを教えて" },
  { icon: Wrench, label: "蛇口から水漏れしています" },
] as const

/** ヒーロー: タイトル + 電話 2 系統 + チャット CTA + 例文チップ */
export function Hero() {
  const [showWidgetHint, setShowWidgetHint] = useState(false)

  const handleOpenChat = () => {
    const opened = openChatWidget()
    if (!opened) setShowWidgetHint(true)
  }

  return (
    <section id="top" className="relative overflow-hidden border-b">
      {/* 背景: 薄いグリッド + 上部のネイビーグラデーション */}
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          backgroundImage:
            "linear-gradient(to right, oklch(0.38 0.11 255 / 0.05) 1px, transparent 1px), linear-gradient(to bottom, oklch(0.38 0.11 255 / 0.05) 1px, transparent 1px)",
          backgroundSize: "36px 36px",
        }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(60rem 24rem at 85% -10%, oklch(0.38 0.11 255 / 0.14), transparent 60%), radial-gradient(50rem 20rem at 0% 110%, oklch(0.38 0.11 255 / 0.07), transparent 55%)",
        }}
      />

      <div className="relative mx-auto max-w-6xl px-4 py-14 sm:px-6 md:py-20">
        <Badge variant="outline" className="gap-1.5 bg-background/70 font-mono text-xs font-normal tracking-wide">
          Proof of Concept — Amazon Connect + Salesforce
        </Badge>
        <h1 className="mt-5 max-w-3xl text-4xl font-bold tracking-tight text-balance md:text-5xl">
          AI 問い合わせ対応デモ
          <span className="text-primary">(PoC)</span>
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground md:text-lg">
          賃貸物件の入居者様・仲介業者様からのお問い合わせを、電話とチャットの AI が 24 時間受け付け、
          対応内容を Salesforce に自動記録します。
        </p>

        {/* チャネル 3 カード: 入居者電話 / 仲介電話 / チャット */}
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          <Card className="border-primary/20 bg-primary text-primary-foreground shadow-lg shadow-primary/20">
            <CardContent className="flex h-full flex-col gap-3 p-6">
              <div className="flex items-center gap-2 text-sm font-medium opacity-90">
                <Phone className="size-4" aria-hidden="true" />
                入居者様 お問い合わせ
              </div>
              <a
                href={TENANT_PHONE_TEL}
                className="font-mono text-2xl font-semibold tracking-tight whitespace-nowrap hover:underline focus-visible:outline-2 focus-visible:outline-primary-foreground xl:text-3xl"
              >
                {TENANT_PHONE_DISPLAY}
              </a>
              <p className="mt-auto text-xs leading-relaxed opacity-80">
                空室確認・修繕受付・各種 FAQ に AI が応対します。
                <br />
                ※米国番号のため国際通話料がかかります(PoC 検証用)
              </p>
            </CardContent>
          </Card>

          <Card className="border-2 border-dashed border-primary/35 bg-background/70">
            <CardContent className="flex h-full flex-col gap-3 p-6">
              <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                <PhoneCall className="size-4 text-primary" aria-hidden="true" />
                仲介業者様 物確専用ダイヤル
              </div>
              <a
                href={TENANT_PHONE_TEL}
                className="font-mono text-2xl font-semibold tracking-tight whitespace-nowrap text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring xl:text-3xl"
              >
                {TENANT_PHONE_DISPLAY}
              </a>
              <p className="mt-auto text-xs leading-relaxed text-muted-foreground">
                物件名を言うだけで、空室状況・賃料・入居可能日を AI が即答します。
                <br />
                ※専用番号は準備中(現在は共通番号)
              </p>
            </CardContent>
          </Card>

          <Card className="bg-background/80">
            <CardContent className="flex h-full flex-col gap-3 p-6">
              <div className="flex items-center gap-2 text-sm font-medium">
                <MessageCircle className="size-4 text-primary" aria-hidden="true" />
                Web チャット
              </div>
              <Button size="lg" className="w-full" onClick={handleOpenChat}>
                <MessageCircle aria-hidden="true" />
                チャットで試す
              </Button>
              {showWidgetHint && (
                <p role="status" className="text-xs leading-relaxed text-amber-700">
                  チャットウィジェットが起動できませんでした。右下のチャットボタンをご利用いただくか、
                  ドメイン許可設定の反映後にお試しください。
                </p>
              )}
              <p className="mt-auto text-xs leading-relaxed text-muted-foreground">
                電話と同じ AI が応対します。
                ※本ドメインは許可設定の反映までウィジェットが表示されない場合があります。
              </p>
            </CardContent>
          </Card>
        </div>

        {/* 例文チップ */}
        <div className="mt-8">
          <p className="text-sm font-medium text-muted-foreground">試しに聞いてみる</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {EXAMPLE_CHIPS.map((chip) => (
              <Button
                key={chip.label}
                variant="outline"
                className="rounded-full bg-background/80 font-normal"
                onClick={handleOpenChat}
              >
                <chip.icon className="text-primary" aria-hidden="true" />
                {chip.label}
              </Button>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
