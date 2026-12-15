// 시나리오 B(원안 예시): 전체 구성도 → 컴포넌트 연결 → 클래스 다이어그램 → 코드 → 에이전트 지시.
// 사용자가 실제로 한 동작(버스 이벤트)을 듣고 단계를 넘긴다. 순서를 건너뛰어도 따라간다.
import { listen } from '../lib/bus';
import { nav } from '../canvas/nav';
import { closeCode, loadSample, openCode, pushMsg, select, useApp } from '../state/store';
import { stopAgent } from '../agent/engine';
import { autoAnswer, instruct } from '../agent/actions';

export const B_STEPS = [
  {
    title: '전체 구성도',
    guide: "지금은 L0 시스템 수준입니다. 서비스 6개와 외부 시스템이 보입니다. '주문 서비스'를 더블클릭해 들어가 보세요. (휠로 확대해도 됩니다)",
    auto: '주문 서비스로 줌인',
  },
  {
    title: '컴포넌트 연결',
    guide: "주문 서비스 안의 컴포넌트와 그 사이 연결이 보입니다. 선 위의 글자는 무엇이 오가는지입니다. '주문 취소' 컴포넌트를 더블클릭하세요.",
    auto: '주문 취소로 줌인',
  },
  {
    title: '클래스 다이어그램',
    guide: '클래스 수준(L3)입니다. 클래스마다 멤버와 코드 연결 상태, 일감·AI 기록 배지가 붙어 있습니다. OrderService의 cancelOrder(…) 줄을 클릭해 코드를 여세요.',
    auto: 'OrderService.cancelOrder 코드 열기',
  },
  {
    title: '코드 (L4)',
    guide: "왼쪽에 검은 선이 그어진 줄이 방금 클릭한 메서드입니다. Esc로 지도로 돌아온 뒤, 오른쪽 아래 입력창에 '부분 취소 지원해줘'라고 지시하세요. 선택한 노드가 맥락으로 함께 갑니다.",
    auto: '지시 보내기',
  },
  {
    title: '영향 범위',
    guide: '에이전트가 바뀔 곳을 지도에 미리 표시했습니다. 주황 테두리 = 수정, 점선 = 추가, 빨간 취소선 = 삭제. 지도를 둘러본 뒤 할인 배분 방식을 고르세요.',
    auto: '비율 배분으로 고르기',
  },
  {
    title: '계획 승인',
    guide: '계획, 가드레일 확인, 바뀔 파일, 예상 비용을 보고 노란 버튼으로 승인하세요. 맥락 범위 밖을 바꾸므로 "범위 내 자율"이어도 승인이 필요합니다.',
    auto: '승인',
  },
  {
    title: '실행·기록',
    guide: '에이전트가 실행 중입니다. "실행 로그" 탭에서 진행을 볼 수 있습니다.',
    auto: '',
  },
] as const;

const setStep = (step: number) => {
  const sc = useApp.getState().scenario;
  if (sc?.id !== 'B') return;
  if (step <= sc.step) return;
  useApp.setState({ scenario: { id: 'B', step, done: step >= B_STEPS.length } });
};

export function startScenarioB(opts: { fresh?: boolean } = {}) {
  stopAgent();
  if (opts.fresh !== false) loadSample();
  useApp.setState({ scenario: { id: 'B', step: 0 }, messages: [], log: [], contextIds: null, codeView: null });
  pushMsg({
    role: 'system',
    text: '시나리오 B를 시작합니다. 원안의 흐름대로 전체 구성도에서 코드까지 들어간 뒤, 그 자리에서 에이전트에게 "부분 취소"를 지시합니다.',
  });
  window.setTimeout(() => void nav.home(), 120);
}

export function autoB() {
  const sc = useApp.getState().scenario;
  if (sc?.id !== 'B') return;
  switch (sc.step) {
    case 0:
      void nav.zoomTo('svc-order', { select: true, smooth: true });
      break;
    case 1:
      void nav.zoomTo('cmp-order-cancel', { select: true });
      break;
    case 2:
      openCode('cls-OrderService', 'cancelOrder');
      break;
    case 3:
      closeCode();
      select(['cls-OrderService']);
      instruct('부분 취소 지원해줘', ['cls-OrderService']);
      break;
    case 4:
      autoAnswer('ratio');
      break;
    case 5:
      autoAnswer();
      break;
  }
}

/** 앱 시작 때 한 번 붙인다 */
export function installGuideB() {
  return listen((type, p) => {
    const sc = useApp.getState().scenario;
    if (sc?.id !== 'B' || sc.done) return;
    const path = (p.path as string[] | undefined) ?? [];
    const band = (p.band as number | undefined) ?? -1;
    if (type === 'view') {
      if (band >= 3 && path.includes('cmp-order-cancel')) setStep(2);
      else if (band >= 2 && path.includes('svc-order')) setStep(1);
    }
    if (type === 'open-code') setStep(3);
    if (type === 'instruct-b') setStep(4);
    if (type === 'agent-choice') setStep(5);
    if (type === 'plan-approved') setStep(6);
    if (type === 'agent-approved' && p.scenario === 'B') setStep(B_STEPS.length);
  });
}
