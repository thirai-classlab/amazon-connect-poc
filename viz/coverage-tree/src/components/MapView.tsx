import { useEffect, useState } from 'react';
import { Background, Controls, MiniMap, ReactFlow, useNodesState } from '@xyflow/react';
import type { NodeMouseHandler } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { TASKS } from '../data/coverage';
import { getSolutions } from '../data/solutions';
import type { SolutionKind, Status, TaskDef } from '../data/types';
import { SOLUTION_COLOR, STATUS_FILL, STATUS_LABEL, STATUS_STROKE } from '../data/types';
import { buildEdges, buildNodes } from '../flow/buildFlow';
import { LaneNode } from '../flow/LaneNode';
import { LoopEdge } from '../flow/LoopEdge';
import { TaskNode } from '../flow/TaskNode';
import { Drawer } from './Drawer';

const nodeTypes = { lane: LaneNode, task: TaskNode };
const edgeTypes = { loop: LoopEdge };

type StatusFilter = 'all' | Status;
type SolutionFilter = 'all' | SolutionKind;

const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'すべて' },
  { key: 'ok', label: '◎ 実装済' },
  { key: 'part', label: '△ 一部' },
  { key: 'no', label: '✕ 未実装' },
];

const SOLUTION_FILTERS: { key: SolutionFilter; label: string; color?: string }[] = [
  { key: 'all', label: 'すべて' },
  { key: 'crm', label: 'CRM実装', color: SOLUTION_COLOR.crm },
  { key: 'bot', label: 'AIボット予定', color: SOLUTION_COLOR.bot },
  { key: 'saas', label: '外注/専門SaaS', color: SOLUTION_COLOR.saas },
  { key: 'tbd', label: '未定', color: SOLUTION_COLOR.tbd },
];

const BASE_EDGES = buildEdges();
const BASE_NODES = buildNodes();

export function MapView() {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [solutionFilter, setSolutionFilter] = useState<SolutionFilter>('all');
  const [selected, setSelected] = useState<TaskDef | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState(BASE_NODES);

  useEffect(() => {
    setNodes((current) =>
      current.map((node) => {
        if (node.type !== 'task') return node;
        const status = (node.data as { status: Status }).status;
        const kinds = getSolutions(node.id).map((s) => s.kind);
        const dimmedByStatus = statusFilter !== 'all' && status !== statusFilter;
        const dimmedBySolution = solutionFilter !== 'all' && !kinds.includes(solutionFilter);
        return {
          ...node,
          data: { ...node.data, dimmed: dimmedByStatus || dimmedBySolution },
        };
      }),
    );
  }, [statusFilter, solutionFilter, setNodes]);

  const handleNodeClick: NodeMouseHandler = (_event, node) => {
    if (node.type !== 'task') return;
    const task = TASKS.find((t) => t.id === node.id) ?? null;
    setSelected(task);
  };

  return (
    <div className="map-wrap">
      <div className="map-toolbar">
        <div className="filter-groups">
          <div className="filter-row">
            <span className="filter-label">カバレッジ</span>
            <div className="filter-group" role="group" aria-label="カバレッジフィルタ">
              {STATUS_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={`filter-btn${statusFilter === f.key ? ' active' : ''}`}
                  onClick={() => setStatusFilter(f.key)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <div className="filter-row">
            <span className="filter-label">解決手段</span>
            <div className="filter-group" role="group" aria-label="解決手段フィルタ">
              {SOLUTION_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={`filter-btn${solutionFilter === f.key ? ' active' : ''}`}
                  style={
                    solutionFilter === f.key && f.color
                      ? { background: f.color, borderColor: f.color }
                      : undefined
                  }
                  onClick={() => setSolutionFilter(f.key)}
                >
                  {f.color && <i className="filter-dot" style={{ background: solutionFilter === f.key ? '#ffffff' : f.color }} />}
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="legend">
          <span className="legend-item">
            <i className="swatch" style={{ background: STATUS_FILL.ok, borderColor: STATUS_STROKE.ok }} />
            🟩 {STATUS_LABEL.ok}
          </span>
          <span className="legend-item">
            <i className="swatch" style={{ background: STATUS_FILL.part, borderColor: STATUS_STROKE.part }} />
            🟨 {STATUS_LABEL.part}
          </span>
          <span className="legend-item">
            <i className="swatch" style={{ background: STATUS_FILL.no, borderColor: STATUS_STROKE.no }} />
            🟥 {STATUS_LABEL.no}
          </span>
          <span className="legend-hint">ノードをクリックすると詳細を表示</span>
        </div>
      </div>
      <div className="flow-area">
        <ReactFlow
          nodes={nodes}
          edges={BASE_EDGES}
          onNodesChange={onNodesChange}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodeClick={handleNodeClick}
          onPaneClick={() => setSelected(null)}
          fitView
          minZoom={0.15}
          maxZoom={2}
          nodesDraggable={false}
          nodesConnectable={false}
        >
          <Background color="#e2e8f0" gap={24} />
          <Controls showInteractive={false} />
          <MiniMap
            pannable
            zoomable
            bgColor="#f8fafc"
            maskColor="rgba(226, 232, 240, 0.5)"
            nodeColor={(node) =>
              node.type === 'task' ? STATUS_FILL[(node.data as { status: Status }).status] : '#e2e8f0'
            }
            nodeStrokeColor={(node) =>
              node.type === 'task' ? STATUS_STROKE[(node.data as { status: Status }).status] : '#94a3b8'
            }
            nodeStrokeWidth={4}
          />
        </ReactFlow>
        <Drawer task={selected} onClose={() => setSelected(null)} />
      </div>
    </div>
  );
}
