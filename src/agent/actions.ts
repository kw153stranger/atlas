// 지시 라우터와 일반 동작(설명·영향 보기·일감 나누기·대본 없는 요청·파일 첨부).
import { buildContextPack, impactOf } from '../atlas/contextPack';
import { parseMd } from '../atlas/frontmatter';
import { decisionsFor, nodePath, tasksFor } from '../atlas/format';
import { EDGE_KIND_NAMES, KIND_NAMES } from '../atlas/types';
import { nav } from '../canvas/nav';
import { emit } from '../lib/bus';
import {
  appendLog,
  clearMarks,
  getIndex,
  openDoc,
  pushMsg,
  select,
  today,
  toast,
  upsertDoc,
  useApp,
} from '../state/store';
import { answer, play, type Beat } from './engine';
import { A_STEPS, attachSampleSources, finishScenarioA, scenarioAImplement, scenarioAState, sendAImplementation, startScenarioA } from './scenarioA';
import { openBCode, openBSession, scenarioB } from './scenarioB';

export function contextOf(): string[] {
  const s = useApp.getState();
  return s.contextIds ?? s.selected;
}

/** 입력창·메뉴에서 들어온 지시를 대본으로 보낸다 */
export function instruct(text: string, ctxIds?: string[]) {
  const t = text.trim();
  if (!t) return;
  const ctx = ctxIds ?? contextOf();
  pushMsg({ role: 'user', text: t, contextIds: ctx });
  useApp.setState({ draft: '' });
  emit('instruct', { text: t, ctx });
  const a = scenarioAState();
  if (useApp.getState().scenario?.id === 'A' && a.step === 5) {
    play(scenarioAImplement(ctx));
    return;
  }
  if (/부분\s*취소|partial/i.test(t)) {
    emit('instruct-b', { ctx });
    play(scenarioB(ctx, t));
    return;
  }
  if (ctx.length === 0) {
    play([{ t: 'msg', text: '지도에서 노드를 하나 이상 선택하면 그 노드의 맥락 팩과 함께 지시가 전달됩니다. 먼저 노드를 골라 주세요.' }]);
    return;
  }
  if (/설명|뭐야|무엇|알려|어떻게 동작|explain/i.test(t)) return play(explainBeats(ctx));
  if (/영향|impact/i.test(t)) return play(impactBeats(ctx[0]));
  if (/일감|나눠|쪼개|task/i.test(t)) return play(splitBeats(ctx[0]));
  play(genericBeats(ctx, t));
}

// ── 설명 ────────────────────────────────────────────────────────
function explainBeats(ctx: string[]): Beat[] {
  const idx = getIndex();
  const id = ctx[0];
  const n = idx.nodes.get(id);
  if (!n) return [];
  const ins = idx.edges.filter((e) => e.to === id).map((e) => `${idx.nodes.get(e.from)?.label}(${EDGE_KIND_NAMES[e.kind]})`);
  const outs = idx.edges.filter((e) => e.from === id).map((e) => `${idx.nodes.get(e.to)?.label}(${EDGE_KIND_NAMES[e.kind]}${e.label ? `: ${e.label}` : ''})`);
  const kids = (idx.children.get(id) ?? []).map((k) => idx.nodes.get(k)?.label);
  const dec = decisionsFor(idx, id);
  const tasks = tasksFor(idx, id, { withAncestors: true }).filter((t) => t.status !== 'done');
  const lines = [
    `${n.label}은(는) ${nodePath(idx, id)}에 있는 ${KIND_NAMES[n.kind]}입니다. ${n.summary}`.trim(),
    n.members.length ? `멤버: ${n.members.map((m) => m.sig).join(', ')}` : '',
    kids.length ? `안쪽: ${kids.join(', ')}` : '',
    ins.length ? `들어오는 연결: ${ins.join(', ')}` : '',
    outs.length ? `나가는 연결: ${outs.join(', ')}` : '',
    dec.length ? `관련 결정: ${dec.map((d) => `${d.id} ${d.title}`).join(' / ')}` : '',
    tasks.length ? `열린 일감: ${tasks.map((t) => `${t.id} ${t.title}`).join(' / ')}` : '',
    n.drift ? `주의 — 설계와 코드가 다릅니다: ${n.drift}` : '',
  ].filter(Boolean);
  return [
    { t: 'tool', name: 'get_node_context', args: id, result: '맥락 팩 생성' },
    { t: 'msg', text: lines.join('\n') },
    { t: 'msg', role: 'system', text: '대본 모드: 위 설명은 지도 데이터(.atlas)로 만든 것입니다. 실제 제품에서는 에이전트가 코드를 읽고 설명합니다.' },
  ];
}

// ── 영향 보기 ───────────────────────────────────────────────────
export function showImpact(id: string) {
  const idx = getIndex();
  const r = impactOf(idx, id);
  useApp.setState({ impact: { nodeId: id, ids: r.direct }, lens: 'none' });
  emit('impact', { id });
  return r;
}

function impactBeats(id: string): Beat[] {
  const idx = getIndex();
  const r = impactOf(idx, id);
  const names = r.direct.map((d) => idx.nodes.get(d)?.label).filter(Boolean);
  return [
    { t: 'do', run: () => void showImpact(id) },
    {
      t: 'msg',
      text: `${idx.nodes.get(id)?.label}과 직접 연결된 노드 ${names.length}개를 강조했어요: ${names.join(', ') || '없음'}. 지우려면 Esc 또는 "렌즈 끄기".`,
    },
  ];
}

// ── 일감 나누기 ─────────────────────────────────────────────────
function splitBeats(id: string): Beat[] {
  const idx = getIndex();
  const n = idx.nodes.get(id);
  if (!n) return [];
  const base = Math.max(200, ...idx.tasks.map((t) => Number(t.id.replace(/\D/g, '')) || 0)) + 1;
  const titles = [`${n.label} 설계 검토`, `${n.label} 구현`, `${n.label} 테스트 보강`];
  return [
    {
      t: 'gate',
      text: `대본 모드의 일반 분할입니다. ${n.label}을(를) 일감 3개로 나눌게요.\n` + titles.map((x, i) => `· T-${base + i} ${x}`).join('\n'),
      label: '일감 3개 추가',
      then: () => [
        {
          t: 'do',
          run: () => {
            titles.forEach((title, i) => {
              const tid = `T-${base + i}`;
              upsertDoc(parseMd(`tasks/${tid}.md`, `---\nid: ${tid}\ntitle: ${title}\nstatus: todo\nnode: ${id}\ncreated: ${today()}\n---\n에이전트가 나눈 일감 (대본)\n`));
            });
            appendLog(`일감 · ${n.label}에 일감 3개 추가`);
            select([id], { tab: 'tasks' });
          },
        },
        { t: 'msg', text: '일감을 .atlas/tasks/에 추가했어요. 오른쪽 "일감" 탭에서 상태를 바꿀 수 있습니다.' },
      ],
    },
  ];
}

// ── 대본 없는 요청 ──────────────────────────────────────────────
function genericBeats(ctx: string[], text: string): Beat[] {
  const idx = getIndex();
  const pack = buildContextPack(idx, ctx);
  const label = ctx.map((c) => idx.nodes.get(c)?.label ?? c).join(', ');
  const id = `S-${today()}-${Date.now().toString(36)}`;
  return [
    {
      t: 'tool',
      name: 'get_node_context',
      args: ctx.join(', '),
      result: `맥락 팩 약 ${pack.tokens.toLocaleString()} 토큰 · 연결 ${pack.counts.links} · 결정 ${pack.counts.decisions} · 일감 ${pack.counts.tasks} · 코드 ${pack.counts.files}`,
    },
    {
      t: 'msg',
      text:
        '이 요청에는 준비된 대본이 없어요. 실제 제품에서는 에이전트가 아래 맥락 팩을 받아 계획을 세웁니다. 대신 맥락 팩에서 뽑은 확인 항목으로 일반 계획을 보여 드릴게요.' +
        (pack.guardrails.length ? `\n지켜야 할 가드레일: ${pack.guardrails.map((g) => g.text).join(' / ')}` : ''),
    },
    {
      t: 'plan',
      text: `"${text}" — ${label}`,
      plan: {
        title: text,
        steps: [
          `관련 코드 읽기${pack.files.length ? ` (${pack.files.map((f) => f.split('/').pop()).join(', ')})` : ''}`,
          `연결된 노드 ${pack.counts.links}곳의 인터페이스 확인`,
          '변경안 작성과 테스트',
          '결정·일감·작업 기록 갱신',
        ],
        files: pack.files.map((f) => ({ path: f, op: '~' as const, note: '대본 모드: 실제로 바꾸지 않음' })),
        checks: [
          ...pack.guardrails.map((g) => ({ level: 'ok' as const, text: `가드레일: ${g.text} (${g.decision})` })),
          ...pack.tasks.slice(0, 3).map((t) => ({ level: 'info' as const, text: `열린 일감: ${t.id} ${t.title}` })),
        ],
        tokensIn: pack.tokens + 3000,
        tokensOut: 2500,
        approveLabel: '승인 (기록만 남김)',
      },
      scopeOk: true,
      onApprove: () => [
        { t: 'log', kind: 'run', text: '대본 모드: 코드는 바꾸지 않고 작업 기록만 남깁니다' },
        { t: 'wait', ms: 500 },
        {
          t: 'do',
          run: () => {
            upsertDoc(
              parseMd(
                `sessions/${id}.md`,
                `---\nid: ${id}\ntitle: ${text.slice(0, 40)}\ndate: ${today()}\nagent: Claude Code (ACP)\nnodes: [${ctx.join(', ')}]\nautonomy: ${useApp.getState().autonomy}\ntokens_in: ${pack.tokens + 3000}\ntokens_out: 2500\nresult: 대본 모드 — 코드 변경 없음\n---\n## 요청\n\n${text}\n\n## 결과\n\n- 대본이 없는 요청이라 계획만 기록했습니다.\n`,
              ),
            );
            appendLog(`AI 세션 · ${text.slice(0, 30)} (${id})`);
          },
        },
        { t: 'log', kind: 'ok', text: `작업 기록 저장: sessions/${id}.md` },
        { t: 'msg', text: '작업 기록을 남겼어요. 오른쪽 "AI 기록" 탭에서 볼 수 있습니다.' },
        { t: 'do', run: () => emit('agent-approved', { scenario: 'generic' }) },
      ],
    },
  ];
}

// ── 파일 첨부(드롭) ─────────────────────────────────────────────
export async function attachFiles(nodeId: string, files: File[]) {
  const idx = getIndex();
  const n = idx.nodes.get(nodeId);
  if (!n) return;
  select([nodeId], { tab: 'sources' });
  let seq = Math.max(5, ...idx.sources.map((s) => Number(s.id.replace(/\D/g, '')) || 0));
  for (const f of files.slice(0, 5)) {
    seq++;
    const id = `SRC-${String(seq).padStart(2, '0')}`;
    let excerpt = '';
    if (f.size < 400_000 && (/^text\//.test(f.type) || /\.(md|txt|json|csv|java|kt|ts|py|yml|yaml)$/i.test(f.name))) {
      try {
        excerpt = (await f.text()).split('\n').filter((l) => l.trim()).slice(0, 4).join(' / ').slice(0, 240);
      } catch {
        excerpt = '';
      }
    }
    const summary = excerpt
      ? `- (대본 모드) 첫 줄 발췌: ${excerpt}`
      : `- (대본 모드) ${f.type || '알 수 없는 형식'} 파일이라 내용을 읽지 않았습니다. 실제 제품에서는 AI가 요약합니다.`;
    upsertDoc(
      parseMd(
        `sources/${id}-${f.name.replace(/[^\w.-]+/g, '_').slice(0, 40)}.md`,
        `---\nid: ${id}\ntitle: ${JSON.stringify(f.name)}\nkind: file\nlocation: ${JSON.stringify(`끌어다 놓은 파일 (${Math.ceil(f.size / 1024)}KB)`)}\nnodes: [${nodeId}]\nadded: ${today()}\n---\n${summary}\n`,
      ),
    );
    pushMsg({ role: 'tool', text: `summarize_source(${id})`, detail: `${f.name} → ${n.label}에 첨부` });
  }
  appendLog(`자료 · ${n.label}에 파일 ${Math.min(files.length, 5)}개 첨부`);
  toast(`${n.label}에 자료 ${Math.min(files.length, 5)}개를 붙였습니다`);
  emit('sources-attached', { nodeId });
  if (useApp.getState().scenario?.id === 'A' && scenarioAState().step === 0) {
    pushMsg({ role: 'system', text: '예제 흐름을 위해 준비된 자료 3개도 함께 붙입니다.' });
    attachSampleSources();
  }
}

// ── 결과 카드·안내 카드 버튼 ────────────────────────────────────
export function cardAction(action: string) {
  switch (action) {
    case 'open-session-b':
      openBSession();
      break;
    case 'open-code-b':
      openBCode();
      break;
    case 'open-files':
      useApp.setState({ overlay: 'files' });
      break;
    case 'clear-marks':
      clearMarks();
      break;
    case 'open-pack-orderservice':
      select(['cls-OrderService']);
      useApp.setState({ overlay: 'pack', contextIds: ['cls-OrderService'] });
      void nav.zoomTo('cmp-order-cancel');
      finishScenarioA();
      break;
    case 'open-session-a':
      openDoc({ kind: 'session', id: 'S-2026-10-16-point-refund' }, 'cmp-point-refund');
      finishScenarioA();
      break;
    case 'start-b':
      useApp.setState({ scenario: { id: 'B', step: 0 } });
      void nav.home();
      break;
  }
}

/** 지금 기다리는 질문(선택지·계획·diff)에 첫 번째 답으로 대답한다 (자동 진행 버튼) */
export function autoAnswer(prefer?: string): boolean {
  const msgs = useApp.getState().messages;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.choices && !m.chosen) {
      answer(m.id, prefer && m.choices.some((c) => c.id === prefer) ? prefer : m.choices[0].id);
      return true;
    }
    if ((m.plan || m.diff) && m.planState === 'pending') {
      answer(m.id, 'approve');
      return true;
    }
  }
  return false;
}

export function scenarioAuto() {
  const sc = useApp.getState().scenario;
  if (!sc) return;
  if (sc.id === 'A') {
    if (sc.step === 0) attachSampleSources();
    else if (sc.step === 5) sendAImplementation();
    else if (sc.step === 7) cardAction('open-pack-orderservice');
    else if (!autoAnswer(sc.step === 2 ? 'event' : undefined)) toast('에이전트가 답을 준비하는 중입니다');
  }
}

export { A_STEPS, startScenarioA };
