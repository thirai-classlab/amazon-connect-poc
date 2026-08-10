interface SectionHeadingProps {
  index: string
  title: string
  /** 初見者向けの 1 行リード(太字・本文より前に表示) */
  lead?: string
  description?: string
}

/** セクション共通見出し(通し番号 + タイトル + アクセントバー + リード文) */
export function SectionHeading({ index, title, lead, description }: SectionHeadingProps) {
  return (
    <div className="mb-10">
      <div className="flex items-center gap-3">
        <span className="font-mono text-sm font-semibold tracking-widest text-brand-teal-strong" aria-hidden="true">
          {index}
        </span>
        <span className="h-px w-8 heading-accent" aria-hidden="true" />
      </div>
      <h2 className="mt-3 text-3xl font-bold tracking-tight md:text-4xl">{title}</h2>
      {lead !== undefined && (
        <p className="mt-3 text-base font-semibold text-brand-navy md:text-lg">{lead}</p>
      )}
      {description !== undefined && (
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground md:text-base">{description}</p>
      )}
    </div>
  )
}
