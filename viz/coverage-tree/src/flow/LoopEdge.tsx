import { EdgeLabelRenderer } from '@xyflow/react';
import type { EdgeProps } from '@xyflow/react';
import { LOOP_CORRIDOR_Y } from './buildFlow';

/**
 * 再募集ループ用カスタムエッジ。
 * 解約・退去(H5)からバンド下の回廊(y=LOOP_CORRIDOR_Y)を通って
 * 募集・リーシング(S2)の下辺へ戻る。
 */
export function LoopEdge({ sourceX, sourceY, targetX, targetY, style, markerEnd, label }: EdgeProps) {
  const r = 12;
  const path = [
    `M ${sourceX},${sourceY}`,
    `L ${sourceX},${LOOP_CORRIDOR_Y - r}`,
    `Q ${sourceX},${LOOP_CORRIDOR_Y} ${sourceX - r},${LOOP_CORRIDOR_Y}`,
    `L ${targetX + r},${LOOP_CORRIDOR_Y}`,
    `Q ${targetX},${LOOP_CORRIDOR_Y} ${targetX},${LOOP_CORRIDOR_Y - r}`,
    `L ${targetX},${targetY}`,
  ].join(' ');
  const labelX = (sourceX + targetX) / 2;
  return (
    <>
      <path
        className="react-flow__edge-path"
        d={path}
        style={{ ...style, strokeDasharray: '8 5' }}
        markerEnd={markerEnd}
        fill="none"
      />
      {label && (
        <EdgeLabelRenderer>
          <div
            className="loop-edge-label"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${LOOP_CORRIDOR_Y}px)` }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
