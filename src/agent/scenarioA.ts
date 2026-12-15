// 시나리오 A(기획서 9.1 새 기능 개발): "주문 취소 시 포인트 환불"을 처음부터 만든다.
// 포인트 환불 이전 상태로 되감은 뒤, 자료 → 위키 → 설계 초안 → 결정 → 일감 → 지시 → 승인 → 기록 순서로 진행한다.
import { buildContextPack, estimateTokens } from '../atlas/contextPack';
import { withMeta } from '../atlas/frontmatter';
import { parseAtlas, stripMarkers } from '../atlas/format';
import { rewind, type RewindBundle } from '../atlas/rewind';
import { sampleAtlasFiles, sampleCode } from '../atlas/sample';
import type { CanvasNode } from '../atlas/types';
import { nav } from '../canvas/nav';
import { emit } from '../lib/bus';
import {
  addCanvas,
  appendLog,
  getIndex,
  loadProject,
  openDoc,
  pushMsg,
  replaceCanvasNode,
  select,
  setLens,
  setMarks,
  updateProject,
  upsertDoc,
  useApp,
  type Mark,
} from '../state/store';
import { play, stopAgent, type Beat } from './engine';

export const FEAT_A = 'feat-point-refund';

export const A_STEPS = [
  { title: '자료 모으기', guide: "기획 문서·회의록·슬랙 스레드 파일을 '주문 취소' 컴포넌트 위에 끌어다 놓으세요. 파일이 없으면 아래 버튼으로 예제 자료를 붙입니다.", auto: '예제 자료 3개 붙이기' },
  { title: '위키 정리', guide: '에이전트가 자료를 읽고 "주문 취소" 위키에 넣을 내용을 제안했습니다. 바뀌는 줄을 보고 승인하세요.', auto: '위키 변경 승인' },
  { title: '설계 초안', guide: '포인트를 어떻게 돌려줄지 고르면 에이전트가 지도 위에 설계 초안(점선)을 그립니다. 확인 후 확정하세요.', auto: '이벤트 방식으로 진행' },
  { title: '결정 기록', guide: '고른 방식과 이유가 결정 기록(ADR-0007) 초안이 되었습니다. 오른쪽 "결정" 탭에서 확인하고 확정하세요.', auto: '결정 확정' },
  { title: '일감 나누기', guide: '설계를 일감 4개로 나눕니다. 추가하면 일감 렌즈가 켜집니다.', auto: '일감 추가' },
  { title: '구현 지시', guide: "'포인트 환불' 컴포넌트를 선택하고 아래 입력창에 '포인트 환불 구현해줘'라고 지시하세요.", auto: '지시 보내기' },
  { title: '변경 승인', guide: '맥락 팩·계획·바뀔 파일을 확인하고 승인하세요.', auto: '승인' },
  { title: '기록·연결', guide: '코드가 지도에 연결되고 작업 기록이 남았습니다. OrderService의 맥락 팩을 열어 방금 기록이 들어갔는지 확인하세요.', auto: '맥락 팩 열기' },
] as const;

let bundle: RewindBundle | null = null;

function setStep(step: number) {
  const sc = useApp.getState().scenario;
  if (sc?.id === 'A') useApp.setState({ scenario: { ...sc, step, done: step >= A_STEPS.length } });
  emit('scenario-step', { id: 'A', step });
}
const stepNow = () => (useApp.getState().scenario?.id === 'A' ? useApp.getState().scenario!.step : -1);

export function startScenarioA() {
  stopAgent();
  const r = rewind(parseAtlas(sampleAtlasFiles()), sampleCode(), FEAT_A);
  bundle = r.bundle;
  loadProject(r.project, r.code, 'scenarioA', '시나리오 A: 포인트 환불 이전');
  useApp.setState({ scenario: { id: 'A', step: 0 }, messages: [], log: [], contextIds: null });
  window.setTimeout(async () => {
    await nav.zoomTo('cmp-order-cancel', { smooth: true });
    select(['cmp-order-cancel'], { tab: 'sources' });
  }, 350);
  pushMsg({
    role: 'system',
    text: '시나리오 A를 시작합니다. 지금 지도는 "포인트 환불" 기능이 생기기 전 상태입니다. 주문을 취소해도 쓴 포인트가 돌아오지 않아 CS가 쌓이고 있어요.',
  });
}

/** 단계 0: 예제 자료 붙이기 (파일을 직접 끌어다 놓아도 이 함수가 이어서 불린다) */
export function attachSampleSources() {
  if (!bundle || stepNow() !== 0) return;
  const srcs = Object.values(bundle.docs).filter((d) => d.path.startsWith('sources/'));
  for (const d of srcs) upsertDoc(d);
  appendLog('자료 · 기획 문서·회의록·슬랙 스레드를 주문 취소에 첨부');
  select(['cmp-order-cancel'], { tab: 'sources' });
  setStep(1);
  play(step1(srcs.map((d) => String(d.meta.id))));
}

function step1(ids: string[]): Beat[] {
  const idx = getIndex();
  const before = useApp.getState().project.docs['wiki/order-cancel.md'];
  const after = bundle?.docOriginals['wiki/order-cancel.md'];
  const beats: Beat[] = ids.map((id) => {
    const s = idx.sources.find((x) => x.id === id);
    return { t: 'tool', name: 'summarize_source', args: id, result: s ? `${s.title} — 요약 저장` : '요약 저장' };
  });
  beats.push({
    t: 'msg',
    text:
      '자료 3개를 읽고 요약을 sources/에 저장했어요.\n' +
      '· 기획(SRC-02): 취소하면 쓴 포인트를 즉시 돌려준다. 누락 CS가 월 300건 이상\n' +
      '· 회의(SRC-03): 동기 호출·이벤트·배치를 비교, 포인트팀은 이벤트 방식 선호\n' +
      '· 슬랙(SRC-04): 같은 이벤트가 두 번 오면 이중 지급 위험 → eventId로 막자',
  });
  if (before && after) {
    beats.push({
      t: 'diff',
      text: '"주문 취소" 위키에 포인트 환불 내용을 넣을게요. 바뀌는 줄을 확인해 주세요.',
      path: 'wiki/order-cancel.md',
      before: stripMarkers(before.body),
      after: stripMarkers(after.body),
      then: (ok) => [
        {
          t: 'do',
          run: () => {
            if (ok) upsertDoc(after);
            select(['cmp-order-cancel'], { tab: 'wiki' });
            setStep(2);
          },
        },
        { t: 'msg', text: ok ? '위키를 고쳤어요. 이제 설계를 정할 차례입니다.' : '위키는 그대로 두었어요. 설계로 넘어갈게요.' },
        ...step2(),
      ],
    });
  }
  return beats;
}

function designNode(n: CanvasNode): CanvasNode {
  if (n.type !== 'file') return n;
  const { file: _file, ...rest } = n;
  void _file;
  return { ...rest, type: 'text', text: `**${n.atlas?.label ?? n.id}**`, atlas: { ...n.atlas, code_status: 'design' } };
}

function step2(): Beat[] {
  return [
    {
      t: 'choice',
      text: '포인트를 어떻게 돌려줄까요? 회의록(SRC-03)에서 비교한 세 가지입니다.',
      options: [
        { id: 'event', label: '주문 취소 이벤트를 포인트 서비스가 구독 (회의 결론)', hint: '의존이 한 방향, 실패해도 재처리 가능' },
        { id: 'sync', label: '주문 서비스가 포인트 서비스를 직접 호출', hint: '단순하지만 주문 → 포인트 의존이 생김' },
        { id: 'batch', label: '정산 배치에서 하루 한 번 환불', hint: '고객이 하루를 기다려야 함' },
      ],
      then: (id) => [
        ...(id === 'event'
          ? []
          : ([
              {
                t: 'msg',
                text:
                  id === 'sync'
                    ? '직접 호출이면 포인트 장애가 주문 취소를 막고, 주문 → 포인트 의존이 생겨요. 회의에서 이벤트 방식으로 합의했으니(SRC-03) 이번 초안은 이벤트 방식으로 그릴게요.'
                    : '배치는 고객이 하루를 기다려야 해서 기획(SRC-02)의 "즉시 환불"과 맞지 않아요. 이번 초안은 회의 결론인 이벤트 방식으로 그릴게요.',
              },
            ] as Beat[])),
        {
          t: 'do',
          run: async () => {
            if (!bundle) return;
            const nodes = bundle.nodes.map(designNode);
            const members: Record<string, string[]> = {};
            for (const [id, orig] of Object.entries(bundle.nodeOriginals)) {
              members[id] = (orig.atlas?.members ?? [])
                .filter((m) => typeof m !== 'string' && m.introduced_by === FEAT_A)
                .map((m) => (typeof m === 'string' ? m : m.sig));
            }
            useApp.setState({ ghosts: { nodes, edges: bundle.edges, members } });
            const marks: Record<string, Mark> = {};
            for (const id of Object.keys(members)) marks[id] = 'modified';
            setMarks(marks, {});
            await nav.zoomTo('sys', { smooth: true });
          },
        },
        {
          t: 'msg',
          text: '설계 초안을 점선으로 그렸어요. 서비스 수준에서 주문 → 포인트로 가는 이벤트 선(order.canceled)이 새로 생깁니다.',
        },
        { t: 'wait', ms: 900 },
        { t: 'do', run: () => void nav.zoomTo('svc-point', { smooth: true }) },
        {
          t: 'gate',
          text:
            '포인트 서비스 안에 "포인트 환불" 컴포넌트(PointRefundHandler, PointRefundService)를, 주문 쪽에는 OrderCanceledEvent와 발행 메서드를 추가했어요. 이대로 확정할까요?',
          label: '설계 초안 확정',
          then: () => [
            {
              t: 'do',
              run: () => {
                if (!bundle) return;
                addCanvas(bundle.nodes.map(designNode), bundle.edges);
                for (const [id, orig] of Object.entries(bundle.nodeOriginals)) replaceCanvasNode(id, (n) => ({ ...n, atlas: { ...n.atlas, members: orig.atlas?.members } }));
                for (const d of Object.values(bundle.docs)) if (d.path.startsWith('wiki/') || d.path.startsWith('features/')) upsertDoc(d);
                useApp.setState({ ghosts: { nodes: [], edges: [], members: {} } });
                setMarks({}, {});
                appendLog('설계 · 포인트 환불 컴포넌트와 order.canceled 이벤트 추가');
                const adr = Object.values(bundle.docs).find((d) => d.path.startsWith('decisions/'));
                if (adr) upsertDoc(withMeta(adr, { status: 'proposed' }));
                setStep(3);
                openDoc({ kind: 'decision', id: 'ADR-0007' }, 'cmp-point-refund');
              },
            },
            ...step3(),
          ],
        },
      ],
    },
  ];
}

function step3(): Beat[] {
  return [
    { t: 'tool', name: 'record_decision', args: 'ADR-0007 (초안)', result: 'decisions/0007-refund-by-event.md · 상태 proposed' },
    {
      t: 'gate',
      text:
        '결정 기록 초안을 만들었어요 (오른쪽 "결정" 탭).\n' +
        '· 결정: 포인트 환불은 주문 취소 이벤트로 처리한다\n' +
        '· 가드레일 1: 주문 모듈은 포인트 모듈을 직접 참조하지 않는다\n' +
        '· 가드레일 2: 이벤트 처리기는 eventId 기준으로 멱등해야 한다\n' +
        '가드레일은 이후 이 영역에서 일하는 에이전트의 맥락 팩에 항상 들어갑니다.',
      label: '결정 확정',
      then: () => [
        {
          t: 'do',
          run: () => {
            const adr = bundle && Object.values(bundle.docs).find((d) => d.path.startsWith('decisions/'));
            if (adr) upsertDoc(adr);
            appendLog('결정 · ADR-0007 포인트 환불은 주문 취소 이벤트로 처리');
            setStep(4);
          },
        },
        ...step4(),
      ],
    },
  ];
}

function step4(): Beat[] {
  const tasks = bundle ? Object.values(bundle.docs).filter((d) => d.path.startsWith('tasks/')) : [];
  return [
    {
      t: 'gate',
      text: '설계를 일감으로 나눴어요.\n' + tasks.map((t) => `· ${t.meta.id} ${t.meta.title}`).join('\n'),
      label: `일감 ${tasks.length}개 추가`,
      then: () => [
        {
          t: 'do',
          run: () => {
            for (const t of tasks) upsertDoc(withMeta(t, { status: 'todo' }));
            appendLog(`일감 · 포인트 환불 일감 ${tasks.length}개 추가`);
            setLens('task');
            setStep(5);
            select(['cmp-point-refund'], { tab: 'tasks' });
          },
        },
        { t: 'msg', text: "일감 렌즈를 켰어요(회색 = 할 일). 이제 '포인트 환불' 컴포넌트를 선택하고 구현을 지시해 보세요." },
      ],
    },
  ];
}

/** 단계 5: 구현 지시 (입력창에서 라우터가 부른다) */
export function scenarioAImplement(contextIds: string[]): Beat[] {
  if (!bundle) return [];
  const idx = getIndex();
  const ctx = contextIds.length ? contextIds : ['cmp-point-refund'];
  const pack = buildContextPack(idx, ctx);
  const session = Object.values(bundle.docs).find((d) => d.path.startsWith('sessions/'));
  const files = (session?.meta.files as string[] | undefined) ?? [];
  const tokensIn = pack.tokens + 9000;
  const tokensOut = 9100;
  const cost = (tokensIn * 4 + tokensOut * 20) / 1e6;
  return [
    { t: 'do', run: () => setStep(6) },
    {
      t: 'tool',
      name: 'get_node_context',
      args: ctx.join(', '),
      result: `맥락 팩 약 ${pack.tokens.toLocaleString()} 토큰 · 결정 ${pack.counts.decisions} · 가드레일 ${pack.counts.guardrails} · 일감 ${pack.counts.tasks}`,
    },
    { t: 'tool', name: 'list_tasks', args: 'feature=feat-point-refund', result: 'T-101 · T-102 · T-103 · T-104 (모두 할 일)' },
    {
      t: 'plan',
      text: `맥락 팩에 ADR-0007과 가드레일 2개가 들어 있어요. 아래처럼 구현할게요. 예상 비용 약 $${cost.toFixed(2)} (추정).`,
      plan: {
        title: '포인트 환불 구현',
        steps: [
          'OrderCanceledEvent 정의, OrderEventPublisher.publish() 추가 (T-101)',
          'OrderService.cancelOrder() 끝에서 이벤트 발행',
          'PointRefundHandler(구독) + PointRefundService(잔액 복원) (T-102)',
          'eventId 기준 중복 처리 방지 (T-103)',
          '단위·통합 테스트 (T-104 일부)',
        ],
        files: files.map((f) => ({ path: f, op: f.includes('OrderService') || f.includes('OrderEventPublisher') ? '~' : '+' })),
        checks: [
          { level: 'ok', text: '가드레일: 주문 모듈은 포인트 모듈을 직접 참조하지 않는다 — 이벤트 발행만 함' },
          { level: 'ok', text: '가드레일: 이벤트 처리기는 eventId 기준으로 멱등 — processed_event 테이블' },
          { level: 'info', text: 'ADR-0005(결제 환불 동기)는 그대로 — 포인트 환불 실패가 취소를 되돌리지 않음' },
        ],
        tokensIn,
        tokensOut,
        outOfScope: '포인트 서비스와 주문 서비스 두 곳을 바꿉니다.',
        approveLabel: '승인하고 실행',
      },
      scopeOk: false,
      onApprove: () => executeA(),
    },
  ];
}

function executeA(): Beat[] {
  const b = bundle;
  if (!b) return [];
  const short = (p: string) => p.split('/').pop();
  return [
    ...Object.keys(b.code).map((p): Beat => ({ t: 'log', kind: 'run', text: `${short(p)} 생성` })),
    ...Object.keys(b.codeOriginals).map((p): Beat => ({ t: 'log', kind: 'run', text: `${short(p)} 수정` })),
    { t: 'log', kind: 'run', text: './gradlew :order-service:test :point-service:test' },
    { t: 'wait', ms: 800 },
    { t: 'log', kind: 'ok', text: 'order-service 37개 · point-service 14개 통과' },
    { t: 'tool', name: 'link_code', args: 'PointRefundHandler, PointRefundService, OrderCanceledEvent', result: '코드 3개 연결' },
    { t: 'tool', name: 'update_task', args: 'T-101·T-102·T-103 → done, T-104 → doing', result: '반영' },
    {
      t: 'do',
      run: () => {
        useApp.setState((s) => ({ code: { ...s.code, ...b.code, ...b.codeOriginals } }));
        updateProject((p) => {
          const orig = new Map(b.nodes.map((n) => [n.id, n]));
          return { ...p, canvas: { ...p.canvas, nodes: p.canvas.nodes.map((n) => orig.get(n.id) ?? n) } };
        });
        for (const d of Object.values(b.docs)) if (d.path.startsWith('tasks/') || d.path.startsWith('sessions/')) upsertDoc(d);
        appendLog('AI 세션 · 포인트 환불 구현 (S-2026-10-16-point-refund)');
        const marks: Record<string, Mark> = {};
        for (const n of b.nodes) marks[n.id] = 'changed';
        for (const id of Object.keys(b.nodeOriginals)) marks[id] = 'changed';
        setMarks(marks, {});
        setLens('none');
        setStep(7);
      },
    },
    { t: 'do', run: () => void nav.zoomTo('cmp-point-refund', { smooth: true }) },
    {
      t: 'msg',
      text: '구현했어요. 점선이던 클래스가 코드와 연결되어 실선이 됐고, 일감 상태와 작업 기록(sessions/)이 갱신됐습니다. 다음에 누가 OrderService에서 일하든, 맥락 팩에 이번 결정과 기록이 함께 들어갑니다.',
    },
    {
      t: 'card',
      card: {
        title: '시나리오 A — 포인트 환불 완료',
        lines: ['코드 5개 · 테스트 51개 통과 (대본)', '.atlas 변경: 캔버스, 위키 2, 결정 1, 일감 4, 자료 3, 기능 1, 작업 기록 1, log.md'],
        actions: [
          { id: 'open-pack-orderservice', label: 'OrderService 맥락 팩 보기' },
          { id: 'open-session-a', label: 'AI 기록 열기' },
          { id: 'open-files', label: '바뀐 .atlas 파일 보기' },
          { id: 'start-b', label: '이어서 시나리오 B 하기' },
        ],
      },
    },
  ];
}

export function finishScenarioA() {
  if (stepNow() === 7) setStep(8);
}

export function scenarioAState() {
  return { step: stepNow(), hasBundle: !!bundle };
}

export function sendAImplementation() {
  void import('./actions').then(({ instruct }) => {
    select(['cmp-point-refund']);
    instruct('포인트 환불 구현해줘', ['cmp-point-refund']);
  });
}

export function estimateA(text: string) {
  return estimateTokens(text);
}
