// 인스펙터: 선택한 노드의 위키·자료·일감·결정·AI 기록·코드를 한곳에 모은다 (기획서의 '지식이 노드에 붙는다').
import { useLayoutEffect, useMemo, useState } from 'react';
import {
  ancestors,
  codeFilesFor,
  decisionsFor,
  sessionsFor,
  sourcesFor,
  tasksFor,
  wikiFor,
} from '../atlas/format';
import { EDGE_KIND_NAMES, KIND_NAMES, LEVEL_NAMES, TASK_STATUS_NAMES, type AtlasIndex, type EdgeKind, type TaskStatus } from '../atlas/types';
import { nav } from '../canvas/nav';
import { emit } from '../lib/bus';
import { Markdown } from '../lib/Markdown';
import { showImpact } from '../agent/actions';
import { startScenarioA } from '../agent/scenarioA';
import { startScenarioB } from '../scenario/guideB';
import {
  appendLog,
  metrics,
  openCode,
  openDoc,
  select,
  selectEdge,
  setTaskStatus,
  updateProject,
  useApp,
  type InspectorTab,
} from '../state/store';
import { costOf, Empty, followLink, fmtTok, fmtUsd, NodeLink, useFlowIndex } from './common';

export function askHere(ids: string[]) {
  const s = useApp.getState();
  useApp.setState({ contextIds: ids, panels: s.panels.agent ? s.panels : { ...s.panels, agent: true } });
  window.setTimeout(() => document.getElementById('composer')?.focus(), 30);
  emit('ask-here', { ids });
}

export function openPack(ids: string[]) {
  useApp.setState({ contextIds: ids, overlay: 'pack' });
  emit('pack-open', { ids });
}

/** 선택 → 인스펙터 반영까지 걸린 시간 (기획서 목표 100ms 이하) */
function useSelectTiming(key: string) {
  useLayoutEffect(() => {
    const t0 = metrics.selectT0;
    if (!t0) return;
    metrics.selectT0 = 0;
    requestAnimationFrame(() => {
      metrics.selectSamples.push(performance.now() - t0);
      if (metrics.selectSamples.length > 400) metrics.selectSamples.shift();
    });
  }, [key]);
}

export function Inspector() {
  const idx = useFlowIndex();
  const selected = useApp((s) => s.selected);
  const selectedEdge = useApp((s) => s.selectedEdge);
  const openedDoc = useApp((s) => s.openedDoc);
  useSelectTiming(selected.join(','));

  let body;
  if (openedDoc) body = <DocDetail idx={idx} />;
  else if (selectedEdge) body = <EdgeDetail key={selectedEdge} id={selectedEdge} idx={idx} />;
  else if (selected.length === 1) body = <NodeDetail key={selected[0]} id={selected[0]} idx={idx} />;
  else if (selected.length > 1) body = <MultiDetail ids={selected} idx={idx} />;
  else body = <Overview idx={idx} />;

  return (
    <section className="panel inspector" aria-label="인스펙터">
      <header className="panel-h">
        <span className="panel-t">인스펙터</span>
        <button className="icon" onClick={() => useApp.setState((s) => ({ panels: { ...s.panels, right: false } }))} title="인스펙터 닫기" aria-label="인스펙터 닫기">
          ×
        </button>
      </header>
      <div className="panel-b">{body}</div>
    </section>
  );
}

// ── 노드 ────────────────────────────────────────────────────────
const TABS: { id: InspectorTab; label: string }[] = [
  { id: 'wiki', label: '위키' },
  { id: 'sources', label: '자료' },
  { id: 'tasks', label: '일감' },
  { id: 'decisions', label: '결정' },
  { id: 'sessions', label: 'AI 기록' },
  { id: 'code', label: '코드' },
];

function NodeDetail({ id, idx }: { id: string; idx: AtlasIndex }) {
  const tab = useApp((s) => s.inspectorTab);
  const ghost = useApp((s) => s.ghosts.nodes.some((g) => g.id === id));
  const mark = useApp((s) => s.marks[id]);
  const data = useMemo(() => {
    if (!idx.nodes.has(id)) return null;
    return {
      wiki: wikiFor(idx, id),
      sources: sourcesFor(idx, id),
      tasks: tasksFor(idx, id, { withAncestors: true }),
      decisions: decisionsFor(idx, id),
      sessions: sessionsFor(idx, id),
      files: codeFilesFor(idx, id),
    };
  }, [idx, id]);
  const n = idx.nodes.get(id);
  if (!n || !data) return <Empty>이 노드는 지도에 없습니다 ({id})</Empty>;
  const open = data.tasks.filter((t) => t.status !== 'done').length;
  const counts: Record<InspectorTab, string> = {
    wiki: data.wiki ? '' : '0',
    sources: String(data.sources.length),
    tasks: data.tasks.length ? `${open}/${data.tasks.length}` : '0',
    decisions: String(data.decisions.length),
    sessions: String(data.sessions.length),
    code: String(data.files.length),
  };
  const anc = ancestors(idx, id);
  const setTab = (t: InspectorTab) => {
    useApp.setState({ inspectorTab: t });
    emit('tab', { tab: t, id });
  };

  return (
    <div className="ins-node">
      <div className="ins-head">
        <div className="kicker">
          L{n.level} · {KIND_NAMES[n.kind]}
          {n.stereotype ? ` «${n.stereotype}»` : ''}
          {ghost && <span className="tag t-add">AI 초안</span>}
          {mark && !ghost && <span className={`tag t-${mark}`}>{MARK_TEXT[mark]}</span>}
        </div>
        <h2>{n.label}</h2>
        {anc.length > 0 && (
          <div className="crumbs">
            {anc.map((a, i) => (
              <span key={a}>
                {i > 0 && <span className="sep">›</span>}
                <NodeLink id={a} idx={idx} />
              </span>
            ))}
          </div>
        )}
        {n.summary && <p className="sum">{n.summary}</p>}
        {n.drift && (
          <p className="note n-drift">
            <b>드리프트</b> 설계와 코드가 다릅니다 — {n.drift}
          </p>
        )}
        {ghost && <p className="note n-ghost">아직 확정되지 않은 AI 설계 초안입니다. 에이전트 패널에서 확정하면 지도에 남습니다.</p>}
        <div className="acts">
          <button onClick={() => void nav.zoomTo(id)}>{n.kind === 'class' ? '가운데로' : '줌인'}</button>
          {n.kind === 'class' && (
            <button onClick={() => openCode(id)} disabled={ghost}>
              코드 열기 <span className="k">L4</span>
            </button>
          )}
          <button onClick={() => openPack([id])}>맥락 팩</button>
          <button onClick={() => askHere([id])}>여기서 지시</button>
          <button onClick={() => showImpact(id)}>영향 보기</button>
        </div>
      </div>
      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            {t.label}
            {counts[t.id] && counts[t.id] !== '' ? <span className={`cnt${counts[t.id] === '0' ? ' zero' : ''}`}>{counts[t.id]}</span> : null}
          </button>
        ))}
      </nav>
      <div className="tab-b">
        {tab === 'wiki' && <WikiTab id={id} idx={idx} wiki={data.wiki} />}
        {tab === 'sources' && <SourcesTab id={id} list={data.sources} />}
        {tab === 'tasks' && <TasksTab id={id} idx={idx} list={data.tasks} />}
        {tab === 'decisions' && <DecisionsTab id={id} list={data.decisions} />}
        {tab === 'sessions' && <SessionsTab id={id} list={data.sessions} />}
        {tab === 'code' && <CodeTab id={id} idx={idx} files={data.files} />}
      </div>
    </div>
  );
}

const MARK_TEXT: Record<string, string> = {
  added: '추가 예정',
  modified: '수정 예정',
  deleted: '삭제 예정',
  impact: '영향 받음',
  changed: '방금 변경됨',
};

function WikiTab({ id, idx, wiki }: { id: string; idx: AtlasIndex; wiki: ReturnType<typeof wikiFor> }) {
  if (!wiki) return <Empty>위키가 없습니다. 기획 문서·회의록을 이 노드에 끌어다 놓으면 에이전트가 위키 정리를 제안합니다.</Empty>;
  const own = wiki.nodes.includes(id) || idx.nodes.get(id)?.wiki === wiki.path;
  const owner = wiki.nodes.find((x) => idx.nodes.has(x));
  return (
    <div className="wiki">
      <div className="docmeta">
        <span className="path">.atlas/{wiki.path}</span>
        {!own && owner && (
          <span>
            · 상위 노드 <NodeLink id={owner} idx={idx} />의 위키
          </span>
        )}
      </div>
      <Markdown text={wiki.body} onLink={(t) => followLink(t, idx, id)} />
    </div>
  );
}

function SourcesTab({ id, list }: { id: string; list: ReturnType<typeof sourcesFor> }) {
  return (
    <div>
      {list.length === 0 && <Empty>붙은 자료가 없습니다.</Empty>}
      <ul className="items">
        {list.map((s) => (
          <li key={s.id}>
            <button className="item" onClick={() => openDoc({ kind: 'source', id: s.id }, id)}>
              <span className="iid">{s.id}</span>
              <span className="it">{s.title}</span>
              <span className="isub">
                {s.kind} · {s.location ?? '위치 없음'}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="hint pad">파일을 지도 위 노드에 끌어다 놓으면 자료로 붙고, 에이전트가 요약합니다 (원본은 위치만 기록).</p>
    </div>
  );
}

function StatusSelect({ id, status }: { id: string; status: TaskStatus }) {
  return (
    <select
      className={`status s-${status}`}
      value={status}
      onChange={(e) => setTaskStatus(id, e.target.value as TaskStatus)}
      onClick={(e) => e.stopPropagation()}
      aria-label={`${id} 상태`}
    >
      {(Object.keys(TASK_STATUS_NAMES) as TaskStatus[]).map((s) => (
        <option key={s} value={s}>
          {TASK_STATUS_NAMES[s]}
        </option>
      ))}
    </select>
  );
}

function TasksTab({ id, idx, list }: { id: string; idx: AtlasIndex; list: ReturnType<typeof tasksFor> }) {
  const order: TaskStatus[] = ['blocked', 'doing', 'todo', 'done'];
  const sorted = [...list].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.id.localeCompare(b.id));
  return (
    <div>
      {sorted.length === 0 && <Empty>일감이 없습니다. 에이전트에게 "일감으로 나눠줘"라고 지시해 보세요.</Empty>}
      <ul className="items">
        {sorted.map((t) => {
          const inherited = t.node && t.node !== id && !idx.children.get(id)?.includes(t.node) && ancestors(idx, id).includes(t.node);
          return (
            <li key={t.id} className={`task s-${t.status}`}>
              <button className="item" onClick={() => openDoc({ kind: 'task', id: t.id }, id)}>
                <span className="iid">{t.id}</span>
                <span className="it">{t.title}</span>
                <span className="isub">
                  {t.assignee ? `${t.assignee} · ` : ''}
                  {t.node && t.node !== id ? `${inherited ? '상위' : '안쪽'}: ${idx.nodes.get(t.node)?.label ?? t.node}` : '이 노드'}
                  {t.blockedBy ? ` · 막힘: ${t.blockedBy}` : ''}
                </span>
              </button>
              <StatusSelect id={t.id} status={t.status} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function DecisionsTab({ id, list }: { id: string; list: ReturnType<typeof decisionsFor> }) {
  return (
    <div>
      {list.length === 0 && <Empty>이 노드에 걸린 결정 기록이 없습니다.</Empty>}
      <ul className="items">
        {list.map((d) => (
          <li key={d.id}>
            <button className="item" onClick={() => openDoc({ kind: 'decision', id: d.id }, id)}>
              <span className="iid">{d.id}</span>
              <span className="it">{d.title}</span>
              <span className="isub">
                <span className={`dstat d-${d.status}`}>{d.status === 'accepted' ? '확정' : d.status === 'proposed' ? '제안' : d.status}</span>
                {d.date ? ` · ${d.date}` : ''}
              </span>
            </button>
            {d.guardrails.length > 0 && (
              <ul className="guard">
                {d.guardrails.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SessionsTab({ id, list }: { id: string; list: ReturnType<typeof sessionsFor> }) {
  const sorted = [...list].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  return (
    <div>
      {sorted.length === 0 && <Empty>이 노드에서 한 AI 작업 기록이 없습니다.</Empty>}
      <ul className="items">
        {sorted.map((s) => (
          <li key={s.id}>
            <button className="item" onClick={() => openDoc({ kind: 'session', id: s.id }, id)}>
              <span className="iid">{s.date}</span>
              <span className="it">{s.title}</span>
              <span className="isub">
                {s.agent ?? '에이전트'}
                {s.files.length ? ` · 파일 ${s.files.length}` : ''}
                {s.tokensIn ? ` · ${fmtTok(s.tokensIn + (s.tokensOut ?? 0))} 토큰` : ''}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CodeTab({ id, idx, files }: { id: string; idx: AtlasIndex; files: { nodeId: string; path: string }[] }) {
  const n = idx.nodes.get(id)!;
  if (n.kind === 'class') {
    return (
      <div className="codetab">
        <p className={`cstat cs-${n.codeStatus}`}>
          {n.codeStatus === 'linked'
            ? '코드와 연결됨'
            : n.codeStatus === 'stub'
              ? '예제 밖 클래스 — 구조만 있는 뼈대 코드로 보여 줍니다'
              : '설계만 있음 — 아직 코드가 없습니다'}
        </p>
        {n.codePath && <p className="path">{n.codePath}</p>}
        <ul className="members">
          {n.members.map((m) => (
            <li key={m.sig}>
              <button onClick={() => openCode(id, m.name)} title="코드에서 이 멤버로 이동">
                {m.sig}
              </button>
            </li>
          ))}
        </ul>
        <button className="primary-ink" onClick={() => openCode(id)}>
          코드 열기 (L4)
        </button>
      </div>
    );
  }
  return (
    <div>
      {files.length === 0 && <Empty>연결된 코드 파일이 없습니다.</Empty>}
      <ul className="items">
        {files.map((f) => (
          <li key={f.path}>
            <button className="item" onClick={() => openCode(f.nodeId)}>
              <span className="it mono">{f.path.split('/').pop()}</span>
              <span className="isub">
                {idx.nodes.get(f.nodeId)?.label} · {f.path}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── 여러 개 선택 ────────────────────────────────────────────────
function MultiDetail({ ids, idx }: { ids: string[]; idx: AtlasIndex }) {
  return (
    <div className="ins-node">
      <div className="ins-head">
        <div className="kicker">노드 {ids.length}개 선택</div>
        <h2>함께 다루기</h2>
        <p className="sum">여러 노드를 한 번에 맥락으로 넘길 수 있습니다. 맥락 팩은 노드별 정보를 합치고 겹치는 결정·일감은 한 번만 넣습니다.</p>
        <div className="acts">
          <button onClick={() => openPack(ids)}>맥락 팩</button>
          <button onClick={() => askHere(ids)}>함께 지시</button>
          <button onClick={() => void nav.fitIds(ids)}>모두 보기</button>
        </div>
      </div>
      <ul className="items">
        {ids.map((id) => {
          const n = idx.nodes.get(id);
          return (
            <li key={id}>
              <button className="item" onClick={() => select([id])}>
                <span className="it">{n?.label ?? id}</span>
                <span className="isub">{n ? `${KIND_NAMES[n.kind]} · L${n.level}` : ''}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ── 연결 ────────────────────────────────────────────────────────
function EdgeDetail({ id, idx }: { id: string; idx: AtlasIndex }) {
  const e = idx.edges.find((x) => x.id === id);
  const real = useApp((s) => s.project.canvas.edges.some((x) => x.id === id));
  const [label, setLabel] = useState(e?.label ?? '');
  if (!e) return <Empty>연결을 찾을 수 없습니다.</Empty>;
  const a = idx.nodes.get(e.from);
  const b = idx.nodes.get(e.to);
  const patch = (fn: (x: Record<string, unknown>) => Record<string, unknown>, log: string) => {
    updateProject((p) => ({
      ...p,
      canvas: { ...p.canvas, edges: p.canvas.edges.map((x) => (x.id === id ? (fn(x as Record<string, unknown>) as typeof x) : x)) },
    }));
    appendLog(log);
  };
  return (
    <div className="ins-node">
      <div className="ins-head">
        <div className="kicker">
          연결 · {LEVEL_NAMES[e.level]} · {EDGE_KIND_NAMES[e.kind]}
        </div>
        <h2 className="edge-h">
          <NodeLink id={e.from} idx={idx} /> <span className="arrow">→</span> <NodeLink id={e.to} idx={idx} />
        </h2>
        {e.note && <p className="sum">{e.note}</p>}
        {!real && <p className="note n-ghost">AI 초안의 연결입니다. 확정되면 편집할 수 있습니다.</p>}
      </div>
      <div className="form">
        <label>
          종류
          <select
            value={e.kind}
            disabled={!real}
            onChange={(ev) => {
              const kind = ev.target.value as EdgeKind;
              patch((x) => ({ ...x, atlas: { ...(x.atlas as object), kind } }), `설계 · 연결 종류 변경: ${a?.label} → ${b?.label} (${EDGE_KIND_NAMES[kind]})`);
            }}
          >
            {(Object.keys(EDGE_KIND_NAMES) as EdgeKind[]).map((k) => (
              <option key={k} value={k}>
                {EDGE_KIND_NAMES[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          라벨 (무엇이 오가는지)
          <input
            value={label}
            disabled={!real}
            onChange={(ev) => setLabel(ev.target.value)}
            onBlur={() => {
              if (label !== e.label) patch((x) => ({ ...x, label }), `설계 · 연결 라벨 변경: ${a?.label} → ${b?.label} "${label}"`);
            }}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter') (ev.target as HTMLInputElement).blur();
            }}
          />
        </label>
        <div className="acts">
          <button onClick={() => void nav.fitIds([e.from, e.to])}>양쪽 보기</button>
          <button
            className="danger"
            disabled={!real}
            onClick={() => {
              updateProject((p) => ({ ...p, canvas: { ...p.canvas, edges: p.canvas.edges.filter((x) => x.id !== id) } }));
              appendLog(`설계 · 연결 삭제: ${a?.label} → ${b?.label}`);
              selectEdge(null);
            }}
          >
            연결 삭제
          </button>
        </div>
        <p className="hint">연결은 .atlas/canvas/main.canvas의 edges에 저장됩니다. 종류: 호출(실선) · 이벤트(긴 점선) · 데이터(점) · 의존(짧은 점선)</p>
      </div>
    </div>
  );
}

// ── 문서 상세 ───────────────────────────────────────────────────
function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="row">
      <dt>{k}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Links({ ids, idx }: { ids: string[]; idx: AtlasIndex }) {
  if (!ids.length) return <>-</>;
  return (
    <>
      {ids.map((n, i) => (
        <span key={n}>
          {i > 0 && ', '}
          {idx.nodes.has(n) ? <NodeLink id={n} idx={idx} /> : <span className="mono">{n}</span>}
        </span>
      ))}
    </>
  );
}

function DocLinks({ ids, idx, kind }: { ids: string[]; idx: AtlasIndex; kind: 'task' | 'decision' | 'source' }) {
  if (!ids.length) return <>-</>;
  return (
    <>
      {ids.map((d, i) => (
        <span key={d}>
          {i > 0 && ', '}
          <button className="nlink" onClick={() => followLink(d, idx)}>
            {d}
            {kind === 'decision' ? ` ${idx.decisions.find((x) => x.id === d)?.title ?? ''}` : ''}
          </button>
        </span>
      ))}
    </>
  );
}

function DocDetail({ idx }: { idx: AtlasIndex }) {
  const ref = useApp((s) => s.openedDoc)!;
  const selected = useApp((s) => s.selected);
  const back = (
    <button className="back" onClick={() => openDoc(null)}>
      ← {selected[0] ? `${idx.nodes.get(selected[0])?.label ?? ''} 목록` : '돌아가기'}
    </button>
  );
  const onLink = (t: string) => followLink(t, idx, selected[0]);

  if (ref.kind === 'task') {
    const t = idx.tasks.find((x) => x.id === ref.id);
    if (!t) return <>{back}<Empty>일감 {ref.id}을 찾을 수 없습니다.</Empty></>;
    return (
      <div className="doc">
        {back}
        <div className="kicker">일감 · {t.id}</div>
        <h2>{t.title}</h2>
        <dl className="meta">
          <Row k="상태">
            <StatusSelect id={t.id} status={t.status} />
          </Row>
          {t.blockedBy && <Row k="막힌 이유">{t.blockedBy}</Row>}
          <Row k="노드">{t.node ? <Links ids={[t.node]} idx={idx} /> : '-'}</Row>
          {t.assignee && <Row k="담당">{t.assignee}</Row>}
          {t.feature && <Row k="기능">{idx.features.find((f) => f.id === t.feature)?.title ?? t.feature}</Row>}
          {t.created && <Row k="만든 날">{t.created}</Row>}
        </dl>
        <Markdown text={t.body} onLink={onLink} />
        <p className="path">.atlas/{t.path}</p>
      </div>
    );
  }
  if (ref.kind === 'decision') {
    const d = idx.decisions.find((x) => x.id === ref.id);
    if (!d) return <>{back}<Empty>결정 {ref.id}을 찾을 수 없습니다.</Empty></>;
    return (
      <div className="doc">
        {back}
        <div className="kicker">결정 기록 · {d.id}</div>
        <h2>{d.title}</h2>
        <dl className="meta">
          <Row k="상태">
            <span className={`dstat d-${d.status}`}>{d.status === 'accepted' ? '확정' : d.status === 'proposed' ? '제안 (확정 전)' : d.status}</span>
          </Row>
          {d.date && <Row k="날짜">{d.date}</Row>}
          <Row k="노드">
            <Links ids={d.nodes} idx={idx} />
          </Row>
          <Row k="근거 자료">
            <DocLinks ids={d.sources} idx={idx} kind="source" />
          </Row>
        </dl>
        {d.guardrails.length > 0 && (
          <div className="guardbox">
            <div className="kicker">가드레일 — 에이전트가 지시를 받을 때 함께 받는 규칙</div>
            <ul>
              {d.guardrails.map((g) => (
                <li key={g}>{g}</li>
              ))}
            </ul>
          </div>
        )}
        <Markdown text={d.body} onLink={onLink} />
        <p className="path">.atlas/{d.path}</p>
      </div>
    );
  }
  if (ref.kind === 'session') {
    const s = idx.sessions.find((x) => x.id === ref.id);
    if (!s) return <>{back}<Empty>AI 기록 {ref.id}을 찾을 수 없습니다.</Empty></>;
    const byPath = new Map([...idx.nodes.values()].filter((n) => n.codePath).map((n) => [n.codePath!, n.id]));
    return (
      <div className="doc">
        {back}
        <div className="kicker">AI 작업 기록 · {s.date}</div>
        <h2>{s.title}</h2>
        <dl className="meta">
          <Row k="에이전트">{s.agent ?? '-'}</Row>
          {s.autonomy && <Row k="자율 수준">{s.autonomy === 'approve' ? '승인 후 실행' : s.autonomy === 'auto' ? '범위 내 자율' : s.autonomy === 'suggest' ? '제안' : s.autonomy}</Row>}
          <Row k="노드">
            <Links ids={s.nodes} idx={idx} />
          </Row>
          {s.tasks.length > 0 && (
            <Row k="일감">
              <DocLinks ids={s.tasks} idx={idx} kind="task" />
            </Row>
          )}
          {s.decisions.length > 0 && (
            <Row k="결정">
              <DocLinks ids={s.decisions} idx={idx} kind="decision" />
            </Row>
          )}
          {s.tokensIn !== undefined && (
            <Row k="토큰">
              입력 {s.tokensIn.toLocaleString()} · 출력 {(s.tokensOut ?? 0).toLocaleString()} · 약 {fmtUsd(costOf(s.tokensIn, s.tokensOut ?? 0))} (추정)
            </Row>
          )}
          {s.result && <Row k="결과">{s.result}</Row>}
        </dl>
        {s.files.length > 0 && (
          <div className="files">
            <div className="kicker">바뀐 파일</div>
            <ul>
              {s.files.map((f) => {
                const nid = byPath.get(f);
                return (
                  <li key={f}>
                    {nid ? (
                      <button className="nlink mono" onClick={() => openCode(nid)}>
                        {f}
                      </button>
                    ) : (
                      <span className="mono">{f}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <Markdown text={s.body} onLink={onLink} />
        <p className="path">.atlas/{s.path}</p>
      </div>
    );
  }
  const src = idx.sources.find((x) => x.id === ref.id);
  if (!src) return <>{back}<Empty>자료 {ref.id}을 찾을 수 없습니다.</Empty></>;
  return (
    <div className="doc">
      {back}
      <div className="kicker">자료 · {src.id}</div>
      <h2>{src.title}</h2>
      <dl className="meta">
        <Row k="종류">{src.kind}</Row>
        <Row k="원본 위치">{src.location ?? '-'}</Row>
        <Row k="노드">
          <Links ids={src.nodes} idx={idx} />
        </Row>
        {src.added && <Row k="붙인 날">{src.added}</Row>}
      </dl>
      <div className="kicker">요약</div>
      <Markdown text={src.body} onLink={onLink} />
      <p className="path">.atlas/{src.path}</p>
    </div>
  );
}

// ── 아무것도 선택하지 않았을 때 ─────────────────────────────────
function Overview({ idx }: { idx: AtlasIndex }) {
  const meta = useApp((s) => s.project.meta);
  const log = useApp((s) => s.project.other['log.md'] ?? '');
  const dataset = useApp((s) => s.dataset);
  const recent = log
    .split('\n')
    .filter((l) => l.startsWith('- '))
    .slice(-8)
    .reverse();
  const open = idx.tasks.filter((t) => t.status !== 'done').length;
  const stats: [string, string | number][] = [
    ['노드', idx.nodes.size],
    ['연결', idx.edges.length],
    ['위키', idx.wiki.size],
    ['결정', idx.decisions.length],
    ['일감', `${open}/${idx.tasks.length}`],
    ['AI 기록', idx.sessions.length],
    ['자료', idx.sources.length],
  ];
  return (
    <div className="overview">
      <div className="kicker">프로젝트</div>
      <h2>{meta.name ?? '이름 없음'}</h2>
      {meta.description && <p className="sum">{meta.description}</p>}
      <dl className="meta">
        {meta.repository && <Row k="저장소">{meta.repository}</Row>}
        {meta.stack?.length ? <Row k="스택">{meta.stack.join(' · ')}</Row> : null}
        {meta.agent?.name && (
          <Row k="에이전트">
            {meta.agent.name} ({meta.agent.protocol?.toUpperCase()})
          </Row>
        )}
      </dl>
      <div className="stats">
        {stats.map(([k, v]) => (
          <div key={k}>
            <b>{typeof v === 'number' ? v.toLocaleString() : v}</b>
            <span>{k}</span>
          </div>
        ))}
      </div>
      {dataset !== 'stress' && (
        <>
          <h4>처음이라면</h4>
          <ol className="start">
            <li>휠이나 더블클릭으로 들어가면 시스템 → 서비스 → 컴포넌트 → 클래스로 보이는 수준이 바뀝니다.</li>
            <li>노드를 클릭하면 여기에 위키·결정·일감·AI 기록이 모입니다.</li>
            <li>클래스를 더블클릭하거나 멤버를 클릭하면 코드(L4)가 열립니다.</li>
            <li>노드를 고른 채 오른쪽 아래에서 지시하면 그 노드의 맥락 팩이 함께 갑니다.</li>
          </ol>
          <div className="acts">
            <button onClick={() => startScenarioB()}>시나리오 B: 지도에서 코드까지</button>
            <button onClick={() => startScenarioA()}>시나리오 A: 새 기능 만들기</button>
          </div>
        </>
      )}
      {recent.length > 0 && (
        <>
          <h4>최근 기록 (log.md)</h4>
          <ul className="log">
            {recent.map((l, i) => (
              <li key={i}>{l.slice(2)}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
