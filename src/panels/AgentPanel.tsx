// 에이전트 패널: 대화 · 계획 승인 · 실행 로그. 응답은 미리 쓴 대본이다 (실제 AI를 부르지 않는다).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buildContextPack } from '../atlas/contextPack';
import { buildIndex } from '../atlas/format';
import { cardAction, instruct } from '../agent/actions';
import { answer, isPending, stopAgent } from '../agent/engine';
import { diffStat, hunks, lineDiff } from '../lib/diff';
import { openCode, useApp, type Autonomy, type ChatMsg, type LogLine } from '../state/store';
import { openPack } from './Inspector';
import { costOf, fmtTok, fmtUsd, useFlowIndex } from './common';

const AUTONOMY: { id: Autonomy; label: string; hint: string }[] = [
  { id: 'suggest', label: '제안', hint: '설명·설계 초안·계획만 만든다. 파일은 바꾸지 않는다' },
  { id: 'approve', label: '승인 후 실행', hint: '계획을 사람이 승인해야 실행한다 (기본)' },
  { id: 'auto', label: '범위 내 자율', hint: '맥락 범위 안의 변경은 바로 실행하고, 밖으로 나가면 승인을 받는다' },
];

export function AgentPanel() {
  const [tab, setTab] = useState<'chat' | 'log'>('chat');
  const logCount = useApp((s) => s.log.length);
  const autonomy = useApp((s) => s.autonomy);
  return (
    <section className="panel agent" aria-label="에이전트">
      <header className="panel-h">
        <span className="panel-t">에이전트</span>
        <span className="agent-id" title="실제 제품에서는 ACP로 연결한 코딩 에이전트. 이 프로토타입은 미리 쓴 대본으로 응답합니다">
          Claude Code · ACP <span className="tag t-script">대본</span>
        </span>
        <span className="grow" />
        <button className="icon" onClick={() => useApp.setState((s) => ({ panels: { ...s.panels, agent: false } }))} title="에이전트 패널 닫기" aria-label="에이전트 패널 닫기">
          ×
        </button>
      </header>
      <div className="agent-bar">
        <div className="seg" role="radiogroup" aria-label="자율 수준">
          {AUTONOMY.map((a) => (
            <button key={a.id} role="radio" aria-checked={autonomy === a.id} className={autonomy === a.id ? 'on' : ''} title={a.hint} onClick={() => useApp.setState({ autonomy: a.id })}>
              {a.label}
            </button>
          ))}
        </div>
        <span className="grow" />
        <nav className="tabs mini">
          <button className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>
            대화
          </button>
          <button className={tab === 'log' ? 'on' : ''} onClick={() => setTab('log')}>
            실행 로그{logCount ? <span className="cnt">{logCount}</span> : null}
          </button>
        </nav>
      </div>
      {tab === 'chat' ? <Chat /> : <Log />}
      <Composer />
    </section>
  );
}

// ── 대화 ────────────────────────────────────────────────────────
const typed = new Set<number>();

function TypeText({ id, text, stream }: { id: number; text: string; stream?: boolean }) {
  const speed = useApp((s) => s.speed);
  const instant = !stream || typed.has(id) || speed === 0;
  const [n, setN] = useState(instant ? text.length : 0);
  useEffect(() => {
    if (n >= text.length) {
      typed.add(id);
      return;
    }
    const step = Math.max(2, Math.ceil(text.length / 55));
    const t = window.setTimeout(() => setN((v) => Math.min(text.length, v + step)), 16);
    return () => window.clearTimeout(t);
  }, [n, text, id]);
  return (
    <>
      {text.slice(0, n)}
      {n < text.length && <span className="caret" aria-hidden />}
    </>
  );
}

function Chat() {
  const messages = useApp((s) => s.messages);
  const busy = useApp((s) => s.busy);
  const ref = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  useEffect(() => {
    const el = ref.current;
    const box = inner.current;
    if (!el || !box) return;
    const onScroll = () => {
      pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(box);
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
    };
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    const last = messages[messages.length - 1];
    if (el && (pinned.current || last?.role === 'user')) {
      el.scrollTop = el.scrollHeight;
      pinned.current = true;
    }
  }, [messages.length, messages]);
  return (
    <div className="chat" ref={ref} aria-live="polite">
      <div ref={inner}>
        {messages.length === 0 && <ChatEmpty />}
        {messages.map((m) => (
          <Msg key={m.id} m={m} />
        ))}
        {busy && (
          <div className="msg working">
            <span className="dots" aria-hidden>
              <i />
              <i />
              <i />
            </span>
            에이전트가 작업 중입니다
            <button className="link" onClick={stopAgent}>
              중지
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ChatEmpty() {
  return (
    <div className="chat-empty">
      <p>
        지도에서 노드를 고르고 지시하면, 그 노드의 <b>맥락 팩</b>(위키·결정·가드레일·일감·연결·코드 위치)이 함께 에이전트에게 갑니다.
      </p>
      <p className="hint">대본이 있는 지시: "부분 취소 지원해줘"(시나리오 B), "설명해줘", "영향 보여줘", "일감으로 나눠줘". 다른 지시는 맥락 팩으로 만든 일반 계획을 보여 줍니다.</p>
    </div>
  );
}

function CtxChips({ ids }: { ids: string[] }) {
  const idx = useFlowIndex();
  if (!ids.length) return null;
  return (
    <div className="ctxline">
      맥락:{' '}
      {ids.map((id) => (
        <span key={id} className="chip sm">
          {idx.nodes.get(id)?.label ?? id}
        </span>
      ))}
    </div>
  );
}

function Msg({ m }: { m: ChatMsg }) {
  if (m.role === 'user')
    return (
      <div className="msg user">
        <div className="who">나</div>
        <div className="txt">{m.text}</div>
        <CtxChips ids={m.contextIds ?? []} />
      </div>
    );
  if (m.role === 'tool')
    return (
      <div className="msg tool">
        <span className="lbl">도구</span>
        <code>{m.text}</code>
        {m.detail && <div className="det">{m.detail}</div>}
      </div>
    );
  if (m.role === 'system')
    return (
      <div className="msg system">
        <TypeText id={m.id} text={m.text} stream={m.stream} />
      </div>
    );
  return (
    <div className="msg agent">
      {m.text && (
        <div className="txt">
          <TypeText id={m.id} text={m.text} stream={m.stream} />
        </div>
      )}
      {m.choices && <Choices m={m} />}
      {m.plan && <PlanView m={m} />}
      {m.diff && <DiffView m={m} />}
      {m.card && (
        <div className="result">
          <div className="kicker">결과</div>
          <b>{m.card.title}</b>
          <ul>
            {m.card.lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <div className="acts">
            {m.card.actions.map((a) => (
              <button key={a.id} onClick={() => cardAction(a.id)}>
                {a.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Choices({ m }: { m: ChatMsg }) {
  const live = !m.chosen && isPending(m.id);
  const gate = m.choices!.length === 1;
  return (
    <div className={`choices${gate ? ' gate' : ''}`}>
      {m.choices!.map((c) => (
        <button
          key={c.id}
          className={`${m.chosen === c.id ? 'on' : ''}${gate ? ' go' : ''}`}
          disabled={!live}
          onClick={() => answer(m.id, c.id)}
        >
          <span>{c.label}</span>
          {c.hint && <small>{c.hint}</small>}
        </button>
      ))}
    </div>
  );
}

const PSTATE: Record<string, string> = { pending: '승인 대기', approved: '승인됨', rejected: '거절됨', auto: '자동 승인 (범위 내 자율)' };

function PlanView({ m }: { m: ChatMsg }) {
  const p = m.plan!;
  const autonomy = useApp((s) => s.autonomy);
  const idx = useFlowIndex();
  const live = m.planState === 'pending' && isPending(m.id);
  const byPath = useMemo(() => new Map([...idx.nodes.values()].filter((n) => n.codePath).map((n) => [n.codePath!, n.id])), [idx]);
  return (
    <div className={`plan ps-${m.planState}`}>
      <div className="plan-h">
        <span className="kicker">계획</span>
        <b>{p.title}</b>
        <span className={`pstate ${m.planState}`}>{PSTATE[m.planState ?? 'pending']}</span>
      </div>
      <ol className="steps">
        {p.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      {p.files.length > 0 && (
        <>
          <div className="kicker">바뀔 파일 {p.files.length}</div>
          <ul className="pfiles">
            {p.files.map((f) => {
              const nid = byPath.get(f.path);
              return (
                <li key={f.path} className={f.op === '+' ? 'op-add' : f.op === '-' ? 'op-del' : 'op-mod'}>
                  <span className="op">{f.op === '~' ? '수정' : f.op === '+' ? '추가' : '삭제'}</span>
                  {nid ? (
                    <button className="nlink mono" onClick={() => openCode(nid)} title="코드 보기">
                      {f.path.split('/').pop()}
                    </button>
                  ) : (
                    <span className="mono">{f.path.split('/').pop()}</span>
                  )}
                  {f.note && <small>{f.note}</small>}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {p.checks.length > 0 && (
        <>
          <div className="kicker">확인한 것</div>
          <ul className="checks">
            {p.checks.map((c) => (
              <li key={c.text} className={`c-${c.level}`}>
                <span className="ci" aria-hidden>
                  {c.level === 'ok' ? '✓' : c.level === 'warn' ? '!' : 'i'}
                </span>
                {c.text}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="cost">
        입력 약 {fmtTok(p.tokensIn)} · 출력 약 {fmtTok(p.tokensOut)} 토큰 · 예상 <b>{fmtUsd(costOf(p.tokensIn, p.tokensOut))}</b>
        <small> 추정 · Opus 5.5 가격(입력 $4 · 출력 $20 / 100만 토큰)</small>
      </div>
      {p.outOfScope && <p className="note">{p.outOfScope}</p>}
      {live && (
        <div className="plan-acts">
          {autonomy === 'suggest' ? (
            <>
              <p className="hint">'제안' 수준에서는 파일을 바꾸지 않습니다.</p>
              <button onClick={() => useApp.setState({ autonomy: 'approve' })}>승인 후 실행으로 바꾸기</button>
              <button onClick={() => answer(m.id, 'reject')}>계획만 받기</button>
            </>
          ) : (
            <>
              <button className="approve" onClick={() => answer(m.id, 'approve')}>
                {p.approveLabel ?? '승인'}
              </button>
              <button onClick={() => answer(m.id, 'reject')}>거절</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function DiffView({ m }: { m: ChatMsg }) {
  const d = m.diff!;
  const lines = useMemo(() => lineDiff(d.before, d.after), [d.before, d.after]);
  const st = diffStat(lines);
  const live = m.planState === 'pending' && isPending(m.id);
  return (
    <div className={`plan diffcard ps-${m.planState}`}>
      <div className="plan-h">
        <span className="kicker">변경 제안</span>
        <b className="mono">{d.path}</b>
        <span className="stat">
          <span className="add">+{st.add}</span> <span className="del">−{st.del}</span>
        </span>
        <span className={`pstate ${m.planState}`}>{PSTATE[m.planState ?? 'pending']}</span>
      </div>
      <pre className="diff">
        {hunks(lines, 2).map((l, i) => (
          <div key={i} className={l.op === '+' ? 'd-add' : l.op === '-' ? 'd-del' : l.op === '…' ? 'd-skip' : 'd-eq'}>
            <span className="dg">{l.op === '…' ? '⋯' : l.op}</span>
            {l.text || ' '}
          </div>
        ))}
      </pre>
      {live && (
        <div className="plan-acts">
          <button className="approve" onClick={() => answer(m.id, 'approve')}>
            승인
          </button>
          <button onClick={() => answer(m.id, 'reject')}>거절</button>
        </div>
      )}
    </div>
  );
}

// ── 실행 로그 ───────────────────────────────────────────────────
const LOG_GLYPH: Record<LogLine['kind'], string> = { run: '›', ok: '✓', warn: '!', tool: '⋯', info: 'i' };

function Log() {
  const log = useApp((s) => s.log);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [log.length]);
  return (
    <div className="chat logview" ref={ref}>
      {log.length === 0 && <p className="empty">아직 실행한 작업이 없습니다. 에이전트가 도구를 부르거나 파일을 바꾸면 여기에 남습니다.</p>}
      {log.map((l) => (
        <div key={l.id} className={`ll l-${l.kind}`}>
          <span className="lg">{LOG_GLYPH[l.kind]}</span>
          <span>{l.text}</span>
        </div>
      ))}
    </div>
  );
}

// ── 입력 ────────────────────────────────────────────────────────
function Composer() {
  const draft = useApp((s) => s.draft);
  const ctxIds = useApp((s) => s.contextIds);
  const selected = useApp((s) => s.selected);
  const busy = useApp((s) => s.busy);
  const scenario = useApp((s) => s.scenario);
  const project = useApp((s) => s.project);
  const idx = useFlowIndex();
  const ctx = ctxIds ?? selected;
  const tokens = useMemo(() => {
    const real = buildIndex(project);
    const ids = ctx.filter((id) => real.nodes.has(id));
    return ids.length ? buildContextPack(real, ids).tokens : 0;
  }, [ctx, project]);

  const quick =
    scenario?.id === 'A' && scenario.step === 5
      ? ['포인트 환불 구현해줘']
      : scenario?.id === 'B' && scenario.step <= 3
        ? ['부분 취소 지원해줘', '설명해줘']
        : ['설명해줘', '영향 보여줘', '일감으로 나눠줘', '부분 취소 지원해줘'];

  const send = (text = draft) => {
    if (!text.trim() || busy) return;
    instruct(text);
  };
  const removeCtx = (id: string) => useApp.setState({ contextIds: ctx.filter((x) => x !== id) });

  return (
    <div className="composer">
      <div className="ctx">
        <span className="kicker">맥락</span>
        {ctx.length === 0 && <span className="muted">지도에서 노드를 고르세요</span>}
        {ctx.map((id) => (
          <span key={id} className="chip">
            {idx.nodes.get(id)?.label ?? id}
            <button onClick={() => removeCtx(id)} aria-label={`${idx.nodes.get(id)?.label ?? id} 맥락에서 빼기`}>
              ×
            </button>
          </span>
        ))}
        <span className="grow" />
        {ctxIds !== null && (
          <button className="link" onClick={() => useApp.setState({ contextIds: null })} title="맥락을 지도 선택과 다시 맞춘다">
            선택 따라가기
          </button>
        )}
        {tokens > 0 && (
          <button className="link" onClick={() => openPack(ctx)} title="에이전트에게 함께 가는 정보">
            맥락 팩 약 {fmtTok(tokens)} 토큰
          </button>
        )}
      </div>
      <textarea
        id="composer"
        value={draft}
        rows={2}
        placeholder={ctx.length ? `${idx.nodes.get(ctx[0])?.label ?? ''}${ctx.length > 1 ? ` 외 ${ctx.length - 1}개` : ''}에 지시하기… (Enter 보내기 · Shift+Enter 줄바꿈)` : '노드를 고른 뒤 지시하세요 (/ 키로 바로 입력)'}
        onChange={(e) => useApp.setState({ draft: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
          if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur();
        }}
      />
      <div className="comp-acts">
        <div className="quick">
          {quick.map((q) => (
            <button key={q} onClick={() => send(q)} disabled={busy}>
              {q}
            </button>
          ))}
        </div>
        {busy ? (
          <button onClick={stopAgent}>중지</button>
        ) : (
          <button className="send" disabled={!draft.trim()} onClick={() => send()}>
            보내기
          </button>
        )}
      </div>
    </div>
  );
}

