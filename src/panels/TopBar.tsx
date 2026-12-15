// 상단 바: 프로젝트 · 지금 보고 있는 위치(브레드크럼) · 검색 · 렌즈 · 시나리오와 도구
import { Fragment, useEffect, useRef, useState } from 'react';
import { nav } from '../canvas/nav';
import { emit } from '../lib/bus';
import { startScenarioA } from '../agent/scenarioA';
import { startScenarioB } from '../scenario/guideB';
import { useStudy } from '../scenario/study';
import { closeCode, loadSample, setLens, useApp, type Lens } from '../state/store';
import { useFloat } from './float';
import { Kbd, MOD, useFlowIndex } from './common';

const LENSES: { id: Lens; label: string; key: string; hint: string }[] = [
  { id: 'none', label: '끄기', key: '0', hint: '렌즈 끄기' },
  { id: 'feature', label: '기능', key: '1', hint: '한 기능이 지나가는 노드와 순서' },
  { id: 'task', label: '일감', key: '2', hint: '일감 상태로 색칠 (막힘·진행 중·할 일·완료)' },
  { id: 'ai', label: 'AI 작업', key: '3', hint: 'AI 작업 기록이 있는 곳' },
  { id: 'drift', label: '드리프트', key: '4', hint: '설계와 코드가 다른 곳' },
];

export function openPalette() {
  useApp.setState({ overlay: 'palette', menu: null });
  emit('palette-open', {});
}

function Menu({ label, children, className }: { label: React.ReactNode; children: (close: () => void) => React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className={`menu ${className ?? ''}`} ref={ref}>
      <button
        className={open ? 'on' : ''}
        aria-expanded={open}
        onClick={(e) => {
          // 상단 바가 가로로 스크롤될 수 있어서 팝업은 화면 기준(fixed)으로 띄운다
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ left: Math.min(r.left, window.innerWidth - 330), top: r.bottom + 4 });
          setOpen(!open);
        }}
      >
        {label}
      </button>
      {open && (
        <div className="menu-pop" style={{ left: Math.max(8, at.left), top: at.top }}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function TopBar() {
  const idx = useFlowIndex();
  const focusPath = useApp((s) => s.focusPath);
  const codeView = useApp((s) => s.codeView);
  const lens = useApp((s) => s.lens);
  const featureId = useApp((s) => s.featureId);
  const datasetLabel = useApp((s) => s.datasetLabel);
  const dataset = useApp((s) => s.dataset);
  const panels = useApp((s) => s.panels);
  const meta = useApp((s) => s.project.meta);
  const studyOpen = useStudy((s) => s.open);
  const perfOpen = useFloat((s) => s.perf);

  const crumbs = focusPath.filter((id) => idx.nodes.has(id));
  const codeNode = codeView ? idx.nodes.get(codeView.nodeId) : null;

  // 경로가 길면 앞쪽을 "…"로 접는다 (코드를 열었을 땐 한 단계 더 접는다)
  const keep = codeNode ? 1 : 2;
  const hidden = crumbs.length > keep ? crumbs.slice(0, crumbs.length - keep) : [];
  const shown = crumbs.slice(hidden.length);
  return (
    <header className="topbar">
      <div className="brand" title="Atlas 프로토타입 — 설계와 개발 지식을 한 장의 지도에">
        <span className="logo">ATLAS</span>
        <span className="proto">프로토타입</span>
      </div>
      <Menu
        className="dataset"
        label={
          <>
            <span className="dname">{meta.name ?? datasetLabel}</span>
            <span className="dlabel">{datasetLabel}</span>
          </>
        }
      >
        {(close) => (
          <>
            <button
              onClick={() => {
                loadSample();
                useApp.setState({ scenario: null });
                close();
              }}
            >
              예제 다시 불러오기 <small>커머스 플랫폼 · 노드 67</small>
            </button>
            <button
              onClick={() => {
                useApp.setState({ overlay: 'files' });
                close();
              }}
            >
              .atlas 파일 보기 · 폴더 열기 <small>바뀐 파일 비교, 로컬 폴더 열기/저장</small>
            </button>
            <button
              onClick={() => {
                useFloat.setState({ perf: true });
                close();
              }}
            >
              성능 실험 데이터 <small>노드 500 ~ 10,000개</small>
            </button>
          </>
        )}
      </Menu>

      <nav className="crumbs top" aria-label="지금 보고 있는 위치">
        <button onClick={() => void nav.home()} className={crumbs.length === 0 && !codeNode ? 'here' : ''} title="전체 보기 (H)">
          전체
        </button>
        {hidden.length > 0 && (
          <>
            <span className="sep">›</span>
            <button
              title={hidden.map((id) => idx.nodes.get(id)?.label).join(' › ')}
              onClick={() => (closeCode(), void nav.zoomTo(hidden[hidden.length - 1]))}
            >
              …
            </button>
          </>
        )}
        {shown.map((id, i) => (
          <Fragment key={id}>
            <span className="sep">›</span>
            <button className={i === shown.length - 1 && !codeNode ? 'here' : ''} onClick={() => (closeCode(), void nav.zoomTo(id))}>
              {idx.nodes.get(id)?.label}
            </button>
          </Fragment>
        ))}
        {codeNode && (
          <>
            <span className="sep">›</span>
            <button className="here mono" onClick={() => undefined}>
              {codeNode.label}
              {codeView?.symbol ? `.${codeView.symbol}` : ''} <span className="lv">L4</span>
            </button>
          </>
        )}
      </nav>

      <button className="search" onClick={openPalette} title={`노드·위키·결정·일감·AI 기록 검색 (${MOD}+K)`}>
        <span>검색</span>
        <Kbd>{MOD}K</Kbd>
      </button>

      <div className="lens" role="group" aria-label="렌즈">
        <span className="lens-l">렌즈</span>
        {LENSES.map((l) => (
          <button
            key={l.id}
            className={lens === l.id ? 'on' : ''}
            title={`${l.hint} (${l.key})`}
            aria-pressed={lens === l.id}
            onClick={() => setLens(l.id, l.id === 'feature' ? featureId : null)}
          >
            {l.label}
          </button>
        ))}
        {lens === 'feature' && (
          <select
            value={featureId ?? ''}
            onChange={(e) => {
              setLens('feature', e.target.value);
              const f = idx.features.find((x) => x.id === e.target.value);
              if (f) void nav.fitIds(f.steps);
            }}
            aria-label="기능 고르기"
          >
            {idx.features.map((f) => (
              <option key={f.id} value={f.id}>
                {f.title}
              </option>
            ))}
          </select>
        )}
      </div>

      <span className="grow" />

      <Menu className="scen" label="시나리오">
        {(close) => (
          <>
            <button
              onClick={() => {
                startScenarioB();
                close();
              }}
            >
              B · 원안 예시: 지도에서 코드까지 <small>전체 → 컴포넌트 → 클래스 → 코드 → "부분 취소" 지시</small>
            </button>
            <button
              onClick={() => {
                startScenarioA();
                close();
              }}
            >
              A · 새 기능 만들기: 포인트 환불 <small>자료 → 위키 → 설계 초안 → 결정 → 일감 → 구현 → 기록</small>
            </button>
            {dataset === 'scenarioA' && (
              <button
                onClick={() => {
                  loadSample();
                  useApp.setState({ scenario: null });
                  close();
                }}
              >
                시나리오 끝내고 예제로 <small>지도를 원래대로</small>
              </button>
            )}
          </>
        )}
      </Menu>
      <button className={studyOpen ? 'on' : ''} onClick={() => useStudy.setState({ open: !studyOpen })} title="사용성 검증용 과제 8개">
        과제 모드
      </button>
      <button className={perfOpen ? 'on' : ''} onClick={() => useFloat.setState({ perf: !perfOpen })} title="큰 지도 성능 측정 (기술 검증)">
        성능
      </button>
      <button onClick={() => useApp.setState({ overlay: 'files' })} title=".atlas 폴더의 파일과 바뀐 내용">
        파일
      </button>
      <button onClick={() => useApp.setState({ overlay: 'help' })} title="도움말 (?)" aria-label="도움말">
        ?
      </button>
      <div className="paneltoggles" role="group" aria-label="패널">
        <button className={panels.left ? 'on' : ''} onClick={() => useApp.setState({ panels: { ...panels, left: !panels.left } })} title="왼쪽 탐색 패널">
          탐색
        </button>
        <button className={panels.right ? 'on' : ''} onClick={() => useApp.setState({ panels: { ...panels, right: !panels.right } })} title="인스펙터">
          인스펙터
        </button>
        <button className={panels.agent ? 'on' : ''} onClick={() => useApp.setState({ panels: { ...panels, agent: !panels.agent } })} title="에이전트">
          에이전트
        </button>
      </div>
    </header>
  );
}
