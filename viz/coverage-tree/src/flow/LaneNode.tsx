import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';

const hidden = { opacity: 0, width: 1, height: 1, minWidth: 1, minHeight: 1, border: 'none' } as const;

/** レーン(サブフロー)ノード。4 辺に不可視の source/target ハンドルを持つ */
export function LaneNode({ data }: NodeProps) {
  const { title, isWrapper } = data as { title: string; isWrapper?: boolean };
  return (
    <div className={isWrapper ? 'lane lane-wrapper' : 'lane'}>
      <div className="lane-title">{title}</div>
      <Handle id="ls" type="source" position={Position.Left} style={hidden} />
      <Handle id="lt" type="target" position={Position.Left} style={hidden} />
      <Handle id="rs" type="source" position={Position.Right} style={hidden} />
      <Handle id="rt" type="target" position={Position.Right} style={hidden} />
      <Handle id="ts" type="source" position={Position.Top} style={hidden} />
      <Handle id="tt" type="target" position={Position.Top} style={hidden} />
      <Handle id="bs" type="source" position={Position.Bottom} style={hidden} />
      <Handle id="bt" type="target" position={Position.Bottom} style={hidden} />
      <Handle id="bls" type="source" position={Position.Bottom} style={{ ...hidden, left: '7%' }} />
    </div>
  );
}
