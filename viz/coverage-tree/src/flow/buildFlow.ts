import type { Edge, Node } from '@xyflow/react';
import { MarkerType } from '@xyflow/react';
import { LANE_EDGES, TASKS } from '../data/coverage';
import { getSolutions } from '../data/solutions';
import type { Solution, TaskDef } from '../data/types';
import { SOLUTION_LABEL } from '../data/types';

/* ── カード寸法(TaskNode の CSS と対応)──────────────────
 * カードは「上段: 業務(ラベル + ステータス)/ 下段: 解決手段(分類 + 具体名)」の
 * 2 段構成。下段の行数がタスクごとに異なるため、テキスト量から
 * ノード高さを決定論的に見積もり、レーンレイアウトを再計算する。
 */
export const NODE_W = 250;
const BORDER_W = 2;
const CARD_PAD_X = 9;
const INNER_W = NODE_W - BORDER_W * 2 - CARD_PAD_X * 2; // 228
const BADGE_W = 26;
const LABEL_FONT = 12.5;
const BODY_FONT = 11;
const LABEL_LINE_H = 17;
const SUB_LINE_H = 15;
const ITEM_LINE_H = 16;
const ITEM_MARGIN = 5;
const HEAD_PAD_V = 15;
const SOL_PAD_V = 10;
const DIVIDER_H = 1;
const HEIGHT_SAFETY = 4;
const TAG_EXTRA_W = 16; // 分類タグの左右 padding + 右マージン

/** 全角 ≈ fontPx × 1.05 / 半角 ≈ fontPx × 0.6 の保守的な文字幅見積もり */
const charW = (ch: string, fontPx: number): number =>
  ch.charCodeAt(0) > 0xff ? fontPx * 1.05 : fontPx * 0.6;

const textW = (text: string, fontPx: number): number =>
  [...text].reduce((sum, ch) => sum + charW(ch, fontPx), 0);

const lineCount = (px: number, widthPx: number): number =>
  Math.max(1, Math.ceil(px / widthPx));

const headerHeight = (task: TaskDef): number => {
  const labelLines = lineCount(textW(task.label, LABEL_FONT), INNER_W - BADGE_W);
  const subLines = task.sub ? lineCount(textW(task.sub, BODY_FONT), INNER_W - BADGE_W) : 0;
  return HEAD_PAD_V + labelLines * LABEL_LINE_H + (subLines > 0 ? subLines * SUB_LINE_H + 2 : 0);
};

const solutionLines = (solution: Solution): number => {
  const tagW = textW(SOLUTION_LABEL[solution.kind], BODY_FONT) + TAG_EXTRA_W;
  return lineCount(tagW + textW(solution.detail, BODY_FONT), INNER_W);
};

const nodeHeight = (task: TaskDef): number => {
  const solutions = getSolutions(task.id);
  const itemsH = solutions.reduce(
    (sum, s) => sum + solutionLines(s) * ITEM_LINE_H + ITEM_MARGIN,
    0,
  );
  return (
    headerHeight(task) + DIVIDER_H + SOL_PAD_V + Math.max(itemsH, ITEM_LINE_H) + HEIGHT_SAFETY
  );
};

/* ── レーンレイアウト ──────────────────────────────── */
const GAP = 16; // 縦方向のノード間隔
const H_GAP = 24; // 横並びレーンのノード間隔
const V2_GAP = 12; // 2 列レーンの列間隔
const PAD = 14;
const TITLE = 38;
const COL_GAP = 100;
const SUBLANE_GAP = 18;

const LANE_W_V1 = PAD * 2 + NODE_W; // 278
const LANE_W_V2 = PAD * 2 + NODE_W * 2 + V2_GAP; // 540

// 列 X 座標(川上 → 川下)
const X_S1 = 40;
const X_S2 = X_S1 + LANE_W_V1 + COL_GAP;
const X_S3 = X_S2 + LANE_W_V1 + COL_GAP;
const WRAP_W = LANE_W_V2 + PAD * 2;
const X_S4 = X_S3 + WRAP_W + COL_GAP;
const X_S5 = X_S4 + LANE_W_V1 + COL_GAP;
const FULL_W = X_S5 + LANE_W_V1 - X_S1;

const NODE_HEIGHTS = new Map<string, number>(TASKS.map((t) => [t.id, nodeHeight(t)]));

const byLane = new Map<string, TaskDef[]>();
for (const task of TASKS) {
  const list = byLane.get(task.laneId) ?? [];
  byLane.set(task.laneId, [...list, task]);
}

const laneHeights = (laneId: string): number[] =>
  (byLane.get(laneId) ?? []).map((t) => NODE_HEIGHTS.get(t.id) ?? 0);

interface Placement {
  pos: { x: number; y: number }[];
  h: number;
}

/** 縦 1 列 */
const placeV1 = (hs: number[]): Placement => {
  let y = TITLE;
  const pos = hs.map((h) => {
    const p = { x: PAD, y };
    y += h + GAP;
    return p;
  });
  return { pos, h: y - GAP + PAD };
};

/** 縦 2 列(行高は左右の最大値) */
const placeV2 = (hs: number[]): Placement => {
  let y = TITLE;
  const pos: { x: number; y: number }[] = [];
  for (let i = 0; i < hs.length; i += 2) {
    pos.push({ x: PAD, y });
    if (i + 1 < hs.length) pos.push({ x: PAD + NODE_W + V2_GAP, y });
    y += Math.max(hs[i], hs[i + 1] ?? 0) + GAP;
  }
  return { pos, h: y - GAP + PAD };
};

/** 横並び(中央寄せ・上端揃え) */
const placeH = (hs: number[], laneW: number): Placement => {
  const total = hs.length * NODE_W + (hs.length - 1) * H_GAP;
  const offset = (laneW - total) / 2;
  const pos = hs.map((_, i) => ({ x: offset + i * (NODE_W + H_GAP), y: TITLE }));
  return { pos, h: TITLE + Math.max(...hs) + PAD };
};

const s0 = placeH(laneHeights('S0'), FULL_W);
const s1 = placeV1(laneHeights('S1'));
const s2 = placeV1(laneHeights('S2'));
const s3a = placeV2(laneHeights('S3a'));
const s3b = placeV2(laneHeights('S3b'));
const s3c = placeV2(laneHeights('S3c'));
const s3d = placeV2(laneHeights('S3d'));
const s4 = placeV1(laneHeights('S4'));
const s5 = placeV1(laneHeights('S5'));
const s6 = placeH(laneHeights('S6'), FULL_W);

const S0_Y = 20;
const BAND_Y = S0_Y + s0.h + 70;
const BAND_H = TITLE + s3a.h + s3b.h + s3c.h + s3d.h + SUBLANE_GAP * 3 + PAD;
const BAND_BOTTOM = BAND_Y + BAND_H;

/** 再募集ループエッジが通る回廊の Y 座標(バンド下端と S6 上端の間) */
export const LOOP_CORRIDOR_Y = BAND_BOTTOM + 45;
const S6_Y = BAND_BOTTOM + 90;

const centerY = (h: number): number => BAND_Y + Math.max((BAND_H - h) / 2, 0);

interface LaneRect {
  x: number;
  y: number;
  w: number;
  h: number;
  parentId?: string;
  title: string;
}

const LANE_RECTS: Record<string, LaneRect> = {
  S0: { x: X_S1, y: S0_Y, w: FULL_W, h: s0.h, title: '経営レイヤー' },
  S1: { x: X_S1, y: centerY(s1.h), w: LANE_W_V1, h: s1.h, title: '川上: 受託(管理戸数を増やす)' },
  S2: { x: X_S2, y: centerY(s2.h), w: LANE_W_V1, h: s2.h, title: '募集・リーシング' },
  S3: { x: X_S3, y: BAND_Y, w: WRAP_W, h: BAND_H, title: '入居中' },
  S3a: { x: PAD, y: TITLE, w: LANE_W_V2, h: s3a.h, parentId: 'S3', title: '収納管理' },
  S3b: { x: PAD, y: TITLE + s3a.h + SUBLANE_GAP, w: LANE_W_V2, h: s3b.h, parentId: 'S3', title: '入居者サポート' },
  S3c: { x: PAD, y: TITLE + s3a.h + s3b.h + SUBLANE_GAP * 2, w: LANE_W_V2, h: s3c.h, parentId: 'S3', title: '建物管理' },
  S3d: { x: PAD, y: TITLE + s3a.h + s3b.h + s3c.h + SUBLANE_GAP * 3, w: LANE_W_V2, h: s3d.h, parentId: 'S3', title: 'オーナーサービス' },
  S4: { x: X_S4, y: centerY(s4.h), w: LANE_W_V1, h: s4.h, title: '更新' },
  S5: { x: X_S5, y: centerY(s5.h), w: LANE_W_V1, h: s5.h, title: '川下: 解約・退去' },
  S6: { x: X_S1, y: S6_Y, w: FULL_W, h: s6.h, title: '横断・基盤' },
};

const PLACEMENTS: Record<string, Placement> = {
  S0: s0,
  S1: s1,
  S2: s2,
  S3a: s3a,
  S3b: s3b,
  S3c: s3c,
  S3d: s3d,
  S4: s4,
  S5: s5,
  S6: s6,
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

  const taskNodes: Node[] = TASKS.map((task) => {
    const siblings = byLane.get(task.laneId) ?? [];
    const index = siblings.findIndex((t) => t.id === task.id);
    const placement = PLACEMENTS[task.laneId];
    const height = NODE_HEIGHTS.get(task.id) ?? 0;
    return {
      id: task.id,
      type: 'task',
      position: placement.pos[index],
      width: NODE_W,
      height,
      data: { ...task, solutions: getSolutions(task.id), nodeH: height },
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
