// .atlas/ 폴더 ⇄ 메모리 모델 변환과, 화면에서 쓰는 파생 색인(buildIndex).
import { fmList, fmNumber, fmString, parseMd, stringifyMd } from './frontmatter';
import type {
  AtlasIndex,
  AtlasProject,
  CanvasFile,
  CanvasNode,
  Decision,
  EdgeKind,
  EdgeView,
  Feature,
  Level,
  MdDoc,
  MemberView,
  NodeKind,
  NodeView,
  Session,
  Source,
  Task,
  TaskStatus,
  WikiPage,
} from './types';

export const DOC_DIRS = ['wiki', 'decisions', 'tasks', 'sessions', 'sources', 'features'] as const;
export type DocDir = (typeof DOC_DIRS)[number];
const DERIVED = new Set(['index.md', 'atlas.db']);

export function parseAtlas(files: Record<string, string>): AtlasProject {
  const metaRaw = files['atlas.json'] ?? '{\n  "format": "atlas/0.1"\n}\n';
  const meta = JSON.parse(metaRaw);
  const canvasPath: string = typeof meta.canvas === 'string' ? meta.canvas : 'canvas/main.canvas';
  const canvasText = files[canvasPath];
  const canvasRaw = canvasText ? JSON.parse(canvasText) : {};
  const canvas: CanvasFile = { ...canvasRaw, nodes: canvasRaw.nodes ?? [], edges: canvasRaw.edges ?? [] };
  const docs: Record<string, MdDoc> = {};
  const other: Record<string, string> = {};
  for (const [path, text] of Object.entries(files)) {
    if (path === 'atlas.json' || path === canvasPath || DERIVED.has(path)) continue;
    const dir = path.split('/')[0];
    if ((DOC_DIRS as readonly string[]).includes(dir) && path.endsWith('.md')) docs[path] = parseMd(path, text);
    else other[path] = text;
  }
  return { meta, metaRaw, canvasPath, canvas, docs, other };
}

export function serializeCanvas(c: CanvasFile): string {
  const { nodes, edges, ...rest } = c;
  const list = (items: unknown[]) =>
    items.length === 0 ? '[]' : '[\n' + items.map((x) => '    ' + JSON.stringify(x)).join(',\n') + '\n  ]';
  const extra = Object.entries(rest).map(([k, v]) => `,\n  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join('');
  return `{\n  "nodes": ${list(nodes)},\n  "edges": ${list(edges)}${extra}\n}\n`;
}

export function serializeAtlas(p: AtlasProject): Record<string, string> {
  const out: Record<string, string> = {};
  let same = false;
  try {
    same = JSON.stringify(JSON.parse(p.metaRaw)) === JSON.stringify(p.meta);
  } catch {
    same = false;
  }
  out['atlas.json'] = same ? p.metaRaw : JSON.stringify(p.meta, null, 2) + '\n';
  out[p.canvasPath] = serializeCanvas(p.canvas);
  for (const doc of Object.values(p.docs)) out[doc.path] = stringifyMd(doc);
  for (const [path, text] of Object.entries(p.other)) out[path] = text;
  out['index.md'] = generateIndexMd(p);
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => fileOrder(a) - fileOrder(b) || a.localeCompare(b)));
}

function fileOrder(path: string) {
  const top = ['atlas.json', 'index.md', 'log.md', '.gitignore'];
  const i = top.indexOf(path);
  if (i >= 0) return i;
  if (path.startsWith('canvas/')) return 10;
  const d = DOC_DIRS.indexOf(path.split('/')[0] as DocDir);
  return d >= 0 ? 20 + d : 50;
}

/** LLM Wiki 방식의 목차(index.md). 저장할 때마다 다시 만든다. */
export function generateIndexMd(p: AtlasProject): string {
  const idx = buildIndex(p);
  const lines = [`# ${p.meta.name ?? 'Atlas'} 목차`, '', '저장할 때 Atlas가 다시 만드는 파일입니다. 직접 고치지 마세요.', ''];
  lines.push('## 위키', '');
  for (const w of idx.wiki.values()) lines.push(`- [${w.title}](${w.path}) — ${w.nodes.join(', ')}`);
  lines.push('', '## 결정', '');
  for (const d of idx.decisions) lines.push(`- [${d.id} ${d.title}](${d.path}) · ${d.status}`);
  lines.push('', '## 기능', '');
  for (const f of idx.features) lines.push(`- [${f.title}](${f.path}) · 노드 ${f.steps.length}개`);
  const open = idx.tasks.filter((t) => t.status !== 'done');
  lines.push('', `## 일감 (열린 일감 ${open.length}개 / 전체 ${idx.tasks.length}개)`, '');
  for (const t of idx.tasks) lines.push(`- [${t.id} ${t.title}](${t.path}) · ${t.status}`);
  lines.push('', '## AI 작업 기록', '');
  for (const s of idx.sessions) lines.push(`- [${s.date ?? ''} ${s.title}](${s.path})`);
  lines.push('', '## 자료', '');
  for (const s of idx.sources) lines.push(`- [${s.id} ${s.title}](${s.path})`);
  return lines.join('\n') + '\n';
}

// ── 파생 색인 ─────────────────────────────────────────────────────
const KIND_LEVEL: Record<NodeKind, Level> = { system: 0, external: 0, service: 1, component: 2, class: 3 };
const indexCache = new WeakMap<AtlasProject, AtlasIndex>();

export function memberName(sig: string): string {
  const m = /^\s*([A-Za-z_$][\w$]*)/.exec(sig);
  return m ? m[1] : sig;
}

function firstLine(text: string | undefined) {
  const line = (text ?? '').split('\n').find((l) => l.trim() !== '') ?? '';
  return line.replace(/^#+\s*/, '').replace(/\*\*/g, '').trim();
}
function restLines(text: string | undefined) {
  const lines = (text ?? '').split('\n').filter((l) => l.trim() !== '');
  return lines.slice(1).join(' ').trim();
}
function basename(path: string | undefined) {
  const b = (path ?? '').split('/').pop() ?? '';
  return b.replace(/\.[^.]+$/, '');
}

function contains(outer: CanvasNode, inner: CanvasNode) {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

export function buildIndex(p: AtlasProject): AtlasIndex {
  const hit = indexCache.get(p);
  if (hit) return hit;
  const raw = p.canvas.nodes;
  const groups = raw.filter((n) => n.type === 'group');
  const byId = new Map(raw.map((n) => [n.id, n]));

  const parentOf = (n: CanvasNode): string | undefined => {
    if (n.atlas?.parent && byId.has(n.atlas.parent)) return n.atlas.parent;
    if (n.atlas && 'parent' in n.atlas) return undefined;
    let best: CanvasNode | undefined;
    for (const g of groups) {
      if (g.id === n.id || !contains(g, n)) continue;
      if (!best || g.width * g.height < best.width * best.height) best = g;
    }
    return best?.id;
  };

  const parents = new Map<string, string | undefined>();
  for (const n of raw) parents.set(n.id, parentOf(n));
  const depth = (id: string): number => {
    let d = 0;
    let cur = parents.get(id);
    while (cur && d < 10) {
      d++;
      cur = parents.get(cur);
    }
    return d;
  };
  const maxGroupDepth = Math.max(0, ...groups.map((g) => depth(g.id)));

  const inferKind = (n: CanvasNode): NodeKind => {
    const d = depth(n.id);
    if (n.type === 'group') {
      const ladder: NodeKind[] = maxGroupDepth >= 2 ? ['system', 'service', 'component'] : ['service', 'component'];
      return ladder[Math.min(d, ladder.length - 1)];
    }
    return d === 0 ? 'external' : 'class';
  };

  const nodes = new Map<string, NodeView>();
  const children = new Map<string, string[]>();
  for (const n of raw) {
    const ext = n.atlas ?? {};
    const kind = (ext.kind as NodeKind | undefined) ?? inferKind(n);
    const lv = typeof ext.level === 'number' ? ext.level : KIND_LEVEL[kind];
    const level = Math.max(0, Math.min(3, lv)) as Level;
    const parent = parents.get(n.id);
    const label =
      n.type === 'group'
        ? (n.label ?? ext.label ?? n.id)
        : (ext.label ?? (n.type === 'file' ? basename(n.file) : firstLine(n.text) || n.id));
    const summary = ext.summary ?? (n.type === 'text' ? restLines(n.text) : '');
    const members: MemberView[] = (ext.members ?? []).map((m) =>
      typeof m === 'string' ? { sig: m, name: memberName(m) } : { sig: m.sig, name: memberName(m.sig), introduced_by: m.introduced_by },
    );
    const codeStatus: NodeView['codeStatus'] =
      n.type === 'file' ? 'linked' : ext.code_status === 'stub' ? 'stub' : kind === 'class' ? 'design' : 'none';
    nodes.set(n.id, {
      id: n.id,
      kind,
      level,
      parent,
      label,
      summary,
      wiki: ext.wiki,
      stereotype: ext.stereotype,
      members,
      drift: ext.drift,
      codePath: n.type === 'file' ? n.file : undefined,
      codeStatus,
      introduced_by: ext.introduced_by,
      abs: { x: n.x, y: n.y, w: n.width, h: n.height },
      raw: n,
    });
    if (parent) {
      const list = children.get(parent) ?? [];
      list.push(n.id);
      children.set(parent, list);
    }
  }

  const edges: EdgeView[] = [];
  const edgesByNode = new Map<string, EdgeView[]>();
  for (const e of p.canvas.edges) {
    const a = nodes.get(e.fromNode);
    const b = nodes.get(e.toNode);
    if (!a || !b) continue;
    const ext = e.atlas ?? {};
    const level = (typeof ext.level === 'number' ? ext.level : Math.max(a.level, b.level)) as Level;
    const view: EdgeView = {
      id: e.id,
      from: e.fromNode,
      to: e.toNode,
      kind: (ext.kind as EdgeKind | undefined) ?? 'call',
      level,
      label: e.label ?? '',
      note: ext.note,
      introduced_by: ext.introduced_by,
    };
    edges.push(view);
    for (const id of [view.from, view.to]) {
      const list = edgesByNode.get(id) ?? [];
      list.push(view);
      edgesByNode.set(id, list);
    }
  }

  const docsIn = (dir: DocDir) =>
    Object.values(p.docs)
      .filter((d) => d.path.startsWith(dir + '/'))
      .sort((a, b) => a.path.localeCompare(b.path));
  const intro = (d: MdDoc) => fmString(d.meta.introduced_by);

  const wiki = new Map<string, WikiPage>();
  for (const d of docsIn('wiki')) {
    const heading = /^#\s+(.+)$/m.exec(d.body)?.[1];
    wiki.set(d.path, {
      path: d.path,
      title: fmString(d.meta.title) ?? heading ?? basename(d.path),
      nodes: fmList(d.meta.nodes),
      body: d.body,
      introduced_by: intro(d),
    });
  }
  const decisions: Decision[] = docsIn('decisions').map((d) => ({
    id: fmString(d.meta.id) ?? basename(d.path),
    title: fmString(d.meta.title) ?? basename(d.path),
    status: fmString(d.meta.status) ?? 'proposed',
    date: fmString(d.meta.date),
    nodes: fmList(d.meta.nodes),
    guardrails: fmList(d.meta.guardrails),
    sources: fmList(d.meta.sources),
    body: d.body,
    path: d.path,
    introduced_by: intro(d),
  }));
  const tasks: Task[] = docsIn('tasks').map((d) => ({
    id: fmString(d.meta.id) ?? basename(d.path),
    title: fmString(d.meta.title) ?? basename(d.path),
    status: (fmString(d.meta.status) as TaskStatus) ?? 'todo',
    node: fmString(d.meta.node),
    feature: fmString(d.meta.feature),
    assignee: fmString(d.meta.assignee),
    created: fmString(d.meta.created),
    blockedBy: fmString(d.meta.blocked_by),
    body: d.body,
    path: d.path,
    introduced_by: intro(d),
  }));
  const sessions: Session[] = docsIn('sessions')
    .map((d) => ({
      id: fmString(d.meta.id) ?? basename(d.path),
      title: fmString(d.meta.title) ?? basename(d.path),
      date: fmString(d.meta.date),
      agent: fmString(d.meta.agent),
      nodes: fmList(d.meta.nodes),
      tasks: fmList(d.meta.tasks),
      decisions: fmList(d.meta.decisions),
      files: fmList(d.meta.files),
      autonomy: fmString(d.meta.autonomy),
      tokensIn: fmNumber(d.meta.tokens_in),
      tokensOut: fmNumber(d.meta.tokens_out),
      result: fmString(d.meta.result),
      body: d.body,
      path: d.path,
      introduced_by: intro(d),
    }))
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const sources: Source[] = docsIn('sources').map((d) => ({
    id: fmString(d.meta.id) ?? basename(d.path),
    title: fmString(d.meta.title) ?? basename(d.path),
    kind: fmString(d.meta.kind) ?? 'doc',
    location: fmString(d.meta.location),
    nodes: fmList(d.meta.nodes),
    added: fmString(d.meta.added),
    body: d.body,
    path: d.path,
    introduced_by: intro(d),
  }));
  const features: Feature[] = docsIn('features').map((d) => ({
    id: fmString(d.meta.id) ?? basename(d.path),
    title: fmString(d.meta.title) ?? basename(d.path),
    steps: fmList(d.meta.steps).filter((s) => nodes.has(s)),
    body: d.body,
    path: d.path,
    introduced_by: intro(d),
  }));

  const index: AtlasIndex = {
    nodes,
    order: raw.map((n) => n.id),
    children,
    edges,
    edgesByNode,
    wiki,
    decisions,
    tasks,
    sessions,
    sources,
    features,
  };
  indexCache.set(p, index);
  return index;
}

// ── 질의 도우미 ──────────────────────────────────────────────────
export function ancestors(idx: AtlasIndex, id: string): string[] {
  const out: string[] = [];
  let cur = idx.nodes.get(id)?.parent;
  let guard = 0;
  while (cur && guard++ < 20) {
    out.unshift(cur);
    cur = idx.nodes.get(cur)?.parent;
  }
  return out;
}

export function descendants(idx: AtlasIndex, id: string): string[] {
  const out: string[] = [];
  const stack = [...(idx.children.get(id) ?? [])];
  while (stack.length) {
    const cur = stack.pop()!;
    out.push(cur);
    stack.push(...(idx.children.get(cur) ?? []));
  }
  return out;
}

/** 노드와 그 안쪽(자손) 전체 */
export function subtree(idx: AtlasIndex, id: string): Set<string> {
  return new Set([id, ...descendants(idx, id)]);
}

export function wikiFor(idx: AtlasIndex, id: string): WikiPage | undefined {
  const chain = [id, ...ancestors(idx, id).reverse()];
  for (const n of chain) {
    const path = idx.nodes.get(n)?.wiki;
    if (path && idx.wiki.has(path)) return idx.wiki.get(path);
  }
  for (const w of idx.wiki.values()) if (w.nodes.includes(id)) return w;
  return undefined;
}

export function tasksFor(idx: AtlasIndex, id: string, opts: { withAncestors?: boolean } = {}): Task[] {
  const scope = subtree(idx, id);
  if (opts.withAncestors) for (const a of ancestors(idx, id)) if ((idx.nodes.get(a)?.level ?? 0) >= 2) scope.add(a);
  return idx.tasks.filter((t) => t.node && scope.has(t.node));
}

export function decisionsFor(idx: AtlasIndex, id: string): Decision[] {
  const scope = new Set([id, ...ancestors(idx, id), ...descendants(idx, id)]);
  return idx.decisions.filter((d) => d.nodes.some((n) => scope.has(n)));
}

export function sessionsFor(idx: AtlasIndex, id: string): Session[] {
  const scope = subtree(idx, id);
  return idx.sessions.filter((s) => s.nodes.some((n) => scope.has(n)));
}

export function sourcesFor(idx: AtlasIndex, id: string): Source[] {
  const scope = new Set([id, ...ancestors(idx, id), ...descendants(idx, id)]);
  return idx.sources.filter((s) => s.nodes.some((n) => scope.has(n)));
}

export function codeFilesFor(idx: AtlasIndex, id: string): { nodeId: string; path: string }[] {
  const out: { nodeId: string; path: string }[] = [];
  for (const n of subtree(idx, id)) {
    const v = idx.nodes.get(n);
    if (v?.codePath) out.push({ nodeId: n, path: v.codePath });
  }
  return out;
}

export function nodePath(idx: AtlasIndex, id: string): string {
  return [...ancestors(idx, id), id].map((n) => idx.nodes.get(n)?.label ?? n).join(' › ');
}

export function aggregateTaskStatus(tasks: Task[]): TaskStatus | null {
  if (tasks.length === 0) return null;
  if (tasks.some((t) => t.status === 'blocked')) return 'blocked';
  if (tasks.some((t) => t.status === 'doing')) return 'doing';
  if (tasks.some((t) => t.status === 'todo')) return 'todo';
  return 'done';
}

/** 화면용: 표식 줄(// @atlas-…, <!-- atlas:… -->)을 지운다 */
export function stripMarkers(text: string): string {
  return text
    .split('\n')
    .filter((l) => !/^\s*\/\/\s*@atlas-(file|begin|end)\b/.test(l) && !/^\s*<!--\s*atlas:(begin|end)\b.*-->\s*$/.test(l))
    .join('\n');
}
