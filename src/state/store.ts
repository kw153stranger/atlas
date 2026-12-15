// 앱 상태 (zustand). 프로젝트 데이터(.atlas 모델)와 화면 상태, 에이전트 대화를 함께 둔다.
import { create } from 'zustand';
import { withMeta } from '../atlas/frontmatter';
import { buildIndex, parseAtlas, serializeAtlas } from '../atlas/format';
import { sampleAtlasFiles, sampleCode } from '../atlas/sample';
import type { AtlasIndex, AtlasProject, CanvasEdge, CanvasNode, FmValue, MdDoc, TaskStatus } from '../atlas/types';
import { emit } from '../lib/bus';

export type Lens = 'none' | 'feature' | 'task' | 'ai' | 'drift';
export type InspectorTab = 'wiki' | 'sources' | 'tasks' | 'decisions' | 'sessions' | 'code';
export type Mark = 'added' | 'modified' | 'deleted' | 'impact' | 'changed';
export type Autonomy = 'suggest' | 'approve' | 'auto';
export type Overlay = null | 'palette' | 'files' | 'perf' | 'study' | 'help' | 'pack';
export type DocRef = { kind: 'decision' | 'session' | 'task' | 'source'; id: string };

export interface Choice {
  id: string;
  label: string;
  hint?: string;
}
export interface PlanFile {
  path: string;
  op: '+' | '~' | '-';
  note?: string;
}
export interface PlanCard {
  title: string;
  steps: string[];
  files: PlanFile[];
  checks: { level: 'ok' | 'warn' | 'info'; text: string }[];
  tokensIn: number;
  tokensOut: number;
  outOfScope?: string;
  approveLabel?: string;
}
export interface ResultCard {
  title: string;
  lines: string[];
  actions: { id: string; label: string }[];
}
export interface ChatMsg {
  id: number;
  role: 'user' | 'agent' | 'system' | 'tool';
  text: string;
  detail?: string;
  contextIds?: string[];
  choices?: Choice[];
  chosen?: string;
  plan?: PlanCard;
  planState?: 'pending' | 'approved' | 'rejected' | 'auto';
  card?: ResultCard;
  diff?: { path: string; before: string; after: string };
  stream?: boolean;
}
export interface LogLine {
  id: number;
  kind: 'run' | 'ok' | 'warn' | 'tool' | 'info';
  text: string;
}

export interface GhostState {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  members: Record<string, string[]>; // nodeId → 추가 예정 멤버
}

export type Dataset = 'sample' | 'scenarioA' | 'stress' | 'folder';

interface AppState {
  dataset: Dataset;
  datasetLabel: string;
  project: AtlasProject;
  code: Record<string, string>;
  baseFiles: Record<string, string>;
  baseCode: Record<string, string>;
  version: number;
  // 화면
  selected: string[];
  selectedEdge: string | null;
  hover: { id: string; x: number; y: number } | null;
  inspectorTab: InspectorTab;
  openedDoc: DocRef | null;
  codeView: { nodeId: string; path?: string; symbol?: string } | null;
  lens: Lens;
  featureId: string | null;
  impact: { nodeId: string; ids: string[] } | null;
  layers: { labels: boolean; badges: boolean; minimap: boolean; externals: boolean };
  marks: Record<string, Mark>;
  memberMarks: Record<string, Record<string, Mark>>;
  ghosts: GhostState;
  panels: { left: boolean; right: boolean; agent: boolean };
  overlay: Overlay;
  band: number;
  focusPath: string[];
  editLayout: boolean;
  menu: { x: number; y: number; nodeId: string | null } | null;
  toast: string | null;
  // 에이전트
  messages: ChatMsg[];
  log: LogLine[];
  autonomy: Autonomy;
  busy: boolean;
  draft: string;
  contextIds: string[] | null; // null = 선택을 따라감
  speed: number; // 1 = 보통, 0 = 즉시 (테스트)
  scenario: { id: 'A' | 'B'; step: number; done?: boolean } | null;
  tour: { featureId: string; index: number; playing: boolean } | null;
  perf: { onlyVisible: boolean; lod: boolean; cull: boolean; edges: boolean; fps: boolean };
}

const files0 = sampleAtlasFiles();
const code0 = sampleCode();
const project0 = parseAtlas(files0);

let msgSeq = 1;
let logSeq = 1;

export const useApp = create<AppState>(() => ({
  dataset: 'sample',
  datasetLabel: '예제: 커머스 플랫폼',
  project: project0,
  code: code0,
  baseFiles: serializeAtlas(project0),
  baseCode: code0,
  version: 0,
  selected: [],
  selectedEdge: null,
  hover: null,
  inspectorTab: 'wiki',
  openedDoc: null,
  codeView: null,
  lens: 'none',
  featureId: null,
  impact: null,
  layers: { labels: true, badges: true, minimap: true, externals: true },
  marks: {},
  memberMarks: {},
  ghosts: { nodes: [], edges: [], members: {} },
  panels: { left: true, right: true, agent: true },
  overlay: null,
  band: 0,
  focusPath: [],
  editLayout: false,
  menu: null,
  toast: null,
  messages: [],
  log: [],
  autonomy: 'approve',
  busy: false,
  draft: '',
  contextIds: null,
  speed: 1,
  scenario: null,
  tour: null,
  perf: { onlyVisible: false, lod: true, cull: false, edges: true, fps: false },
}));

export const getIndex = (): AtlasIndex => buildIndex(useApp.getState().project);
export const useIndex = (): AtlasIndex => buildIndex(useApp((s) => s.project));
export const today = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// ── 데이터 교체 ──────────────────────────────────────────────────
export function loadProject(
  project: AtlasProject,
  code: Record<string, string>,
  dataset: Dataset,
  label: string,
  opts: { keepBaseline?: boolean } = {},
) {
  const s = useApp.getState();
  useApp.setState({
    project,
    code,
    dataset,
    datasetLabel: label,
    baseFiles: opts.keepBaseline ? s.baseFiles : dataset === 'stress' ? {} : serializeAtlas(project),
    baseCode: opts.keepBaseline ? s.baseCode : code,
    version: s.version + 1,
    selected: [],
    selectedEdge: null,
    openedDoc: null,
    codeView: null,
    lens: 'none',
    featureId: null,
    impact: null,
    marks: {},
    memberMarks: {},
    ghosts: { nodes: [], edges: [], members: {} },
    tour: null,
    menu: null,
    contextIds: null,
  });
}

export function loadSample() {
  const p = parseAtlas(sampleAtlasFiles());
  loadProject(p, sampleCode(), 'sample', '예제: 커머스 플랫폼');
}

// ── 프로젝트 변경 도우미 ────────────────────────────────────────
export function updateProject(fn: (p: AtlasProject) => AtlasProject) {
  const s = useApp.getState();
  useApp.setState({ project: fn(s.project), version: s.version + 1 });
}

export function upsertDoc(doc: MdDoc) {
  updateProject((p) => ({ ...p, docs: { ...p.docs, [doc.path]: doc } }));
}

export function patchDocMeta(path: string, patch: Record<string, FmValue | undefined>) {
  const doc = useApp.getState().project.docs[path];
  if (!doc) return;
  upsertDoc(withMeta(doc, patch as Record<string, FmValue>));
}

export function setTaskStatus(taskId: string, status: TaskStatus) {
  const t = getIndex().tasks.find((x) => x.id === taskId);
  if (!t) return;
  patchDocMeta(t.path, { status, blocked_by: status === 'blocked' ? t.blockedBy ?? '사유 미기재' : undefined });
  appendLog(`일감 · ${taskId} 상태를 '${status}'로 변경`);
}

export function addCanvas(nodes: CanvasNode[], edges: CanvasEdge[] = []) {
  updateProject((p) => {
    const ids = new Set(nodes.map((n) => n.id));
    const eids = new Set(edges.map((e) => e.id));
    // 부모가 먼저 오도록: 기존 노드 순서 유지 + 새 노드는 수준 순으로 뒤에
    const sorted = [...nodes].sort((a, b) => (a.atlas?.level ?? 9) - (b.atlas?.level ?? 9));
    return {
      ...p,
      canvas: {
        ...p.canvas,
        nodes: [...p.canvas.nodes.filter((n) => !ids.has(n.id)), ...sorted],
        edges: [...p.canvas.edges.filter((e) => !eids.has(e.id)), ...edges],
      },
    };
  });
}

export function replaceCanvasNode(id: string, fn: (n: CanvasNode) => CanvasNode) {
  updateProject((p) => ({
    ...p,
    canvas: { ...p.canvas, nodes: p.canvas.nodes.map((n) => (n.id === id ? fn(n) : n)) },
  }));
}

export function moveCanvasNodes(positions: Record<string, { x: number; y: number }>) {
  updateProject((p) => {
    const byId = new Map(p.canvas.nodes.map((n) => [n.id, n]));
    const delta = new Map<string, { dx: number; dy: number }>();
    for (const [id, pos] of Object.entries(positions)) {
      const n = byId.get(id);
      if (n) delta.set(id, { dx: pos.x - n.x, dy: pos.y - n.y });
    }
    // 컨테이너를 옮기면 안쪽 노드도 같이 옮긴다 (JSON Canvas는 절대 좌표)
    const idx = buildIndex(p);
    const apply = new Map<string, { dx: number; dy: number }>();
    for (const [id, d] of delta) {
      if (d.dx === 0 && d.dy === 0) continue;
      const stack = [id];
      while (stack.length) {
        const cur = stack.pop()!;
        if (!apply.has(cur)) apply.set(cur, d);
        stack.push(...(idx.children.get(cur) ?? []));
      }
    }
    if (apply.size === 0) return p;
    return {
      ...p,
      canvas: {
        ...p.canvas,
        nodes: p.canvas.nodes.map((n) => {
          const d = apply.get(n.id);
          return d ? { ...n, x: Math.round(n.x + d.dx), y: Math.round(n.y + d.dy) } : n;
        }),
      },
    };
  });
}

export function appendLog(entry: string) {
  updateProject((p) => {
    const cur = p.other['log.md'] ?? '# 작업 로그\n';
    const next = cur.replace(/\n*$/, '\n') + `- ${today()} · ${entry}\n`;
    return { ...p, other: { ...p.other, 'log.md': next } };
  });
}

export function setCode(path: string, text: string) {
  useApp.setState((s) => ({ code: { ...s.code, [path]: text }, version: s.version + 1 }));
}

// ── 화면 동작 ────────────────────────────────────────────────────
export function select(ids: string[], opts: { tab?: InspectorTab; silent?: boolean } = {}) {
  const s = useApp.getState();
  const same = ids.length === s.selected.length && ids.every((x, i) => x === s.selected[i]);
  if (same && !opts.tab) return;
  markSelectStart();
  useApp.setState({
    selected: ids,
    selectedEdge: null,
    openedDoc: same ? s.openedDoc : null,
    inspectorTab: opts.tab ?? s.inspectorTab,
    // 패널 객체를 새로 만들면 앱 전체가 다시 그려지므로, 바뀔 때만 만든다
    panels: ids.length && !s.panels.right ? { ...s.panels, right: true } : s.panels,
  });
  if (!opts.silent) emit('select', { ids });
}

export function selectEdge(id: string | null) {
  useApp.setState({ selectedEdge: id, selected: id ? [] : useApp.getState().selected });
}

export function openDoc(ref: DocRef | null, nodeId?: string) {
  const tab: Record<DocRef['kind'], InspectorTab> = { decision: 'decisions', session: 'sessions', task: 'tasks', source: 'sources' };
  const s = useApp.getState();
  useApp.setState({
    openedDoc: ref,
    inspectorTab: ref ? tab[ref.kind] : s.inspectorTab,
    selected: nodeId ? [nodeId] : s.selected,
    panels: s.panels.right ? s.panels : { ...s.panels, right: true },
  });
  if (ref) emit(`open-${ref.kind}`, { id: ref.id, nodeId });
}

export function openCode(nodeId: string, symbol?: string) {
  const v = getIndex().nodes.get(nodeId);
  useApp.setState({ codeView: { nodeId, path: v?.codePath, symbol }, selected: [nodeId] });
  emit('open-code', { nodeId, symbol });
}

export function closeCode() {
  if (!useApp.getState().codeView) return;
  useApp.setState({ codeView: null });
  emit('close-code', {});
}

export function setLens(lens: Lens, featureId: string | null = null) {
  useApp.setState({ lens, featureId: lens === 'feature' ? featureId ?? getIndex().features[0]?.id ?? null : null, impact: null });
  emit('lens', { lens, featureId });
}

export function toast(text: string) {
  useApp.setState({ toast: text });
  window.setTimeout(() => {
    if (useApp.getState().toast === text) useApp.setState({ toast: null });
  }, 2600);
}

export function pushMsg(m: Omit<ChatMsg, 'id'>): number {
  const id = msgSeq++;
  useApp.setState((s) => ({ messages: [...s.messages, { ...m, id }], panels: s.panels.agent ? s.panels : { ...s.panels, agent: true } }));
  return id;
}

export function patchMsg(id: number, patch: Partial<ChatMsg>) {
  useApp.setState((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
}

export function pushLog(kind: LogLine['kind'], text: string) {
  const id = logSeq++;
  useApp.setState((s) => ({ log: [...s.log, { id, kind, text }] }));
}

export function setMarks(marks: Record<string, Mark>, memberMarks: Record<string, Record<string, Mark>> = {}) {
  useApp.setState({ marks, memberMarks });
}

export function clearMarks() {
  useApp.setState({ marks: {}, memberMarks: {}, ghosts: { nodes: [], edges: [], members: {} }, impact: null });
}

// ── 측정 (선택 → 인스펙터 반영 시간) ───────────────────────────
export const metrics = { selectT0: 0, selectSamples: [] as number[] };
function markSelectStart() {
  metrics.selectT0 = performance.now();
}
