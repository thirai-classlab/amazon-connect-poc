import { useState } from 'react';
import { MapView } from './components/MapView';
import { OrgView } from './components/OrgView';
import { PocView } from './components/PocView';
import { SummaryView } from './components/SummaryView';
import { TASKS } from './data/coverage';
import './App.css';

type Tab = 'map' | 'org' | 'summary' | 'poc';

const TABS: { key: Tab; label: string }[] = [
  { key: 'map', label: 'プロセスマップ' },
  { key: 'org', label: '組織階層 × 業務' },
  { key: 'summary', label: 'カバレッジ集計・ギャップ' },
  { key: 'poc', label: 'PoC の位置づけ・出典' },
];

const okCount = TASKS.filter((t) => t.status === 'ok').length;
const partCount = TASKS.filter((t) => t.status === 'part').length;
const noCount = TASKS.filter((t) => t.status === 'no').length;
const total = TASKS.length;
const fullRate = Math.round((okCount / total) * 100);
const partialRate = Math.round(((okCount + partCount) / total) * 100);

export default function App() {
  const [tab, setTab] = useState<Tab>('map');

  return (
    <div className="app">
      <header className="app-header">
        <div className="header-top">
          <h1 className="app-title">管理会社 業務カバレッジマップ</h1>
          <div className="chips">
            <span className="chip chip-ok">◎ 実装済 {okCount}</span>
            <span className="chip chip-part">△ 一部 {partCount}</span>
            <span className="chip chip-no">✕ 未実装 {noCount}</span>
            <span className="chip chip-rate">
              カバー率: 完全 {fullRate}% / 部分含む {partialRate}%
            </span>
          </div>
        </div>
        <nav className="tabs" role="tablist" aria-label="ビュー切替">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              className={`tab${tab === t.key ? ' active' : ''}`}
              onClick={() => setTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>
      <main className="app-main">
        {tab === 'map' && <MapView />}
        {tab === 'org' && <OrgView />}
        {tab === 'summary' && <SummaryView />}
        {tab === 'poc' && <PocView />}
      </main>
    </div>
  );
}
