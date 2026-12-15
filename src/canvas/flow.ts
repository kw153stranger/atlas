// .atlas 색인 → React Flow 노드·엣지 변환. 렌즈·변경 표시·레이어를 className으로 입힌다.
import { MarkerType, type Edge, type Node } from '@xyflow/react';
import { ancestors } from '../atlas/format';
import type { AtlasIndex, AtlasProject, EdgeView, NodeView, TaskStatus } from '../atlas/types';
import type { GhostState, Lens, Mark } from '../state/store';

export interface Counts {
  wiki: boolean;
  sources: number;
  decisions: number;
  tasks: number;
  openTasks: number;
  sessions: number;
  code: number;
  drift: number;
}

export type NodeData = {
  view: NodeView;
  counts: Counts;
  taskStatus: TaskStatus | null;
  mark?: Mark;
  memberMarks?: Record<string, Mark>;
  ghostMembers?: string[];
  ghost?: boolean;
  step?: number;
  sig: string;
};
export type FlowNode = Node<NodeData, 'container' | 'cls' | 'external'>;
export type EdgeData = { view: EdgeView; color: string; mark?: Mark; ghost?: boolean; hl?: boolean; dim?: boolean; showLabel: boolean };
export type FlowEdge = Edge<EdgeData, 'atlas'>;

export interface FlowView {
  marks: Record<string, Mark>;
  memberMarks: Record<string, Record<string, Mark>>;
  ghosts: GhostState;
  lens: Lens;
  featureId: string | null;
  impact: { nodeId: string; ids: string[] } | null;
  tourNode: string | null;
  layers: { labels: boolean; badges: boolean; externals: boolean };
  showEdges: boolean;
  editLayout: boolean;
  dark: boolean;
}

const ghostCache = new WeakMap<AtlasProject, WeakMap<GhostState, AtlasProject>>();
/** 확정 전 AI 초안(고스트)을 얹은 프로젝트. 캔버스와 인스펙터가 같이 쓴다. */
export function withGhosts(p: AtlasProject, g: GhostState): AtlasProject {
  if (g.nodes.length === 0 && g.edges.length === 0) return p;
  let inner = ghostCache.get(p);
  if (!inner) {
    inner = new WeakMap();
    ghostCache.set(p, inner);
  }
  const hit = inner.get(g);
  if (hit) return hit;
  const ids = new Set(p.canvas.nodes.map((n) => n.id));
  const next: AtlasProject = {
    ...p,
    canvas: {
      ...p.canvas,
      nodes: [...p.canvas.nodes, ...g.nodes.filter((n) => !ids.has(n.id))],
      edges: [...p.canvas.edges, ...g.edges],
    },
  };
  inner.set(g, next);
  return next;
}

export const EDGE_COLORS = {
  light: { call: '#2b2b28', event: '#8a5a00', data: '#7c796f', depends: '#a3a198', mark: '#d4690a', ghost: '#23824f' },
  dark: { call: '#dcdad2', event: '#e0b25a', data: '#a8a59b', depends: '#76746c', mark: '#ff9d45', ghost: '#5cc98a' },
};

function computeCounts(idx: AtlasIndex) {
  const counts = new Map<string, Counts>();
  const statuses = new Map<string, TaskStatus[]>();
  const get = (id: string) => {
    let c = counts.get(id);
    if (!c) {
      c = { wiki: false, sources: 0, decisions: 0, tasks: 0, openTasks: 0, sessions: 0, code: 0, drift: 0 };
      counts.set(id, c);
    }
    return c;
  };
  const up = (id: string, fn: (c: Counts) => void) => {
    fn(get(id));
    for (const a of ancestors(idx, id)) fn(get(a));
  };
  for (const n of idx.nodes.values()) {
    if (n.wiki && idx.wiki.has(n.wiki) && n.kind !== 'class') get(n.id).wiki = true;
    if (n.codePath) up(n.id, (c) => c.code++);
    if (n.drift) up(n.id, (c) => c.drift++);
  }
  for (const w of idx.wiki.values()) for (const id of w.nodes) if (idx.nodes.has(id)) get(id).wiki = true;
  for (const s of idx.sources) for (const id of s.nodes) if (idx.nodes.has(id)) get(id).sources++;
  for (const d of idx.decisions) for (const id of d.nodes) if (idx.nodes.has(id)) get(id).decisions++;
  for (const t of idx.tasks) {
    if (!t.node || !idx.nodes.has(t.node)) continue;
    up(t.node, (c) => {
      c.tasks++;
      if (t.status !== 'done') c.openTasks++;
    });
    for (const id of [t.node, ...ancestors(idx, t.node)]) {
      const list = statuses.get(id) ?? [];
      list.push(t.status);
      statuses.set(id, list);
    }
  }
  for (const s of idx.sessions) {
    const touched = new Set<string>();
    for (const id of s.nodes) {
      if (!idx.nodes.has(id)) continue;
      touched.add(id);
      for (const a of ancestors(idx, id)) touched.add(a);
    }
    for (const id of touched) get(id).sessions++;
  }
  return { counts, statuses };
}

function aggStatus(list: TaskStatus[]): TaskStatus | null {
  if (list.length === 0) return null;
  for (const s of ['blocked', 'doing', 'todo'] as const) if (list.includes(s)) return s;
  return 'done';
}

const EMPTY: Counts = { wiki: false, sources: 0, decisions: 0, tasks: 0, openTasks: 0, sessions: 0, code: 0, drift: 0 };
const IW = [160, 60, 22, 8];

export function buildFlow(idx: AtlasIndex, v: FlowView): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const { counts, statuses } = computeCounts(idx);
  const ghostIds = new Set(v.ghosts.nodes.map((n) => n.id));

  // 변경 표시: 표시된 노드의 바깥 컨테이너는 '영향' 표시
  const marks: Record<string, Mark> = { ...v.marks };
  for (const id of ghostIds) marks[id] = marks[id] ?? 'added';
  for (const [id, m] of Object.entries({ ...marks })) {
    if (!idx.nodes.has(id) || m === 'impact') continue;
    for (const a of ancestors(idx, id)) if (!marks[a]) marks[a] = m === 'changed' ? 'changed' : 'impact';
  }

  // 렌즈 강조 대상
  let hl: Set<string> | null = null;
  const stepOf = new Map<string, number>();
  if (v.impact) {
    hl = new Set([v.impact.nodeId, ...v.impact.ids]);
    for (const id of [...hl]) for (const a of ancestors(idx, id)) hl.add(a);
  } else if (v.lens === 'feature' && v.featureId) {
    const f = idx.features.find((x) => x.id === v.featureId);
    if (f) {
      hl = new Set();
      f.steps.forEach((id, i) => {
        if (!stepOf.has(id)) stepOf.set(id, i + 1);
        hl!.add(id);
        for (const a of ancestors(idx, id)) hl!.add(a);
      });
    }
  }

  const nodes: FlowNode[] = [];
  for (const id of idx.order) {
    const n = idx.nodes.get(id)!;
    const c = counts.get(id) ?? EMPTY;
    const ts = aggStatus(statuses.get(id) ?? []);
    const cls: string[] = [`n-l${n.level}`, `n-k${n.kind}`];
    const mark = marks[id];
    if (mark) cls.push(`mk-${mark}`);
    if (ghostIds.has(id)) cls.push('ghost');
    if (hl) cls.push(hl.has(id) ? 'lens-hl' : 'lens-dim');
    else if (v.lens === 'task') cls.push(ts ? `ts-${ts}` : 'lens-dim');
    else if (v.lens === 'ai') cls.push(c.sessions > 0 ? 'ai-has' : 'lens-dim');
    else if (v.lens === 'drift') cls.push(n.drift ? 'drift-has' : c.drift > 0 ? 'drift-in' : 'lens-dim');
    if (v.impact?.nodeId === id) cls.push('impact-src');
    if (v.tourNode === id) cls.push('tour-current');
    const parent = n.parent ? idx.nodes.get(n.parent) : undefined;
    const type = n.kind === 'class' ? 'cls' : n.kind === 'external' ? 'external' : 'container';
    const mm = v.memberMarks[id];
    const gm = v.ghosts.members[id];
    const step = stepOf.get(id);
    const sig = [cls.join(' '), JSON.stringify(c), ts, mm ? JSON.stringify(mm) : '', gm ? gm.join(',') : '', step ?? ''].join('|');
    nodes.push({
      id,
      type,
      position: parent ? { x: n.abs.x - parent.abs.x, y: n.abs.y - parent.abs.y } : { x: n.abs.x, y: n.abs.y },
      parentId: parent ? parent.id : undefined,
      extent: parent && v.editLayout ? 'parent' : undefined,
      width: n.abs.w,
      height: n.abs.h,
      className: cls.join(' '),
      draggable: v.editLayout,
      hidden: n.kind === 'external' && !v.layers.externals,
      data: { view: n, counts: c, taskStatus: ts, mark, memberMarks: mm, ghostMembers: gm, ghost: ghostIds.has(id), step, sig },
    });
  }

  const colors = v.dark ? EDGE_COLORS.dark : EDGE_COLORS.light;
  const ghostEdgeIds = new Set(v.ghosts.edges.map((e) => e.id));
  const featureEdges = new Set<string>();
  if (v.lens === 'feature' && v.featureId) {
    const f = idx.features.find((x) => x.id === v.featureId);
    if (f) {
      const inF = new Set(f.steps);
      for (const e of idx.edges) if (inF.has(e.from) && inF.has(e.to)) featureEdges.add(e.id);
    }
  }
  const edges: FlowEdge[] = [];
  if (v.showEdges) {
    for (const e of idx.edges) {
      const a = idx.nodes.get(e.from)!;
      const b = idx.nodes.get(e.to)!;
      const ghost = ghostEdgeIds.has(e.id) || e.introduced_by === 'ghost';
      const touchedMark = !ghost && (marks[e.from] === 'modified' || marks[e.to] === 'modified') && (marks[e.from] && marks[e.to]);
      const mark: Mark | undefined = ghost ? 'added' : touchedMark ? 'modified' : undefined;
      const color = ghost ? colors.ghost : mark ? colors.mark : colors[e.kind];
      const isHl = featureEdges.has(e.id) || (v.impact ? (e.from === v.impact.nodeId || e.to === v.impact.nodeId) : false);
      const dim = (hl && !isHl && !(hl.has(e.from) && hl.has(e.to))) || (v.lens !== 'none' && v.lens !== 'feature' && !hl);
      const cls = [`e-l${e.level}`, `ek-${e.kind}`, ghost ? 'e-ghost' : '', mark ? `e-mk-${mark}` : '', isHl ? 'e-hl' : '', dim ? 'e-dim' : '', v.layers.labels ? '' : 'e-nolabel'];
      edges.push({
        id: e.id,
        source: e.from,
        target: e.to,
        type: 'atlas',
        className: cls.filter(Boolean).join(' '),
        zIndex: 1000,
        interactionWidth: IW[e.level],
        hidden: (a.kind === 'external' || b.kind === 'external') && !v.layers.externals,
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 9, height: 9 },
        data: { view: e, color, mark, ghost, hl: isHl, dim: !!dim, showLabel: v.layers.labels },
      });
    }
  }
  return { nodes, edges };
}

/** 의미 줌에서 너무 작아 숨는 수준(L1~L3)은 DOM에서 뺀다 (성능 옵션). 수준별 true = 뺌 */
export const cullState = { levels: [false, false, false, false] };

/** 새로 만든 노드 배열에 React Flow가 갖고 있던 측정값·선택·숨김 상태를 이어 붙인다 */
export function mergeNodes(prev: FlowNode[], next: FlowNode[], selected: string[]): FlowNode[] {
  const before = new Map(prev.map((n) => [n.id, n]));
  const sel = new Set(selected);
  return next.map((n) => {
    const p = before.get(n.id);
    const isSel = sel.has(n.id);
    const hid = !!n.hidden || cullState.levels[n.data.view.level];
    if (!p) return isSel || hid !== !!n.hidden ? { ...n, selected: isSel, hidden: hid } : n;
    if (
      p.data.view === n.data.view &&
      p.data.sig === n.data.sig &&
      p.className === n.className &&
      p.position.x === n.position.x &&
      p.position.y === n.position.y &&
      p.draggable === n.draggable &&
      !!p.hidden === hid &&
      p.extent === n.extent &&
      !!p.selected === isSel
    )
      return p;
    return { ...n, measured: p.measured, selected: isSel, hidden: hid };
  });
}
