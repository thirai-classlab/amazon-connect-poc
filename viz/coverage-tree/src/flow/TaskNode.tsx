import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';
import type { Solution, Status } from '../data/types';
import { SOLUTION_COLOR, SOLUTION_SHORT, STATUS_BADGE, STATUS_FILL, STATUS_STROKE, STATUS_TEXT } from '../data/types';
import { NODE_H, NODE_W } from './buildFlow';

const hidden = { opacity: 0, width: 1, height: 1, minWidth: 1, minHeight: 1, border: 'none' } as const;

interface TaskNodeShape {
  label: string;
  sub?: string;
  status: Status;
  solutions?: Solution[];
  dimmed?: boolean;
}

/** 業務ノード(カバレッジ色 + ◎/△/✕ バッジ) */
export function TaskNode({ data, selected }: NodeProps) {
  const { label, sub, status, solutions, dimmed } = data as unknown as TaskNodeShape;
  const kinds = [...new Set((solutions ?? []).map((s) => s.kind))];
  return (
    <div
      className={`task-node${dimmed ? ' dimmed' : ''}${selected ? ' selected' : ''}`}
      style={{
        width: NODE_W,
        height: NODE_H,
        background: STATUS_FILL[status],
        borderColor: STATUS_STROKE[status],
        color: STATUS_TEXT[status],
      }}
    >
      <span className="task-badge" style={{ background: STATUS_STROKE[status] }}>
        {STATUS_BADGE[status]}
      </span>
      <div className="task-label">{label}</div>
      {sub && <div className="task-sub">{sub}</div>}
      <div className="task-solutions">
        {kinds.map((kind) => (
          <span key={kind} className="solution-chip" style={{ background: SOLUTION_COLOR[kind] }}>
            {SOLUTION_SHORT[kind]}
          </span>
        ))}
      </div>
      <Handle id="in" type="target" position={Position.Left} style={hidden} />
      <Handle id="out" type="source" position={Position.Right} style={hidden} />
      <Handle id="outb" type="source" position={Position.Bottom} style={hidden} />
    </div>
  );
}
