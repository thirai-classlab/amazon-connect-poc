import { LANES } from '../data/coverage';
import { getSolutions } from '../data/solutions';
import type { TaskDef } from '../data/types';
import {
  SOLUTION_COLOR,
  SOLUTION_LABEL,
  STATUS_BADGE,
  STATUS_FILL,
  STATUS_LABEL,
  STATUS_STROKE,
  STATUS_TEXT,
} from '../data/types';

interface DrawerProps {
  task: TaskDef | null;
  onClose: () => void;
}

const laneTitle = (laneId: string): string =>
  LANES.find((l) => l.id === laneId)?.title ?? laneId;

/** ノードクリックで開く右側詳細ドロワー */
export function Drawer({ task, onClose }: DrawerProps) {
  if (!task) return null;
  return (
    <aside className="drawer" aria-label="業務詳細">
      <button type="button" className="drawer-close" onClick={onClose} aria-label="閉じる">
        ×
      </button>
      <div className="drawer-lane">{laneTitle(task.laneId)}</div>
      <h2 className="drawer-title">
        {task.label}
        {task.sub && <span className="drawer-sub">{task.sub}</span>}
      </h2>
      <div
        className="drawer-status"
        style={{
          background: STATUS_FILL[task.status],
          borderColor: STATUS_STROKE[task.status],
          color: STATUS_TEXT[task.status],
        }}
      >
        {STATUS_BADGE[task.status]} {STATUS_LABEL[task.status]}
      </div>
      <section className="drawer-section">
        <h3>説明</h3>
        <p>{task.description}</p>
      </section>
      <section className="drawer-section">
        <h3>根拠(法定・調査)</h3>
        <p>{task.basis}</p>
      </section>
      <section className="drawer-section">
        <h3>CRM での対応</h3>
        <p>{task.crm}</p>
      </section>
      <section className="drawer-section">
        <h3>解決手段</h3>
        <ul className="solution-list">
          {getSolutions(task.id).map((solution) => (
            <li key={`${solution.kind}-${solution.detail}`}>
              <span className="solution-tag" style={{ background: SOLUTION_COLOR[solution.kind] }}>
                {SOLUTION_LABEL[solution.kind]}
              </span>
              <span className="solution-detail">{solution.detail}</span>
            </li>
          ))}
        </ul>
      </section>
      <div className="drawer-id">ノード ID: {task.id}</div>
    </aside>
  );
}
