interface SectionHeadingProps {
  index: string
  title: string
  description?: string
}

/** セクション共通見出し(通し番号 + タイトル + 説明) */
export function SectionHeading({ index, title, description }: SectionHeadingProps) {
  return (
    <div className="mb-8">
      <div className="flex items-baseline gap-3">
        <span className="font-mono text-sm font-medium text-primary" aria-hidden="true">
          {index}
        </span>
        <h2 className="text-2xl font-bold tracking-tight md:text-3xl">{title}</h2>
      </div>
      {description !== undefined && (
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground md:text-base">{description}</p>
      )}
    </div>
  )
}
