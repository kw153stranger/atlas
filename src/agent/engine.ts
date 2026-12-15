// 대본 엔진: 미리 쓴 에이전트 응답(비트)을 순서대로 재생한다. 실제 AI는 부르지 않는다.
// 선택지와 계획 승인 지점에서 멈추고, 사용자가 고르면 이어서 재생한다.
import { patchMsg, pushLog, pushMsg, useApp, type Choice, type PlanCard, type ResultCard } from '../state/store';
import { emit } from '../lib/bus';

export type Beat =
  | { t: 'msg'; text: string; role?: 'agent' | 'system'; detail?: string }
  | { t: 'tool'; name: string; args: string; result?: string }
  | { t: 'log'; text: string; kind?: 'run' | 'ok' | 'warn' | 'tool' | 'info' }
  | { t: 'wait'; ms: number }
  | { t: 'do'; run: () => void | Promise<void> }
  | { t: 'choice'; text: string; options: Choice[]; then: (id: string) => Beat[] }
  | { t: 'plan'; text: string; plan: PlanCard; onApprove: () => Beat[]; onReject?: () => Beat[]; scopeOk?: boolean }
  | { t: 'diff'; text: string; path: string; before: string; after: string; then: (ok: boolean) => Beat[] }
  | { t: 'card'; card: ResultCard }
  | { t: 'gate'; text: string; label: string; then: () => Beat[] };

type Pending = { msgId: number; resolve: (value: string) => void };
let queue: Beat[] = [];
let running = false;
let generation = 0;
const pendings = new Map<number, Pending>();

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms * useApp.getState().speed));

export function stopAgent() {
  generation++;
  queue = [];
  pendings.clear();
  running = false;
  useApp.setState({ busy: false });
}

export function play(beats: Beat[]) {
  queue.push(...beats);
  if (!running) void loop(generation);
}

function waitFor(msgId: number): Promise<string> {
  return new Promise((resolve) => pendings.set(msgId, { msgId, resolve }));
}

/** 선택지 버튼·승인 버튼이 부른다 */
export function answer(msgId: number, value: string) {
  const p = pendings.get(msgId);
  if (!p) return;
  pendings.delete(msgId);
  p.resolve(value);
}

async function loop(gen: number) {
  running = true;
  useApp.setState({ busy: true });
  while (queue.length && gen === generation) {
    const b = queue.shift()!;
    switch (b.t) {
      case 'msg': {
        pushMsg({ role: b.role ?? 'agent', text: b.text, detail: b.detail, stream: true });
        await sleep(Math.min(1400, 240 + b.text.length * 9));
        break;
      }
      case 'tool': {
        pushMsg({ role: 'tool', text: `${b.name}(${b.args})`, detail: b.result });
        pushLog('tool', `${b.name}(${b.args})${b.result ? ` → ${b.result}` : ''}`);
        await sleep(520);
        break;
      }
      case 'log': {
        pushLog(b.kind ?? 'run', b.text);
        await sleep(b.kind === 'ok' ? 260 : 420);
        break;
      }
      case 'wait':
        await sleep(b.ms);
        break;
      case 'do':
        await b.run();
        break;
      case 'choice': {
        const id = pushMsg({ role: 'agent', text: b.text, choices: b.options, stream: true });
        useApp.setState({ busy: false });
        const chosen = await waitFor(id);
        if (gen !== generation) return;
        useApp.setState({ busy: true });
        patchMsg(id, { chosen });
        emit('agent-choice', { choice: chosen });
        queue.unshift(...b.then(chosen));
        break;
      }
      case 'plan': {
        const autonomy = useApp.getState().autonomy;
        const id = pushMsg({ role: 'agent', text: b.text, plan: b.plan, planState: 'pending', stream: true });
        if (autonomy === 'auto' && b.scopeOk) {
          await sleep(700);
          patchMsg(id, { planState: 'auto' });
          pushLog('info', '범위 내 자율: 맥락 범위 안의 변경이라 자동 승인했습니다');
          queue.unshift(...b.onApprove());
          break;
        }
        useApp.setState({ busy: false });
        const v = await waitFor(id);
        if (gen !== generation) return;
        useApp.setState({ busy: true });
        patchMsg(id, { planState: v === 'approve' ? 'approved' : 'rejected' });
        emit(v === 'approve' ? 'plan-approved' : 'plan-rejected', {});
        queue.unshift(...(v === 'approve' ? b.onApprove() : (b.onReject?.() ?? [{ t: 'msg', text: '알겠습니다. 계획을 접었어요. 바꾸고 싶은 점을 알려 주세요.' }])));
        break;
      }
      case 'diff': {
        const id = pushMsg({ role: 'agent', text: b.text, diff: { path: b.path, before: b.before, after: b.after }, planState: 'pending', stream: true });
        useApp.setState({ busy: false });
        const v = await waitFor(id);
        if (gen !== generation) return;
        useApp.setState({ busy: true });
        patchMsg(id, { planState: v === 'approve' ? 'approved' : 'rejected' });
        queue.unshift(...b.then(v === 'approve'));
        break;
      }
      case 'gate': {
        const id = pushMsg({ role: 'agent', text: b.text, choices: [{ id: 'go', label: b.label }], stream: true });
        useApp.setState({ busy: false });
        await waitFor(id);
        if (gen !== generation) return;
        useApp.setState({ busy: true });
        patchMsg(id, { chosen: 'go' });
        queue.unshift(...b.then());
        break;
      }
      case 'card':
        pushMsg({ role: 'agent', text: '', card: b.card });
        break;
    }
  }
  if (gen === generation) {
    running = false;
    useApp.setState({ busy: false });
  }
}

export function isPending(msgId: number) {
  return pendings.has(msgId);
}
