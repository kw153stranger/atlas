// 왼쪽 탐색: 지도 트리 · 기능 흐름 · 일감 · AI 기록. 지도와 같은 데이터를 목록으로 본다.
import { useEffect, useMemo, useState } from 'react';
import { ancestors } from '../atlas/format';
import { KIND_NAMES, TASK_STATUS_NAMES, type AtlasIndex, type TaskStatus } from '../atlas/types';
import { nav } from '../canvas/nav';
import { emit } from '../lib/bus';
import { choseong } from '../lib/search';
import { openCode, openDoc, select, setLens, useApp } from '../state/store';
import { Empty, useFlowIndex } from './common';

type Tab = 'tree' | 'features' | 'tasks' | 'sessions';

export function LeftNav() {
  const [tab, setTab] = useState<Tab>('tree');
  const idx = useFlowIndex();
  const open = idx.tasks.filter((t) => t.status !== 'done').length;
  return (
    <aside className="panel leftnav" aria-label="탐색">
      <nav className="tabs">
        <button className={tab === 'tree' ? 'on' : ''} onClick={() => setTab('tree')}>
          지도
        </button>
        <button className={tab === 'features' ? 'on' : ''} onClick={() => setTab('features')}>
          기능<span className="cnt">{idx.features.length}</span>
        </button>
        <button className={tab === 'tasks' ? 'on' : ''} onClick={() => setTab('tasks')}>
          일감<span className="cnt">{open}</span>
        </button>
        <button className={tab === 'sessions' ? 'on' : ''} onClick={() => setTab('sessions')}>
          AI 기록<span className="cnt">{idx.sessions.length}</span>
        </button>
      </nav>
      <div className="panel-b">
        {tab === 'tree' && <Tree idx={idx} />}
        {tab === 'features' && <Features idx={idx} />}
        {tab === 'tasks' && <Tasks idx={idx} />}
        {tab === 'sessions' && <Sessions idx={idx} />}
      </div>
    </aside>
  );
}

function goTo(id: string, idx: AtlasIndex) {
  select([id]);
  void nav.zoomTo(id);
  emit('tree-go', { id, kind: idx.nodes.get(id)?.kind });
}

function Tree({ idx }: { idx: AtlasIndex }) {
  const selected = useApp((s) => s.selected);
  const marks = useApp((s) => s.marks);
  const [q, setQ] = useState('');
  const roots = useMemo(() => idx.order.filter((id) => !idx.nodes.get(id)!.parent), [idx]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(roots.filter((r) => idx.nodes.get(r)?.kind === 'system')));

  // 선택한 노드가 보이도록 조상을 펼친다
  useEffect(() => {
    if (!selected[0] || !idx.nodes.has(selected[0])) return;
    const anc = ancestors(idx, selected[0]);
    setExpanded((cur) => {
      if (anc.every((a) => cur.has(a))) return cur;
      const next = new Set(cur);
      anc.forEach((a) => next.add(a));
      return next;
    });
    window.setTimeout(() => document.querySelector(`.tree [data-id="${CSS.escape(selected[0])}"]`)?.scrollIntoView({ block: 'nearest' }), 0);
  }, [selected, idx]);

  const toggle = (id: string) =>
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const matches = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return null;
    const cho = /^[ㄱ-ㅎ]+$/.test(query);
    const out: string[] = [];
    for (const n of idx.nodes.values()) {
      const hit = cho ? choseong(n.label).includes(query) : n.label.toLowerCase().includes(query) || n.members.some((m) => m.name.toLowerCase().includes(query));
      if (hit) out.push(n.id);
      if (out.length > 200) break;
    }
    return out;
  }, [q, idx]);

  const rows: { id: string; depth: number }[] = [];
  if (!matches) {
    const walk = (id: string, depth: number) => {
      rows.push({ id, depth });
      if (expanded.has(id)) for (const c of idx.children.get(id) ?? []) walk(c, depth + 1);
    };
    roots.forEach((r) => walk(r, 0));
  }
  const sel = new Set(selected);

  const row = (id: string, depth: number) => {
    const n = idx.nodes.get(id)!;
    const kids = idx.children.get(id) ?? [];
    const isOpen = expanded.has(id);
    return (
      <li
        key={id}
        data-id={id}
        className={`trow k-${n.kind}${sel.has(id) ? ' sel' : ''}${marks[id] ? ` tm-${marks[id]}` : ''}`}
        style={{ paddingLeft: 6 + depth * 14 }}
      >
        {kids.length > 0 ? (
          <button className="tg" onClick={() => toggle(id)} aria-label={isOpen ? '접기' : '펼치기'} aria-expanded={isOpen}>
            {isOpen ? '▾' : '▸'}
          </button>
        ) : (
          <span className="tg" />
        )}
        <button
          className="tl"
          onClick={() => goTo(id, idx)}
          onDoubleClick={() => n.kind === 'class' && openCode(id)}
          title={`${KIND_NAMES[n.kind]} · ${n.summary || n.label}${n.kind === 'class' ? ' (더블클릭: 코드)' : ''}`}
        >
          <span className="tk">{n.kind === 'class' ? 'C' : n.kind === 'component' ? '▪' : n.kind === 'service' ? '■' : n.kind === 'external' ? '◇' : '◼'}</span>
          <span className="tn">{n.label}</span>
          {n.drift && <span className="tdot drift" title="드리프트" />}
          {n.codeStatus === 'design' && <span className="tdot design" title="설계만 있음" />}
        </button>
      </li>
    );
  };

  return (
    <div className="tree">
      <input className="filter" placeholder="이름·멤버로 거르기 (초성 가능)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="지도 거르기" />
      <ul>
        {matches
          ? matches.map((id) => (
              <li key={id} data-id={id} className={`trow k-${idx.nodes.get(id)!.kind}${sel.has(id) ? ' sel' : ''}`}>
                <button className="tl" onClick={() => goTo(id, idx)} onDoubleClick={() => idx.nodes.get(id)!.kind === 'class' && openCode(id)}>
                  <span className="tn">{idx.nodes.get(id)!.label}</span>
                  <span className="tp">{ancestors(idx, id).slice(-1).map((a) => idx.nodes.get(a)?.label)}</span>
                </button>
              </li>
            ))
          : rows.map((r) => row(r.id, r.depth))}
      </ul>
      {matches && matches.length === 0 && <Empty>맞는 노드가 없습니다.</Empty>}
    </div>
  );
}

function Features({ idx }: { idx: AtlasIndex }) {
  const lens = useApp((s) => s.lens);
  const featureId = useApp((s) => s.featureId);
  const tour = useApp((s) => s.tour);
  if (idx.features.length === 0) return <Empty>기능 흐름이 없습니다. .atlas/features/에 기능이 지나가는 노드 순서를 적습니다.</Empty>;
  return (
    <div>
      <p className="hint pad">기능 하나가 어떤 노드를 어떤 순서로 지나가는지 봅니다. 렌즈를 켜면 지도에서 그 경로만 밝아집니다.</p>
      <ul className="items">
        {idx.features.map((f) => {
          const on = lens === 'feature' && featureId === f.id;
          return (
            <li key={f.id} className={on ? 'on' : ''}>
              <button
                className="item"
                onClick={() => {
                  setLens('feature', f.id);
                  void nav.fitIds(f.steps);
                }}
              >
                <span className="it">{f.title}</span>
                <span className="isub">
                  노드 {f.steps.length}개 · {f.steps.slice(0, 3).map((s) => idx.nodes.get(s)?.label ?? s).join(' → ')} …
                </span>
              </button>
              <button
                className={`mini${tour?.featureId === f.id ? ' on' : ''}`}
                onClick={() => {
                  setLens('feature', f.id);
                  useApp.setState({ tour: { featureId: f.id, index: 0, playing: true } });
                  emit('tour-start', { featureId: f.id });
                }}
                title="한 단계씩 따라가기"
              >
                둘러보기
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const STATUS_ORDER: TaskStatus[] = ['blocked', 'doing', 'todo', 'done'];

function Tasks({ idx }: { idx: AtlasIndex }) {
  const [showDone, setShowDone] = useState(false);
  if (idx.tasks.length === 0) return <Empty>일감이 없습니다.</Empty>;
  return (
    <div>
      {STATUS_ORDER.map((st) => {
        const list = idx.tasks.filter((t) => t.status === st);
        if (!list.length) return null;
        const collapsed = st === 'done' && !showDone;
        return (
          <section key={st} className={`tgroup s-${st}`}>
            <h5>
              <span className={`sdot s-${st}`} />
              {TASK_STATUS_NAMES[st]} <span className="cnt">{list.length}</span>
              {st === 'done' && (
                <button className="link" onClick={() => setShowDone(!showDone)}>
                  {showDone ? '접기' : '펼치기'}
                </button>
              )}
            </h5>
            {!collapsed && (
              <ul className="items">
                {list.map((t) => (
                  <li key={t.id}>
                    <button
                      className="item"
                      onClick={() => {
                        openDoc({ kind: 'task', id: t.id }, t.node);
                        if (t.node) void nav.zoomTo(t.node);
                      }}
                    >
                      <span className="iid">{t.id}</span>
                      <span className="it">{t.title}</span>
                      <span className="isub">
                        {t.node ? idx.nodes.get(t.node)?.label ?? t.node : '노드 없음'}
                        {t.assignee ? ` · ${t.assignee}` : ''}
                        {t.blockedBy ? ` · ${t.blockedBy}` : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      <button className="link pad" onClick={() => setLens('task')}>
        지도에서 일감 렌즈로 보기 (2)
      </button>
    </div>
  );
}

function Sessions({ idx }: { idx: AtlasIndex }) {
  const list = [...idx.sessions].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  if (list.length === 0) return <Empty>AI 작업 기록이 없습니다.</Empty>;
  return (
    <div>
      <p className="hint pad">에이전트와 한 작업은 끝날 때마다 .atlas/sessions/에 남고, 작업한 노드에 붙습니다.</p>
      <ul className="items">
        {list.map((s) => (
          <li key={s.id}>
            <button
              className="item"
              onClick={() => {
                openDoc({ kind: 'session', id: s.id }, s.nodes[0]);
                if (s.nodes[0]) void nav.zoomTo(s.nodes[0]);
              }}
            >
              <span className="iid">{s.date}</span>
              <span className="it">{s.title}</span>
              <span className="isub">
                {s.nodes.map((n) => idx.nodes.get(n)?.label ?? n).join(', ')}
                {s.result ? ` · ${s.result}` : ''}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button className="link pad" onClick={() => setLens('ai')}>
        지도에서 AI 작업 렌즈로 보기 (3)
      </button>
    </div>
  );
}
