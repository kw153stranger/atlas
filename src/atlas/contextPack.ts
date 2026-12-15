// 맥락 팩: 에이전트에게 지시할 때 함께 보내는 노드 주변 정보 묶음 (기획서 7장).
// 노드 명세 · 연결 노드 인터페이스 · 첨부 자료 · 결정과 가드레일 · 열린 일감 · 연결 코드 파일
import {
  ancestors,
  codeFilesFor,
  decisionsFor,
  descendants,
  nodePath,
  sourcesFor,
  stripMarkers,
  subtree,
  tasksFor,
  wikiFor,
} from './format';
import type { AtlasIndex, Decision, EdgeView, Source, Task } from './types';
import { EDGE_KIND_NAMES, KIND_NAMES, TASK_STATUS_NAMES } from './types';

export interface ContextPack {
  nodeIds: string[];
  title: string;
  markdown: string;
  tokens: number;
  ms: number;
  counts: { links: number; sources: number; decisions: number; guardrails: number; tasks: number; files: number };
  decisions: Decision[];
  guardrails: { text: string; decision: string }[];
  tasks: Task[];
  sources: Source[];
  files: string[];
  links: { edge: EdgeView; other: string; dir: 'in' | 'out' }[];
}

/** 토큰 수 추정: 영문·기호 4자당 1, 한글 등 1.5자당 1 (실제 토크나이저와 다를 수 있음) */
export function estimateTokens(text: string): number {
  let ascii = 0;
  let other = 0;
  for (const ch of text) {
    if (ch.charCodeAt(0) < 128) ascii++;
    else other++;
  }
  return Math.ceil(ascii / 4 + other / 1.5);
}

function excerpt(body: string, max: number) {
  const clean = stripMarkers(body)
    .split('\n')
    .filter((l) => !/^#\s/.test(l))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return clean.length > max ? clean.slice(0, max).trimEnd() + ' …' : clean;
}

export function buildContextPack(idx: AtlasIndex, nodeIds: string[]): ContextPack {
  const t0 = performance.now();
  const ids = nodeIds.filter((id) => idx.nodes.has(id));
  const scope = new Set<string>();
  for (const id of ids) for (const s of subtree(idx, id)) scope.add(s);

  const decisionsMap = new Map<string, Decision>();
  const tasksMap = new Map<string, Task>();
  const sourcesMap = new Map<string, Source>();
  const files = new Set<string>();
  for (const id of ids) {
    for (const d of decisionsFor(idx, id)) decisionsMap.set(d.id, d);
    for (const t of tasksFor(idx, id, { withAncestors: true })) if (t.status !== 'done') tasksMap.set(t.id, t);
    for (const s of sourcesFor(idx, id)) sourcesMap.set(s.id, s);
    for (const f of codeFilesFor(idx, id)) files.add(f.path);
  }

  // 경계를 넘는 연결만: 범위 안 → 밖, 밖 → 안 (가장 세밀한 수준 우선)
  const links: ContextPack['links'] = [];
  const seen = new Set<string>();
  for (const e of idx.edges) {
    const inFrom = scope.has(e.from);
    const inTo = scope.has(e.to);
    if (inFrom === inTo) continue;
    const other = inFrom ? e.to : e.from;
    const key = `${other}|${e.kind}|${inFrom ? 'out' : 'in'}`;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ edge: e, other, dir: inFrom ? 'out' : 'in' });
  }
  links.sort((a, b) => b.edge.level - a.edge.level);
  const topLinks = links.slice(0, 14);

  const guardrails = [...decisionsMap.values()].flatMap((d) => d.guardrails.map((text) => ({ text, decision: d.id })));
  const out: string[] = [];
  const primary = idx.nodes.get(ids[0] ?? '');
  const title = ids.map((id) => idx.nodes.get(id)?.label ?? id).join(', ');
  out.push(`# 맥락 팩 — ${title}`, '');

  out.push('## 1. 노드 명세');
  for (const id of ids) {
    const n = idx.nodes.get(id)!;
    out.push(`- **${n.label}** (${KIND_NAMES[n.kind]}, L${n.level}) — ${nodePath(idx, id)}`);
    if (n.summary) out.push(`  - 요약: ${n.summary}`);
    if (n.stereotype) out.push(`  - 역할: «${n.stereotype}»`);
    if (n.members.length) out.push(`  - 멤버: ${n.members.map((m) => m.sig).join(', ')}`);
    const kids = idx.children.get(id) ?? [];
    if (kids.length) out.push(`  - 안쪽: ${kids.map((k) => idx.nodes.get(k)?.label ?? k).join(', ')}`);
    if (n.drift) out.push(`  - 드리프트: ${n.drift}`);
  }
  const wiki = primary ? wikiFor(idx, primary.id) : undefined;
  if (wiki) out.push('', `### 위키 발췌 (${wiki.path})`, excerpt(wiki.body, 900));

  out.push('', '## 2. 연결 노드 인터페이스');
  if (topLinks.length === 0) out.push('- (경계를 넘는 연결 없음)');
  for (const l of topLinks) {
    const o = idx.nodes.get(l.other)!;
    const arrow = l.dir === 'out' ? '→' : '←';
    const sig = o.members.length ? ` · ${o.members.slice(0, 3).map((m) => m.sig).join(', ')}` : o.summary ? ` · ${o.summary}` : '';
    out.push(`- ${arrow} ${o.label} [${EDGE_KIND_NAMES[l.edge.kind]}${l.edge.label ? `: ${l.edge.label}` : ''}]${sig}`);
  }
  if (links.length > topLinks.length) out.push(`- … 외 ${links.length - topLinks.length}개`);

  out.push('', '## 3. 첨부 자료 (요약 · 원본 위치)');
  if (sourcesMap.size === 0) out.push('- (없음)');
  for (const s of sourcesMap.values()) {
    out.push(`- ${s.id} ${s.title} — ${s.location ?? '위치 없음'}`);
    out.push(`  - ${excerpt(s.body, 160).replace(/\n+/g, ' ')}`);
  }

  out.push('', '## 4. 결정과 가드레일');
  if (decisionsMap.size === 0) out.push('- (없음)');
  for (const d of decisionsMap.values()) out.push(`- ${d.id} ${d.title} (${d.status})`);
  for (const g of guardrails) out.push(`- 가드레일: ${g.text} (${g.decision})`);

  out.push('', '## 5. 열린 일감');
  if (tasksMap.size === 0) out.push('- (없음)');
  for (const t of tasksMap.values()) out.push(`- ${t.id} ${t.title} · ${TASK_STATUS_NAMES[t.status]}${t.blockedBy ? ` (${t.blockedBy})` : ''}`);

  out.push('', '## 6. 연결 코드 파일');
  if (files.size === 0) out.push('- (아직 연결된 코드 없음)');
  for (const f of files) out.push(`- ${f}`);
  const ref = new Set<string>();
  for (const l of topLinks) {
    const p = idx.nodes.get(l.other)?.codePath;
    if (p && !files.has(p)) ref.add(p);
  }
  if (ref.size) out.push(`- 참고(연결 노드): ${[...ref].join(', ')}`);

  const markdown = out.join('\n') + '\n';
  return {
    nodeIds: ids,
    title,
    markdown,
    tokens: estimateTokens(markdown),
    ms: performance.now() - t0,
    counts: {
      links: links.length,
      sources: sourcesMap.size,
      decisions: decisionsMap.size,
      guardrails: guardrails.length,
      tasks: tasksMap.size,
      files: files.size,
    },
    decisions: [...decisionsMap.values()],
    guardrails,
    tasks: [...tasksMap.values()],
    sources: [...sourcesMap.values()],
    files: [...files],
    links,
  };
}

/** 노드에 직접·간접으로 닿는 노드들 (영향 보기) */
export function impactOf(idx: AtlasIndex, id: string): { direct: string[]; containers: string[] } {
  const scope = subtree(idx, id);
  const direct = new Set<string>();
  for (const e of idx.edges) {
    if (scope.has(e.from) && !scope.has(e.to)) direct.add(e.to);
    if (scope.has(e.to) && !scope.has(e.from)) direct.add(e.from);
  }
  const containers = new Set<string>();
  for (const d of direct) for (const a of ancestors(idx, d)) containers.add(a);
  for (const a of ancestors(idx, id)) containers.add(a);
  return { direct: [...direct], containers: [...containers].filter((c) => !scope.has(c)) };
}

export { descendants };
