import { ORG_INTRO, ORG_ROWS } from '../data/tables';

/** §2 組織階層 × 業務(経営 → アルバイト)— 全 9 行を省略なしで転記 */
export function OrgView() {
  return (
    <div className="page">
      <h2 className="page-title">組織階層 × 業務(経営 → アルバイト)</h2>
      <p className="page-intro">{ORG_INTRO}</p>
      <div className="ai-callout">
        <span className="ai-callout-badge">PoC の核心</span>
        AI ボット(ボイスボット / チャットボット)が代替するのは
        <strong>「アルバイト・外注コールセンター層」</strong>の業務(物確一次応対・入居者一次受付)。
        月間 70 万コール規模の外注市場が存在 = 自動化価値の証拠。
      </div>
      <div className="table-scroll">
        <table className="data-table org-table">
          <thead>
            <tr>
              <th>階層</th>
              <th>主な業務(調査で確認された実務)</th>
              <th>CRM での支え</th>
              <th>カバー</th>
            </tr>
          </thead>
          <tbody>
            {ORG_ROWS.map((row) => (
              <tr key={row.tier} className={row.isAiTarget ? 'ai-target-row' : undefined}>
                <td className="tier-cell">
                  {row.tier}
                  {row.isAiTarget && <span className="ai-chip">AI ボット代替領域</span>}
                </td>
                <td>{row.duties}</td>
                <td>{row.crmSupport}</td>
                <td className="coverage-cell">{row.coverage}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
