import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';
import type { Solution, Status } from '../data/types';
import { SOLUTION_COLOR, SOLUTION_LABEL, STATUS_BADGE, STATUS_FILL, STATUS_STROKE, STATUS_TEXT } from '../data/types';
import { NODE_W } from './buildFlow';

const hidden = { opacity: 0, width: 1, height: 1, minWidth: 1, minHeight: 1, border: 'none' } as const;

interface TaskNodeShape {
  label: string;
  sub?: string;
  status: Status;
  solutions?: Solution[];
  dimmed?: boolean;
  /** buildFlow で見積もったカード高さ */
  nodeH?: number;
}

/**
 * 業務ノード(2 段構成カード)。
 * 上段: 業務名 + ◎/△/✕ バッジ(カバレッジ色の背景)
 * 下段: 解決手段(分類タグ + 具体名を行で列挙、薄グレー背景)
 */
export function TaskNode({ data, selected }: NodeProps) {
  const { label, sub, status, solutions, dimmed, nodeH } = data as unknown as TaskNodeShape;
  return (
    <div
      className={`task-node${dimmed ? ' dimmed' : ''}${selected ? ' selected' : ''}`}
      style={{
        width: NODE_W,
        height: nodeH,
        borderColor: STATUS_STROKE[status],
      }}
    >
      <div className="task-head" style={{ background: STATUS_FILL[status], color: STATUS_TEXT[status] }}>
        <span className="task-badge" style={{ background: STATUS_STROKE[status] }}>
          {STATUS_BADGE[status]}
        </span>
        <div className="task-label">{label}</div>
        {sub && <div className="task-sub">{sub}</div>}
      </div>
      <div className="task-solutions">
        {(solutions ?? []).map((solution, index) => (
          <div key={`${solution.kind}-${index}`} className="ts-item">
            <span className="ts-tag" style={{ background: SOLUTION_COLOR[solution.kind] }}>
              {SOLUTION_LABEL[solution.kind]}
            </span>
            {solution.detail}
          </div>
        ))}
      </div>
      <Handle id="in" type="target" position={Position.Left} style={hidden} />
      <Handle id="out" type="source" position={Position.Right} style={hidden} />
      <Handle id="outb" type="source" position={Position.Bottom} style={hidden} />
    </div>
  );
}
