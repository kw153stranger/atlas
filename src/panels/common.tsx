// 패널들이 같이 쓰는 작은 도우미
import { useMemo, type ReactNode } from 'react';
import { buildIndex } from '../atlas/format';
import { withGhosts } from '../canvas/flow';
import { nav } from '../canvas/nav';
import { openDoc, select, useApp, type DocRef } from '../state/store';
import type { AtlasIndex } from '../atlas/types';

/** 확정 전 AI 초안(고스트)까지 포함한 색인 */
export function useFlowIndex(): AtlasIndex {
  const project = useApp((s) => s.project);
  const ghosts = useApp((s) => s.ghosts);
  return useMemo(() => buildIndex(withGhosts(project, ghosts)), [project, ghosts]);
}

export function goNode(id: string, opts: { zoom?: boolean } = {}) {
  select([id]);
  if (opts.zoom !== false) void nav.zoomTo(id);
}

export function NodeLink({ id, idx, children }: { id: string; idx: AtlasIndex; children?: ReactNode }) {
  const n = idx.nodes.get(id);
  return (
    <button className="nlink" onClick={() => goNode(id)} title={n ? `${n.label}로 이동` : id}>
      {children ?? n?.label ?? id}
    </button>
  );
}

/** [[링크]] 대상 해석: 일감·결정·AI 기록·자료 id, 또는 노드 id */
export function followLink(target: string, idx: AtlasIndex, nodeId?: string) {
  const t = target.trim();
  const ref: DocRef | null = /^T-\d+/.test(t)
    ? { kind: 'task', id: t }
    : /^ADR-\d+/.test(t)
      ? { kind: 'decision', id: t }
      : /^S-\d{4}/.test(t)
        ? { kind: 'session', id: t }
        : /^SRC-\d+/.test(t)
          ? { kind: 'source', id: t }
          : null;
  if (ref) {
    const node =
      ref.kind === 'task'
        ? idx.tasks.find((x) => x.id === t)?.node
        : ref.kind === 'decision'
          ? idx.decisions.find((x) => x.id === t)?.nodes[0]
          : ref.kind === 'session'
            ? idx.sessions.find((x) => x.id === t)?.nodes[0]
            : idx.sources.find((x) => x.id === t)?.nodes[0];
    openDoc(ref, node ?? nodeId);
    return;
  }
  if (idx.nodes.has(t)) return goNode(t);
  const byLabel = [...idx.nodes.values()].find((n) => n.label === t);
  if (byLabel) return goNode(byLabel.id);
  const wiki = idx.wiki.get(t.endsWith('.md') ? t : `${t}.md`) ?? idx.wiki.get(`wiki/${t}.md`);
  if (wiki?.nodes[0]) {
    select([wiki.nodes[0]], { tab: 'wiki' });
  }
}

/** 클립보드 복사. 막히면 false (호출한 쪽이 텍스트 상자를 보여 준다) */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Opus 5.5 가격 기준 추정 비용 (기획서 11.5: 입력 $4, 출력 $20 / 100만 토큰) */
export function costOf(tokensIn: number, tokensOut: number) {
  return (tokensIn * 4 + tokensOut * 20) / 1e6;
}
export const fmtUsd = (v: number) => (v < 0.01 ? '<$0.01' : `$${v.toFixed(2)}`);
export const fmtTok = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const MOD = isMac ? '⌘' : 'Ctrl';

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
