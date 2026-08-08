export type Status = 'ok' | 'part' | 'no';

export interface TaskNodeData {
  /** 業務名(主ラベル) */
  label: string;
  /** ラベル補足(Mermaid 図の <br/> 以下を原文どおり) */
  sub?: string;
  status: Status;
  laneId: string;
  /** 説明 */
  description: string;
  /** 根拠(法定条文・日管協87メソッド・調査由来) */
  basis: string;
  /** CRM での対応(オブジェクト・機能名) */
  crm: string;
}

export interface TaskDef extends TaskNodeData {
  id: string;
}

export interface LaneDef {
  id: string;
  title: string;
  /** 親レーン(入居中サブレーン用) */
  parentId?: string;
}

export const STATUS_LABEL: Record<Status, string> = {
  ok: '実装済み',
  part: '一部実装・実装中',
  no: '未実装',
};

export const STATUS_BADGE: Record<Status, string> = {
  ok: '◎',
  part: '△',
  no: '✕',
};

export const STATUS_FILL: Record<Status, string> = {
  ok: '#c8e6c9',
  part: '#fff9c4',
  no: '#ffcdd2',
};

export const STATUS_STROKE: Record<Status, string> = {
  ok: '#2e7d32',
  part: '#f9a825',
  no: '#c62828',
};

export const STATUS_TEXT: Record<Status, string> = {
  ok: '#1b5e20',
  part: '#795500',
  no: '#8e0000',
};

/** 解決手段の分類 */
export type SolutionKind = 'crm' | 'bot' | 'saas' | 'tbd';

export interface Solution {
  kind: SolutionKind;
  /** 具体名(オブジェクト / Flow / AWS サービス / 外注市場・SaaS 名など) */
  detail: string;
}

export const SOLUTION_LABEL: Record<SolutionKind, string> = {
  crm: 'CRM実装',
  bot: 'AIボット予定',
  saas: '外注/専門SaaS',
  tbd: '未定',
};

export const SOLUTION_SHORT: Record<SolutionKind, string> = {
  crm: 'CRM',
  bot: 'AI',
  saas: '外注',
  tbd: '未定',
};

export const SOLUTION_COLOR: Record<SolutionKind, string> = {
  crm: '#1d4ed8',
  bot: '#7c3aed',
  saas: '#0f766e',
  tbd: '#64748b',
};
