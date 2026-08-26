import { Check, Minus, X, Phone, MessageSquare, MessageCircle, Languages, Users, Wrench } from "lucide-react"
import { SectionHeading } from "@/components/section-heading"

/** 対応度: ◎主対象 / ○可 / △補助 / ✕不可 */
type Level = "main" | "yes" | "sub" | "no"

/** 言語対応: ネイティブ / 翻訳往復 / 対応 / 一部 / 非対応 */
type LangSupport = "native" | "translate" | "yes" | "partial" | "no"

interface ChannelSummary {
  readonly key: string
  readonly name: string
  readonly icon: typeof Phone
  readonly color: string
  readonly langs: string
  readonly audience: string
  readonly escalation: string
  readonly doc: string
}

const LINE_GREEN = "#06C755"

const CHANNELS: readonly ChannelSummary[] = [
  {
    key: "phone",
    name: "電話(音声)",
    icon: Phone,
    color: "#0f766e",
    langs: "日本語のみ",
    audience: "入居者 / 仲介(番号2系統)",
    escalation: "カテゴリ別キューへ転送",
    doc: "SES メールで送付",
  },
  {
    key: "chat",
    name: "Web チャット",
    icon: MessageSquare,
    color: "#122a52",
    langs: "多言語(顧客言語に追従)",
    audience: "入居者 / 仲介(channelMode)",
    escalation: "カテゴリ別キューへ転送",
    doc: "リンク表示",
  },
  {
    key: "line",
    name: "LINE",
    icon: MessageCircle,
    color: LINE_GREEN,
    langs: "多言語(ja/en + zh/ko 翻訳)",
    audience: "入居者向け(仲介は将来)",
    escalation: "転送せず折り返し電話",
    doc: "Flex カードで送付",
  },
]

interface LangRow {
  readonly label: string
  readonly phone: LangSupport
  readonly chat: LangSupport
  readonly line: LangSupport
}

const LANGUAGES: readonly LangRow[] = [
  { label: "日本語", phone: "yes", chat: "yes", line: "native" },
  { label: "英語", phone: "no", chat: "yes", line: "native" },
  { label: "中国語(簡体)", phone: "no", chat: "yes", line: "translate" },
  { label: "韓国語", phone: "no", chat: "yes", line: "translate" },
  { label: "繁体字・その他", phone: "no", chat: "partial", line: "partial" },
]

interface FeatureRow {
  readonly name: string
  readonly desc: string
  readonly tenant: Level
  readonly broker: Level
}

const FEATURES: readonly FeatureRow[] = [
  { name: "FAQ 回答", desc: "家賃・ゴミ出し・更新解約 等を実データで回答", tenant: "main", broker: "yes" },
  { name: "修繕・不具合の受付", desc: "ヒアリング→受付番号を発行(Case 起票)", tenant: "main", broker: "sub" },
  { name: "家賃の引き落とし状況", desc: "当月家賃・支払期日・入金状況の照会", tenant: "main", broker: "no" },
  { name: "物件ルール", desc: "ゴミ出し・駐車場・ペット 等", tenant: "main", broker: "yes" },
  { name: "資料送付", desc: "募集図面(マイソク)・物件資料の案内", tenant: "yes", broker: "main" },
  { name: "本人確認(SMS OTP)", desc: "鍵・入退室系の強化本人確認(電話)", tenant: "main", broker: "no" },
  { name: "空室照会(物確)", desc: "空室・賃料・入居可能日", tenant: "yes", broker: "main" },
  { name: "内見の空き枠照会", desc: "内見可能な枠の確認(読み取り)", tenant: "sub", broker: "main" },
  { name: "内見予約", desc: "予約確定(枠競合時は前後枠案内)", tenant: "sub", broker: "main" },
]

function LangCell({ value }: { value: LangSupport }) {
  if (value === "no")
    return <Minus className="mx-auto size-4 text-muted-foreground/40" aria-label="非対応" />
  const label =
    value === "native" ? "ネイティブ" : value === "translate" ? "翻訳往復" : value === "partial" ? "一部" : "対応"
  const tone =
    value === "partial" ? "bg-amber-50 text-amber-700 border-amber-200" : "bg-emerald-50 text-emerald-700 border-emerald-200"
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone}`}>
      <Check className="size-3" aria-hidden="true" />
      {label}
    </span>
  )
}

function LevelCell({ value }: { value: Level }) {
  if (value === "no") return <X className="mx-auto size-4 text-muted-foreground/40" aria-label="不可" />
  const map: Record<Exclude<Level, "no">, { label: string; tone: string }> = {
    main: { label: "◎ 主対象", tone: "bg-brand-navy text-white border-brand-navy" },
    yes: { label: "○ 可", tone: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    sub: { label: "△ 補助", tone: "bg-slate-50 text-slate-500 border-slate-200" },
  }
  const { label, tone } = map[value]
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone}`}>
      {label}
    </span>
  )
}

/** 対応マトリクス: チャネル別サマリ + 対応言語 + 機能×対象者(入居者/仲介)を可視化 */
export function CapabilityMatrix() {
  return (
    <section id="matrix" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16 sm:px-6 md:py-24">
      <div className="reveal" data-reveal>
        <SectionHeading
          index="06"
          title="対応マトリクス"
          lead="どのチャネルで・誰が・何を・何語で使えるかの一覧です。"
          description="電話・Web チャット・LINE は同一の AI エージェントを共有し、チャネル差は「言語・対象者・有人対応・資料送付」に現れます。"
        />
      </div>

      {/* チャネル別サマリ(3カード) */}
      <div className="grid gap-5 md:grid-cols-3">
        {CHANNELS.map((ch) => {
          const Icon = ch.icon
          return (
            <div key={ch.key} data-reveal className="reveal rounded-2xl border bg-card p-5 shadow-sm">
              <div className="flex items-center gap-2.5">
                <span
                  className="flex size-9 items-center justify-center rounded-xl text-white shadow-sm"
                  style={{ backgroundColor: ch.color }}
                >
                  <Icon className="size-4.5" aria-hidden="true" />
                </span>
                <h3 className="text-base font-bold text-brand-navy">{ch.name}</h3>
              </div>
              <dl className="mt-4 space-y-2.5 text-sm">
                <div>
                  <dt className="flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                    <Languages className="size-3.5" aria-hidden="true" /> 対応言語
                  </dt>
                  <dd className="mt-0.5 font-medium text-foreground">{ch.langs}</dd>
                </div>
                <div>
                  <dt className="flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                    <Users className="size-3.5" aria-hidden="true" /> 対象者
                  </dt>
                  <dd className="mt-0.5 text-foreground">{ch.audience}</dd>
                </div>
                <div>
                  <dt className="flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                    <Wrench className="size-3.5" aria-hidden="true" /> 有人対応 / 資料
                  </dt>
                  <dd className="mt-0.5 text-foreground">
                    {ch.escalation} ／ {ch.doc}
                  </dd>
                </div>
              </dl>
            </div>
          )
        })}
      </div>

      {/* 対応言語 × チャネル */}
      <div data-reveal className="reveal mt-8">
        <h3 className="mb-3 text-sm font-bold text-brand-navy">対応言語 × チャネル</h3>
        <div className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <th className="px-4 py-3 font-semibold">言語</th>
                <th className="px-4 py-3 text-center font-semibold">電話</th>
                <th className="px-4 py-3 text-center font-semibold">Web チャット</th>
                <th className="px-4 py-3 text-center font-semibold">LINE</th>
              </tr>
            </thead>
            <tbody>
              {LANGUAGES.map((row) => (
                <tr key={row.label} className="border-b last:border-0">
                  <td className="px-4 py-3 font-medium text-foreground">{row.label}</td>
                  <td className="px-4 py-3 text-center">
                    <LangCell value={row.phone} />
                  </td>
                  <td className="px-4 py-3 text-center">
                    <LangCell value={row.chat} />
                  </td>
                  <td className="px-4 py-3 text-center">
                    <LangCell value={row.line} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          LINE の中国語・韓国語は Amazon Translate による日本語ブリッジ翻訳(受付番号・URL は保全)。
        </p>
      </div>

      {/* 機能 × 対象者(入居者 / 仲介) */}
      <div data-reveal className="reveal mt-8">
        <h3 className="mb-3 text-sm font-bold text-brand-navy">機能 × 対象者</h3>
        <div className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <th className="px-4 py-3 font-semibold">機能</th>
                <th className="px-4 py-3 text-center font-semibold">入居者</th>
                <th className="px-4 py-3 text-center font-semibold">仲介</th>
              </tr>
            </thead>
            <tbody>
              {FEATURES.map((row) => (
                <tr key={row.name} className="border-b last:border-0 align-top">
                  <td className="px-4 py-3">
                    <span className="font-medium text-foreground">{row.name}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{row.desc}</span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <LevelCell value={row.tenant} />
                  </td>
                  <td className="px-4 py-3 text-center">
                    <LevelCell value={row.broker} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          ◎ 主対象 / ○ 利用可 / △ 補助 / ✕ 非対応。書き込み系(修繕受付・内見予約)は復唱確認のうえ承諾後に起票します。
        </p>
      </div>
    </section>
  )
}
