import { DOC_META, POC_POSITIONING, SOURCES, SOURCES_INTRO } from '../data/tables';

/** §5 本 PoC の位置づけ + 出典 — 原文どおり転記 */
export function PocView() {
  return (
    <div className="page">
      <h2 className="page-title">本 PoC の位置づけ(調査からの裏付け)</h2>
      <ul className="poc-list">
        {POC_POSITIONING.map((item, i) => (
          <li key={item} className={i === 0 ? 'poc-highlight' : undefined}>
            {item}
          </li>
        ))}
      </ul>

      <h2 className="page-title">出典</h2>
      <p className="page-intro">{SOURCES_INTRO}</p>
      <ol className="source-list">
        {SOURCES.map((source) => (
          <li key={source}>{source}</li>
        ))}
      </ol>

      <div className="doc-meta">
        <div>{DOC_META.title}</div>
        <div>{DOC_META.date}</div>
        <div>{DOC_META.basis}</div>
        <div>データソース: docs/architecture/business-coverage-tree.md</div>
      </div>
    </div>
  );
}
