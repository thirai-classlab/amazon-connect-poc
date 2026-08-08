import { TASKS } from '../data/coverage';
import { getSolutions } from '../data/solutions';
import { GAP_ROWS, SUMMARY_ROWS } from '../data/tables';
import type { SolutionKind } from '../data/types';
import { SOLUTION_COLOR, SOLUTION_LABEL } from '../data/types';

const mapOk = TASKS.filter((t) => t.status === 'ok').length;
const mapPart = TASKS.filter((t) => t.status === 'part').length;
const mapNo = TASKS.filter((t) => t.status === 'no').length;

const SOLUTION_KINDS: SolutionKind[] = ['crm', 'bot', 'saas', 'tbd'];

const solutionCounts: Record<SolutionKind, number> = {
  crm: 0,
  bot: 0,
  saas: 0,
  tbd: 0,
};
for (const task of TASKS) {
  for (const kind of new Set(getSolutions(task.id).map((s) => s.kind))) {
    solutionCounts[kind] += 1;
  }
}

const SOLUTION_DESC: Record<SolutionKind, string> = {
  crm: 'Salesforce のオブジェクト / Flow / ダッシュボードで解決(済み・実装中・次タスク候補)',
  bot: 'AWS フェーズ(Amazon Connect / Lex)の AI ボットで解決予定(物確応対・一次受付・SMS 等)',
  saas: '調査で外注市場・専門システムが確認された業務(本番化フェーズで連携方式を検討)',
  tbd: '解決手段が決まっていないギャップ',
};

/** §3 カバレッジ集計と評価 + §4 ギャップの優先度評価 — 全行を原文どおり転記 */
export function SummaryView() {
  return (
    <div className="page">
      <h2 className="page-title">カバレッジ集計と評価</h2>
      <div className="table-scroll">
        <table className="data-table summary-table">
          <thead>
            <tr>
              <th>区分</th>
              <th className="num">🟩</th>
              <th className="num">🟨</th>
              <th className="num">🟥</th>
              <th>所見</th>
            </tr>
          </thead>
          <tbody>
            {SUMMARY_ROWS.map((row) => (
              <tr key={row.category} className={row.isTotal ? 'total-row' : undefined}>
                <td>{row.isTotal ? <strong>{row.category}</strong> : row.category}</td>
                <td className="num ok-num">{row.isTotal ? <strong>{row.ok}</strong> : row.ok}</td>
                <td className="num part-num">{row.isTotal ? <strong>{row.part}</strong> : row.part}</td>
                <td className="num no-num">{row.isTotal ? <strong>{row.no}</strong> : row.no}</td>
                <td>{row.isTotal ? <strong>{row.note}</strong> : row.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="footnote">
        ※ プロセスマップ上の実ノードは Mermaid 図由来の {TASKS.length} 業務(◎{mapOk} / △{mapPart} / ✕{mapNo})+
        ルート「経営管理」。原文書 §3 の集計(合計 56 = 22/11/23、入居者サポート行 5+2+2=9)は
        Mermaid 図のノード数(入居者サポート 8 ノード・◎4)と一致しない箇所があり、本アプリの表は原文どおり転記している。
      </p>

      <h2 className="page-title">解決手段別の業務数</h2>
      <p className="page-intro">
        各業務の解決手段の対応関係(プロセスマップのノードバッジ / 詳細ドロワーと連動)。1 業務に複数の手段が
        該当する場合があるため、合計はノード数({TASKS.length})を超える。
      </p>
      <div className="solution-cards">
        {SOLUTION_KINDS.map((kind) => (
          <div key={kind} className="solution-card" style={{ borderColor: SOLUTION_COLOR[kind] }}>
            <div className="solution-card-head">
              <span className="solution-tag" style={{ background: SOLUTION_COLOR[kind] }}>
                {SOLUTION_LABEL[kind]}
              </span>
              <span className="solution-count" style={{ color: SOLUTION_COLOR[kind] }}>
                {solutionCounts[kind]}
                <small> 業務</small>
              </span>
            </div>
            <p className="solution-card-desc">{SOLUTION_DESC[kind]}</p>
          </div>
        ))}
      </div>

      <h2 className="page-title">ギャップの優先度評価(法定 × 頻度 × PoC 適合)</h2>
      <div className="table-scroll">
        <table className="data-table gap-table">
          <thead>
            <tr>
              <th>優先</th>
              <th>ギャップ</th>
              <th>根拠</th>
              <th>推奨</th>
            </tr>
          </thead>
          <tbody>
            {GAP_ROWS.map((row) => (
              <tr key={row.gap} className={row.isHigh ? 'gap-high-row' : undefined}>
                <td className="priority-cell">
                  <span className={`priority-chip${row.isHigh ? ' high' : row.priority === '中' ? ' mid' : ' low'}`}>
                    {row.priority}
                  </span>
                </td>
                <td>{row.isHigh ? <strong>{row.gap}</strong> : row.gap}</td>
                <td>{row.basis}</td>
                <td>{row.isHigh ? <strong>{row.recommendation}</strong> : row.recommendation}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
