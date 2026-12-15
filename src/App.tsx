// 앱 셸: 상단 바 · 왼쪽 탐색 · 가운데 지도(+코드 보기) · 오른쪽 인스펙터와 에이전트
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { AtlasCanvas, getFlowIndex } from './canvas/AtlasCanvas';
import { nav } from './canvas/nav';
import { emit } from './lib/bus';
import { installGuideB } from './scenario/guideB';
import { installStudy } from './scenario/study';
import { closeCode, openCode, select, setLens, useApp, type Lens } from './state/store';
import { AgentPanel } from './panels/AgentPanel';
import { CodeView } from './panels/CodeView';
import { FilesView } from './panels/FilesView';
import { Inspector } from './panels/Inspector';
import { LeftNav } from './panels/LeftNav';
import { CommandPalette, ContextMenu, GuideCard, Help, PackView, Toast, Tooltip, TourBar } from './panels/Overlays';
import { PerfLab } from './panels/PerfLab';
import { StudyPanel } from './panels/StudyPanel';
import { openPalette, TopBar } from './panels/TopBar';

const LENS_KEYS: Lens[] = ['none', 'feature', 'task', 'ai', 'drift'];

function escape() {
  const s = useApp.getState();
  if (s.menu) return useApp.setState({ menu: null });
  if (s.overlay) return useApp.setState({ overlay: null });
  if (s.codeView) return closeCode();
  if (s.tour) return useApp.setState({ tour: null });
  if (s.impact || s.lens !== 'none') return setLens('none');
  if (s.selectedEdge) return useApp.setState({ selectedEdge: null });
  if (s.openedDoc) return useApp.setState({ openedDoc: null });
  if (s.selected.length) return select([]);
}

function useGlobalKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (useApp.getState().overlay === 'palette') useApp.setState({ overlay: null });
        else openPalette();
        return;
      }
      if (e.key === 'Escape') {
        if (!typing) escape();
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      const s = useApp.getState();
      if (s.overlay && s.overlay !== 'help') return;
      const k = e.key;
      if (k === 'h' || k === 'H') {
        closeCode();
        void nav.home();
      } else if (k === 'u' || k === 'U' || k === 'Backspace') {
        if (s.codeView) closeCode();
        else void nav.up();
      } else if (k === 'Enter' && t?.tagName !== 'BUTTON') {
        const id = s.selected[0];
        if (!id) return;
        const n = getFlowIndex().nodes.get(id);
        if (n?.kind === 'class') openCode(id);
        else void nav.zoomTo(id);
      } else if (k === '[' || k === ']') {
        closeCode();
        void nav.toLevel(Math.max(0, Math.min(3, s.band + (k === ']' ? 1 : -1))));
      } else if (/^[0-4]$/.test(k)) {
        setLens(LENS_KEYS[Number(k)], k === '1' ? s.featureId : null);
      } else if (k === '?') {
        useApp.setState({ overlay: s.overlay === 'help' ? null : 'help' });
      } else if (k === '/') {
        e.preventDefault();
        if (!s.panels.agent) useApp.setState({ panels: { ...s.panels, agent: true } });
        window.setTimeout(() => document.getElementById('composer')?.focus(), 20);
      } else return;
      emit('key', { key: k });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function Side() {
  const panels = useApp((s) => s.panels);
  const [ratio, setRatio] = useState(0.46);
  const ref = useRef<HTMLDivElement>(null);
  const onDown = (e: ReactPointerEvent) => {
    const el = ref.current;
    if (!el) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const move = (ev: PointerEvent) => setRatio(Math.min(0.8, Math.max(0.18, (ev.clientY - r.top) / r.height)));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  if (!panels.right && !panels.agent) return null;
  const both = panels.right && panels.agent;
  return (
    <div className="side" ref={ref}>
      {panels.right && (
        <div className="side-top" style={{ flexBasis: both ? `${ratio * 100}%` : '100%' }}>
          <Inspector />
        </div>
      )}
      {both && <div className="split" onPointerDown={onDown} role="separator" aria-orientation="horizontal" aria-label="패널 높이 조절" />}
      {panels.agent && (
        <div className="side-bot">
          <AgentPanel />
        </div>
      )}
    </div>
  );
}

export function App() {
  useGlobalKeys();
  useEffect(() => installGuideB(), []);
  useEffect(() => installStudy(), []);
  useEffect(() => {
    const w = window.innerWidth;
    if (w < 900) useApp.setState({ panels: { left: false, right: false, agent: false } });
    else if (w < 1180) useApp.setState((s) => ({ panels: { ...s.panels, left: false } }));
  }, []);
  const left = useApp((s) => s.panels.left);
  const overlay = useApp((s) => s.overlay);
  return (
    <div className="app">
      <TopBar />
      <div className="main">
        {left && <LeftNav />}
        <main className="center">
          <AtlasCanvas>
            <CodeView />
            <GuideCard />
            <TourBar />
            <StudyPanel />
            <PerfLab />
          </AtlasCanvas>
        </main>
        <Side />
      </div>
      <Tooltip />
      <ContextMenu />
      <Toast />
      {overlay === 'palette' && <CommandPalette />}
      {overlay === 'pack' && <PackView />}
      {overlay === 'help' && <Help />}
      {overlay === 'files' && <FilesView />}
    </div>
  );
}
