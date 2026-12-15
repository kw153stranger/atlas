// 과제 모드(사용성 검증): 참가자에게 과제 8개를 주고, 성공 여부·시간·조작 수·쉬움 점수(SEQ)를 기록한다.
// 성공은 앱 안 이벤트로 자동 판정한다. 결과는 이 브라우저의 localStorage에만 남고, JSON으로 복사해 모은다.
import { create } from 'zustand';
import { listen } from '../lib/bus';
import { nav } from '../canvas/nav';
import { closeCode, loadSample, openCode, select, setLens, useApp } from '../state/store';
import { isBApplied } from '../agent/scenarioB';

type Ev = { type: string; p: Record<string, unknown> };
export interface StudyTask {
  id: string;
  title: string;
  prompt: string;
  /** 무엇을 보는지 (진행자용) */
  checks: string;
  done: (e: Ev) => boolean;
  setup?: () => void;
}

const home = () => {
  closeCode();
  select([]);
  useApp.setState({ openedDoc: null, impact: null, menu: null });
  window.setTimeout(() => void nav.home(0), 30);
};

export const STUDY_TASKS: StudyTask[] = [
  {
    id: 'find',
    title: '찾아 들어가기',
    prompt: "'포인트 서비스' 안의 '포인트 환불' 컴포넌트를 찾아, 그 안의 클래스가 읽힐 때까지 들어가세요.",
    checks: '줌·더블클릭으로 수준을 내려가는지, 검색을 쓰는지',
    done: ({ type, p }) => type === 'view' && (p.band as number) >= 3 && ((p.path as string[]) ?? []).includes('cmp-point-refund'),
    setup: home,
  },
  {
    id: 'code',
    title: '코드까지',
    prompt: '결제 서비스에서 환불을 실제로 처리하는 메서드의 코드를 여세요.',
    checks: 'L3 클래스 → L4 코드 진입 (PaymentRefundService.refund)',
    done: ({ type, p }) => type === 'open-code' && p.nodeId === 'cls-PaymentRefundService',
    setup: home,
  },
  {
    id: 'back',
    title: '전체로 돌아오기',
    prompt: '코드를 닫고, 시스템 전체가 한 화면에 보이도록 돌아오세요.',
    checks: 'Esc·H·위로 이동·줌 아웃 중 무엇을 쓰는지',
    done: () => {
      const s = useApp.getState();
      return !s.codeView && s.band === 0;
    },
    setup: () => {
      const s = useApp.getState();
      if (!s.codeView) {
        void nav.zoomTo('cmp-pay-refund').then(() => openCode('cls-PaymentRefundService', 'refund'));
      }
    },
  },
  {
    id: 'why',
    title: '이유 찾기',
    prompt: '주문 모듈이 포인트 모듈을 직접 호출하지 않는 이유가 적힌 기록을 찾아 여세요.',
    checks: '결정(ADR-0007)을 인스펙터·검색·배지 중 어디서 찾는지',
    done: ({ type, p }) => type === 'open-decision' && p.id === 'ADR-0007',
    setup: home,
  },
  {
    id: 'blocked',
    title: '막힌 일 찾기',
    prompt: '지금 막혀 있는 일감을 찾아 열고, 무엇을 기다리는지 확인하세요.',
    checks: '일감 렌즈·왼쪽 일감 목록·배지 중 무엇을 쓰는지 (T-120)',
    done: ({ type, p }) => type === 'open-task' && p.id === 'T-120',
    setup: () => {
      home();
      setLens('none');
    },
  },
  {
    id: 'lens',
    title: '진행 상황 보기',
    prompt: '진행 중이거나 막힌 일이 지도 어디에 몰려 있는지 한눈에 보세요.',
    checks: '렌즈를 발견하는지 (일감 렌즈)',
    done: ({ type, p }) => type === 'lens' && p.lens === 'task',
    setup: () => {
      home();
      setLens('none');
    },
  },
  {
    id: 'history',
    title: 'AI 기록',
    prompt: 'PG 환불 재시도를 조사할 때 AI가 무엇을 했는지, 그 기록을 찾아 여세요.',
    checks: 'AI 작업 기록을 노드·검색·왼쪽 목록 중 어디서 찾는지',
    done: ({ type, p }) => type === 'open-session' && p.id === 'S-2026-09-03-pg-refund-retry',
    setup: home,
  },
  {
    id: 'instruct',
    title: '지시하고 승인',
    prompt: "주문 취소 쪽 노드를 골라 에이전트에게 '부분 취소 지원해줘'라고 지시하고, 계획을 확인해 승인하세요.",
    checks: '맥락 선택 → 지시 → 영향 표시 이해 → 계획 승인',
    done: ({ type, p }) => type === 'agent-approved' && p.scenario === 'B',
    setup: () => {
      if (isBApplied()) loadSample();
      home();
    },
  },
];

export interface TaskResult {
  id: string;
  title: string;
  outcome: 'auto' | 'self' | 'gave-up';
  ms: number;
  clicks: number;
  wheels: number;
  keys: number;
  searches: number;
  seq?: number;
  note?: string;
}

interface StudyState {
  open: boolean;
  participant: string;
  startedAt: string | null;
  current: number; // 지금 과제 번호
  running: boolean;
  t0: number;
  counts: { clicks: number; wheels: number; keys: number; searches: number };
  pendingRating: TaskResult | null;
  results: TaskResult[];
  comment: string;
}

const KEY = 'atlas-proto-study-v1';

function load(): Partial<StudyState> {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return {};
    const v = JSON.parse(raw);
    return { participant: v.participant ?? 'P1', results: v.results ?? [], current: v.current ?? 0, comment: v.comment ?? '', startedAt: v.startedAt ?? null };
  } catch {
    return {};
  }
}

export const useStudy = create<StudyState>(() => ({
  open: false,
  participant: 'P1',
  startedAt: null,
  current: 0,
  running: false,
  t0: 0,
  counts: { clicks: 0, wheels: 0, keys: 0, searches: 0 },
  pendingRating: null,
  results: [],
  comment: '',
  ...load(),
}));

function save() {
  const s = useStudy.getState();
  try {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ participant: s.participant, results: s.results, current: s.current, comment: s.comment, startedAt: s.startedAt }),
    );
  } catch {
    /* 저장소를 못 쓰는 환경: 화면에만 남는다 */
  }
}
useStudy.subscribe(save);

export function startTask(i = useStudy.getState().current) {
  const task = STUDY_TASKS[i];
  if (!task) return;
  task.setup?.();
  useStudy.setState((s) => ({
    current: i,
    running: true,
    t0: performance.now(),
    counts: { clicks: 0, wheels: 0, keys: 0, searches: 0 },
    pendingRating: null,
    startedAt: s.startedAt ?? new Date().toISOString(),
  }));
}

export function endTask(outcome: TaskResult['outcome']) {
  const s = useStudy.getState();
  if (!s.running) return;
  const task = STUDY_TASKS[s.current];
  const r: TaskResult = {
    id: task.id,
    title: task.title,
    outcome,
    ms: Math.round(performance.now() - s.t0),
    ...s.counts,
  };
  useStudy.setState({ running: false, pendingRating: r });
}

export function rateTask(seq: number, note: string) {
  const s = useStudy.getState();
  if (!s.pendingRating) return;
  const r = { ...s.pendingRating, seq, note: note.trim() || undefined };
  const results = [...s.results.filter((x) => x.id !== r.id), r];
  useStudy.setState({ results, pendingRating: null, current: Math.min(STUDY_TASKS.length, s.current + 1) });
}

export function resetStudy() {
  useStudy.setState({ results: [], current: 0, running: false, pendingRating: null, startedAt: null, comment: '' });
}

export function studyJson() {
  const s = useStudy.getState();
  return JSON.stringify(
    {
      format: 'atlas-proto-study/1',
      participant: s.participant,
      startedAt: s.startedAt,
      exportedAt: new Date().toISOString(),
      screen: `${window.innerWidth}×${window.innerHeight}`,
      tasks: s.results,
      summary: {
        success: s.results.filter((r) => r.outcome !== 'gave-up').length,
        autoDetected: s.results.filter((r) => r.outcome === 'auto').length,
        total: STUDY_TASKS.length,
        meanSeq: s.results.length ? Math.round((s.results.reduce((a, r) => a + (r.seq ?? 0), 0) / s.results.length) * 10) / 10 : null,
      },
      comment: s.comment,
    },
    null,
    2,
  );
}

/** 앱 시작 때 한 번 붙인다: 조작 수를 세고, 과제 성공을 감지한다 */
export function installStudy() {
  const off = listen((type, p) => {
    const s = useStudy.getState();
    if (!s.running) return;
    if (type === 'palette-open') useStudy.setState({ counts: { ...s.counts, searches: s.counts.searches + 1 } });
    const task = STUDY_TASKS[s.current];
    if (task?.done({ type, p })) endTask('auto');
  });
  let lastWheel = 0;
  const onDown = (e: PointerEvent) => {
    const s = useStudy.getState();
    if ((e.target as Element | null)?.closest?.('.study')) return; // 과제 패널 자체 클릭은 세지 않는다
    if (s.running) useStudy.setState({ counts: { ...s.counts, clicks: s.counts.clicks + 1 } });
  };
  const onWheel = () => {
    const s = useStudy.getState();
    const now = performance.now();
    // 연속된 휠 입력은 한 번의 줌 동작으로 센다
    if (s.running && now - lastWheel > 350) useStudy.setState({ counts: { ...s.counts, wheels: s.counts.wheels + 1 } });
    lastWheel = now;
  };
  const onKey = (e: KeyboardEvent) => {
    const s = useStudy.getState();
    if ((e.target as Element | null)?.closest?.('.study')) return;
    if (s.running && !e.repeat) useStudy.setState({ counts: { ...s.counts, keys: s.counts.keys + 1 } });
  };
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('wheel', onWheel, { capture: true, passive: true });
  window.addEventListener('keydown', onKey, true);
  return () => {
    off();
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('wheel', onWheel, true);
    window.removeEventListener('keydown', onKey, true);
  };
}
