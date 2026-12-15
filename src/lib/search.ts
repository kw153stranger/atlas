// ⌘K 검색: 노드·위키·결정·일감·AI 기록·자료·명령을 한 목록에서 찾는다. 한글 초성 검색 지원.
import type { AtlasIndex } from '../atlas/types';
import { KIND_NAMES, TASK_STATUS_NAMES } from '../atlas/types';
import { nodePath } from '../atlas/format';

export type SearchKind = 'node' | 'wiki' | 'decision' | 'task' | 'session' | 'source' | 'feature' | 'command';
export interface SearchItem {
  kind: SearchKind;
  id: string;
  title: string;
  subtitle: string;
  text: string;
  nodeId?: string;
}

const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
export function choseong(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c >= 0xac00 && c <= 0xd7a3) out += CHO[Math.floor((c - 0xac00) / 588)];
    else out += ch;
  }
  return out;
}
const isChoOnly = (q: string) => /^[ㄱ-ㅎ\s]+$/.test(q);
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

export function buildSearchItems(idx: AtlasIndex, commands: SearchItem[] = []): SearchItem[] {
  const items: SearchItem[] = [];
  for (const n of idx.nodes.values()) {
    items.push({
      kind: 'node',
      id: n.id,
      title: n.label,
      subtitle: `${KIND_NAMES[n.kind]} · ${nodePath(idx, n.id)}`,
      text: `${n.summary} ${n.members.map((m) => m.sig).join(' ')} ${n.stereotype ?? ''}`,
      nodeId: n.id,
    });
  }
  for (const w of idx.wiki.values())
    items.push({ kind: 'wiki', id: w.path, title: w.title, subtitle: `위키 · ${w.path}`, text: w.body, nodeId: w.nodes[0] });
  for (const d of idx.decisions)
    items.push({ kind: 'decision', id: d.id, title: `${d.id} ${d.title}`, subtitle: `결정 · ${d.status}`, text: d.body + d.guardrails.join(' '), nodeId: d.nodes[0] });
  for (const t of idx.tasks)
    items.push({ kind: 'task', id: t.id, title: `${t.id} ${t.title}`, subtitle: `일감 · ${TASK_STATUS_NAMES[t.status]}`, text: t.body, nodeId: t.node });
  for (const s of idx.sessions)
    items.push({ kind: 'session', id: s.id, title: s.title, subtitle: `AI 기록 · ${s.date ?? ''}`, text: s.body, nodeId: s.nodes[0] });
  for (const s of idx.sources)
    items.push({ kind: 'source', id: s.id, title: s.title, subtitle: `자료 · ${s.location ?? ''}`, text: s.body, nodeId: s.nodes[0] });
  for (const f of idx.features)
    items.push({ kind: 'feature', id: f.id, title: f.title, subtitle: `기능 흐름 · 노드 ${f.steps.length}개`, text: f.body, nodeId: f.steps[0] });
  return [...items, ...commands];
}

export function search(items: SearchItem[], query: string, limit = 40): SearchItem[] {
  const q = norm(query);
  if (!q) return items.filter((i) => i.kind === 'command' || i.kind === 'feature').slice(0, limit);
  const cho = isChoOnly(q) ? q.replace(/\s/g, '') : null;
  const scored: { item: SearchItem; score: number }[] = [];
  for (const item of items) {
    const title = norm(item.title);
    let score = 0;
    if (cho) {
      const tc = choseong(item.title).replace(/\s/g, '');
      if (tc.startsWith(cho)) score = 70;
      else if (tc.includes(cho)) score = 50;
    } else {
      if (title === q) score = 100;
      else if (title.startsWith(q)) score = 80;
      else if (title.includes(q)) score = 60;
      else if (norm(item.subtitle).includes(q)) score = 30;
      else if (norm(item.text).includes(q)) score = 20;
    }
    if (score > 0) {
      if (item.kind === 'node') score += 5;
      if (item.kind === 'command') score += 3;
      scored.push({ item, score });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.item.title.length - b.item.title.length);
  return scored.slice(0, limit).map((s) => s.item);
}
