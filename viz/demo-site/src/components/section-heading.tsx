interface UsedByRef {
  num: number
  label: string
}

interface SectionHeadingProps {
  index: string
  title: string
  /** 初見者向けの 1 行リード(太字・本文より前に表示) */
  lead?: string
  description?: string
  /** 「この機能で使われます」バッジ(シナリオカード #番号 との相互参照) */
  usedBy?: readonly UsedByRef[]
}

/** セクション共通見出し(通し番号 + タイトル + グラデアンダーライン + リード文 + 機能バッジ) */
export function SectionHeading({ index, title, lead, description, usedBy }: SectionHeadingProps) {
  return (
    <div className="mb-10">
      <div className="flex items-center gap-3">
        <span className="font-mono text-sm font-semibold tracking-widest text-brand-teal-strong" aria-hidden="true">
          {index}
        </span>
        <span className="h-px w-8 heading-accent" aria-hidden="true" />
      </div>
      <h2 className="mt-3 text-3xl font-bold tracking-tight md:text-4xl">{title}</h2>
      <span className="mt-3 block h-1 w-14 rounded-full heading-accent" aria-hidden="true" />
      {lead !== undefined && (
        <p className="mt-3 text-base font-semibold text-brand-navy md:text-lg">{lead}</p>
      )}
      {description !== undefined && (
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground md:text-base">{description}</p>
      )}
      {usedBy !== undefined && usedBy.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-muted-foreground">この機能で使われます:</span>
          {usedBy.map((ref) => (
            <a
              key={ref.num}
              href="#scenarios"
              className="inline-flex items-center gap-1 rounded-full border border-brand-teal-strong/25 bg-brand-teal/[0.07] px-2.5 py-1 text-[11px] font-semibold text-brand-teal-strong transition-colors hover:border-brand-teal-strong/50 hover:bg-brand-teal/[0.14]"
            >
              <span className="font-mono">#{ref.num}</span>
              {ref.label}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
