import type { Edge, Node } from '@xyflow/react';
import { MarkerType } from '@xyflow/react';
import { LANE_EDGES, TASKS } from '../data/coverage';
import { getSolutions } from '../data/solutions';
import type { TaskDef } from '../data/types';

export const NODE_W = 200;
export const NODE_H = 82;
const GAP = 14;
const PAD = 14;
const TITLE = 38;
const ROW_STEP = NODE_H + GAP; // 82

/** 再募集ループエッジが通る回廊の Y 座標(バンド下端 1544 と S6 上端 1624 の間) */
export const LOOP_CORRIDOR_Y = 1584;

interface LaneRect {
  x: number;
  y: number;
  w: number;
  h: number;
  parentId?: string;
  /** 'v1' 縦1列 / 'v2' 縦2列 / 'h' 横並び */
  layout: 'v1' | 'v2' | 'h';
  title: string;
}

const colH = (n: number): number => TITLE + n * ROW_STEP;
const col2H = (n: number): number => TITLE + Math.ceil(n / 2) * ROW_STEP;

// 列 X 座標(川上 → 川下)
const X_S1 = 40;
const X_S2 = X_S1 + 228 + 100; // 368
const X_S3 = X_S2 + 228 + 100; // 696
const X_S4 = X_S3 + 468 + 100; // 1264
const X_S5 = X_S4 + 228 + 100; // 1592
const FULL_W = X_S5 + 228 - 40; // 1780

const BAND_Y = 220;
const BAND_H = TITLE + col2H(6) + col2H(8) + col2H(5) + col2H(5) + 18 * 3 + PAD; // S3 wrapper height

const centerY = (h: number): number => BAND_Y + (BAND_H - h) / 2;

const LANE_RECTS: Record<string, LaneRect> = {
  S0: { x: 40, y: 20, w: FULL_W, h: TITLE + NODE_H + PAD, layout: 'h', title: '経営レイヤー' },
  S1: { x: X_S1, y: centerY(colH(4)), w: 228, h: colH(4), layout: 'v1', title: '川上: 受託(管理戸数を増やす)' },
  S2: { x: X_S2, y: centerY(colH(8)), w: 228, h: colH(8), layout: 'v1', title: '募集・リーシング' },
  S3: { x: X_S3, y: BAND_Y, w: 468, h: BAND_H, layout: 'v2', title: '入居中' },
  S3a: { x: PAD, y: TITLE, w: 440, h: col2H(6), parentId: 'S3', layout: 'v2', title: '収納管理' },
  S3b: { x: PAD, y: TITLE + col2H(6) + 18, w: 440, h: col2H(8), parentId: 'S3', layout: 'v2', title: '入居者サポート' },
  S3c: { x: PAD, y: TITLE + col2H(6) + col2H(8) + 36, w: 440, h: col2H(5), parentId: 'S3', layout: 'v2', title: '建物管理' },
  S3d: { x: PAD, y: TITLE + col2H(6) + col2H(8) + col2H(5) + 54, w: 440, h: col2H(5), parentId: 'S3', layout: 'v2', title: 'オーナーサービス' },
  S4: { x: X_S4, y: centerY(colH(3)), w: 228, h: colH(3), layout: 'v1', title: '更新' },
  S5: { x: X_S5, y: centerY(colH(5)), w: 228, h: colH(5), layout: 'v1', title: '川下: 解約・退去' },
  S6: { x: 40, y: BAND_Y + BAND_H + 80, w: FULL_W, h: TITLE + NODE_H + PAD, layout: 'h', title: '横断・基盤' },
};

/** レーン内のタスク位置(親レーンからの相対座標) */
const taskPosition = (lane: LaneRect, index: number, count: number): { x: number; y: number } => {
  if (lane.layout === 'h') {
    const hGap = 24;
    const total = count * NODE_W + (count - 1) * hGap;
    const offset = (lane.w - total) / 2;
    return { x: offset + index * (NODE_W + hGap), y: TITLE };
  }
  if (lane.layout === 'v2') {
    const col = index % 2;
    const row = Math.floor(index / 2);
    return { x: PAD + col * (NODE_W + 12), y: TITLE + row * ROW_STEP };
  }
  return { x: PAD, y: TITLE + index * ROW_STEP };
};

export const buildNodes = (): Node[] => {
  const laneNodes: Node[] = Object.entries(LANE_RECTS).map(([id, rect]) => ({
    id,
    type: 'lane',
    position: { x: rect.x, y: rect.y },
    data: { title: rect.title, isWrapper: id === 'S3' },
    width: rect.w,
    height: rect.h,
    style: { width: rect.w, height: rect.h },
    ...(rect.parentId ? { parentId: rect.parentId } : {}),
    draggable: false,
    selectable: false,
    zIndex: 0,
  }));

  const byLane = new Map<string, TaskDef[]>();
  for (const task of TASKS) {
    const list = byLane.get(task.laneId) ?? [];
    byLane.set(task.laneId, [...list, task]);
  }

  const taskNodes: Node[] = TASKS.map((task) => {
    const lane = LANE_RECTS[task.laneId];
    const siblings = byLane.get(task.laneId) ?? [];
    const index = siblings.findIndex((t) => t.id === task.id);
    return {
      id: task.id,
      type: 'task',
      position: taskPosition(lane, index, siblings.length),
      width: NODE_W,
      height: NODE_H,
      data: { ...task, solutions: getSolutions(task.id) },
      parentId: task.laneId,
      draggable: false,
      zIndex: 2,
    };
  });

  return [...laneNodes, ...taskNodes];
};

/** レーン間エッジのハンドル割当 */
const HANDLE_MAP: Record<string, { sourceHandle: string; targetHandle: string }> = {
  'e-s0-s1': { sourceHandle: 'bls', targetHandle: 'tt' },
  'e-s1-s2': { sourceHandle: 'rs', targetHandle: 'lt' },
  'e-s2-s3a': { sourceHandle: 'rs', targetHandle: 'lt' },
  'e-s2-s3b': { sourceHandle: 'rs', targetHandle: 'lt' },
  'e-s2-s3c': { sourceHandle: 'rs', targetHandle: 'lt' },
  'e-s3a-s3d': { sourceHandle: 'rs', targetHandle: 'rt' },
  'e-s3b-s3d': { sourceHandle: 'rs', targetHandle: 'rt' },
  'e-s3c-s3d': { sourceHandle: 'rs', targetHandle: 'rt' },
  'e-s3d-s4': { sourceHandle: 'rs', targetHandle: 'lt' },
  'e-s4-s5': { sourceHandle: 'rs', targetHandle: 'lt' },
  'e-h5-s2': { sourceHandle: 'outb', targetHandle: 'bt' },
  'e-s6-s3a': { sourceHandle: 'ls', targetHandle: 'lt' },
};

export const buildEdges = (): Edge[] =>
  LANE_EDGES.map((def) => {
    const handles = HANDLE_MAP[def.id];
    const isLoop = def.id === 'e-h5-s2';
    return {
      id: def.id,
      source: def.source,
      target: def.target,
      ...handles,
      type: isLoop ? 'loop' : 'smoothstep',
      label: def.label,
      animated: def.animated ?? false,
      style: {
        stroke: isLoop ? '#7c3aed' : def.dashed ? '#94a3b8' : '#64748b',
        strokeWidth: 1.8,
        ...(def.dashed ? { strokeDasharray: '6 4' } : {}),
      },
      labelStyle: { fontSize: 12, fontWeight: 700, fill: isLoop ? '#7c3aed' : '#475569' },
      labelBgStyle: { fill: '#ffffff', fillOpacity: 0.9 },
      ...(def.noArrow
        ? {}
        : {
            markerEnd: {
              type: MarkerType.ArrowClosed,
              width: 16,
              height: 16,
              color: isLoop ? '#7c3aed' : '#64748b',
            },
          }),
      zIndex: 1,
    } satisfies Edge;
  });
