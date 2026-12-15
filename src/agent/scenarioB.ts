// 시나리오 B(기획서 9.2 원안 예시): OrderService에서 "부분 취소도 지원해줘" 지시
// → 영향 범위 표시(결제·포인트·재고) → 결정 질문 → 계획 미리보기 → 승인 → 진행 로그 → 기록
import { buildContextPack, estimateTokens } from '../atlas/contextPack';
import { parseMd, withMeta } from '../atlas/frontmatter';
import { memberName } from '../atlas/format';
import type { CanvasEdge, CanvasNode, Member } from '../atlas/types';
import { nav } from '../canvas/nav';
import { emit } from '../lib/bus';
import { lineDiff, diffStat } from '../lib/diff';
import {
  addCanvas,
  appendLog,
  getIndex,
  openCode,
  openDoc,
  pushLog,
  replaceCanvasNode,
  setCode,
  setMarks,
  today,
  upsertDoc,
  useApp,
  type Mark,
  type PlanCard,
} from '../state/store';
import type { Beat } from './engine';

export const FEAT_B = 'feat-partial-cancel';
const J = (m: string, n: string) => `${m}-service/src/main/java/com/shop/${m}/${n}.java`;

type Change = { add?: string[]; modify?: Record<string, string>; remove?: string[] };
const CHANGES: Record<string, Change> = {
  'cls-OrderCancelController': { add: ['cancelLines(orderId, request)'] },
  'cls-OrderService': { add: ['cancelOrderLines(orderId, lineIds, reason)'], modify: { requestRefund: 'requestRefund(order, amount)' } },
  'cls-CancelPolicy': { remove: ['isWholeOrderOnly'], add: ['canCancelLines(order, lineIds)'] },
  'cls-OrderCanceledEvent': { add: ['canceledLineIds', 'refundPoint'] },
  'cls-Order': { add: ['cancelLines(lineIds, reason)'] },
  'cls-InventoryClient': { add: ['restoreLines(orderId, lines)'] },
  'cls-PointRefundHandler': { modify: { on: 'on(OrderCanceledEvent)' } },
  'cls-StockRestoreService': { add: ['restoreLines(orderId, lines)'] },
  'cls-RestoreController': { modify: { restore: 'restore(request)' } },
  'cls-PaymentRefundService': { modify: { refund: 'refund(paymentId, amount)' } },
};

const NEW_ID = 'cls-PartialCancelCalculator';

function ghostNode(): CanvasNode | null {
  const cmp = getIndex().nodes.get('cmp-order-cancel');
  if (!cmp) return null;
  return {
    id: NEW_ID,
    type: 'text',
    x: cmp.abs.x + 40 + 1 * 276,
    y: cmp.abs.y + 170 + 1 * 192,
    width: 240,
    height: 156,
    text: '**PartialCancelCalculator**',
    atlas: {
      kind: 'class',
      level: 3,
      parent: 'cmp-order-cancel',
      label: 'PartialCancelCalculator',
      stereotype: 'domain',
      members: ['calculate(order, lineIds)', 'allocateDiscount(order, subtotal)', 'refundPoint(order, subtotal)'],
      code_status: 'design',
      introduced_by: FEAT_B,
    },
  };
}

const GHOST_EDGES: CanvasEdge[] = [
  { id: 'b01', fromNode: 'cls-OrderService', toNode: NEW_ID, label: 'calculate()', atlas: { kind: 'call', level: 3, introduced_by: FEAT_B } },
  { id: 'b02', fromNode: NEW_ID, toNode: 'cls-Order', label: '상품 금액', atlas: { kind: 'data', level: 3, introduced_by: FEAT_B } },
];

export function isBApplied() {
  return getIndex().nodes.has(NEW_ID);
}

function marksForB() {
  const idx = getIndex();
  const marks: Record<string, Mark> = {};
  const memberMarks: Record<string, Record<string, Mark>> = {};
  const ghostMembers: Record<string, string[]> = {};
  for (const [id, ch] of Object.entries(CHANGES)) {
    if (!idx.nodes.has(id)) continue;
    marks[id] = 'modified';
    const mm: Record<string, Mark> = {};
    for (const name of Object.keys(ch.modify ?? {})) mm[name] = 'modified';
    for (const name of ch.remove ?? []) mm[name] = 'deleted';
    memberMarks[id] = mm;
    if (ch.add?.length) ghostMembers[id] = ch.add;
  }
  return { marks, memberMarks, ghostMembers };
}

function applyMembers() {
  for (const [id, ch] of Object.entries(CHANGES)) {
    if (!getIndex().nodes.has(id)) continue;
    replaceCanvasNode(id, (n) => {
      let members: Member[] = [...(n.atlas?.members ?? [])];
      const nameOf = (m: Member) => memberName(typeof m === 'string' ? m : m.sig);
      members = members.filter((m) => !(ch.remove ?? []).includes(nameOf(m)));
      members = members.map((m) => {
        const next = ch.modify?.[nameOf(m)];
        if (!next) return m;
        return typeof m === 'string' ? next : { ...m, sig: next };
      });
      for (const a of ch.add ?? []) members.push(a);
      return { ...n, atlas: { ...n.atlas, members } };
    });
  }
}

function patchCode(path: string, pairs: [string, string][]): { add: number; del: number } {
  const code = useApp.getState().code;
  const before = code[path];
  if (before === undefined) return { add: 0, del: 0 };
  let after = before;
  for (const [find, rep] of pairs) if (after.includes(find)) after = after.replace(find, rep);
  setCode(path, after);
  return diffStat(lineDiff(before, after));
}

const CALC_JAVA = (ratio: boolean) => `package com.shop.order;

import org.springframework.stereotype.Component;

import java.util.List;

/**
 * 부분 취소 환불액 계산. ${ratio ? '할인은 상품 금액 비율로 나눈다' : '할인은 취소 상품에 먼저 귀속한다'} (ADR-0008).
 */
@Component
public class PartialCancelCalculator {

    public RefundAmount calculate(Order order, List<Long> lineIds) {
        long subtotal = order.subtotalOf(lineIds);
        long discount = allocateDiscount(order, subtotal);
        long point = refundPoint(order, subtotal);
        return new RefundAmount(subtotal - discount - point, point);
    }

    long allocateDiscount(Order order, long subtotal) {
${
  ratio
    ? `        // 마지막 부분 취소에서 반올림 차액을 정리한다
        if (order.remainingSubtotalAfter(subtotal) == 0) {
            return order.remainingDiscount();
        }
        return Math.round((double) order.discountAmount() * subtotal / order.subtotal());`
    : `        // 남은 할인을 취소 상품 금액 한도까지 먼저 쓴다
        return Math.min(order.remainingDiscount(), subtotal);`
}
    }

    long refundPoint(Order order, long subtotal) {
        return Math.round((double) order.usedPoint() * subtotal / order.subtotal());
    }

    public record RefundAmount(long payment, long point) {}
}
`;

function applyCode(ratio: boolean): Record<string, { add: number; del: number }> {
  const out: Record<string, { add: number; del: number }> = {};
  const calc = J('order', 'PartialCancelCalculator');
  setCode(calc, CALC_JAVA(ratio));
  out[calc] = { add: CALC_JAVA(ratio).split('\n').length, del: 0 };
  out[J('order', 'OrderService')] = patchCode(J('order', 'OrderService'), [
    ['import java.util.UUID;', 'import java.util.List;\nimport java.util.UUID;'],
    ['    private final InventoryClient inventoryClient;\n', '    private final InventoryClient inventoryClient;\n    private final PartialCancelCalculator partialCancelCalculator;\n'],
    ['        requestRefund(order);\n', '        requestRefund(order, order.totalAmount() - cancelPolicy.cancelFee(order));\n'],
    [
      '        return order;\n    }\n',
      `        return order;
    }

    /** 주문 상품 일부 취소 (T-111, ADR-0008). */
    @Transactional
    public Order cancelOrderLines(Long orderId, List<Long> lineIds, String reason) {
        Order order = orderRepository.findById(orderId)
                .orElseThrow(() -> new OrderNotFoundException(orderId));
        if (!cancelPolicy.canCancelLines(order, lineIds)) {
            throw new NotCancelableException(order.getId(), order.getStatus());
        }
        PartialCancelCalculator.RefundAmount amount = partialCancelCalculator.calculate(order, lineIds);

        // ADR-0005: 환불이 실패하면 부분 취소도 확정하지 않는다.
        requestRefund(order, amount.payment());
        inventoryClient.restoreLines(order.getId(), order.lineQuantities(lineIds));

        order.cancelLines(lineIds, reason);
        orderRepository.save(order);
        eventPublisher.publish(new OrderCanceledEvent(
                UUID.randomUUID().toString(), order.getId(), order.getUserId(),
                order.usedPoint(), Instant.now(clock), lineIds, amount.point()));
        return order;
    }
`,
    ],
    [
      '        if (cancelPolicy.isWholeOrderOnly() && order.hasShippedLines()) {',
      '        if (order.hasShippedLines()) { // 일부 출고된 주문은 부분 취소로 처리',
    ],
    [
      '    void requestRefund(Order order) {\n        long fee = cancelPolicy.cancelFee(order);\n        paymentClient.refund(order.getPaymentId(), order.totalAmount() - fee);\n    }',
      '    void requestRefund(Order order, long amount) {\n        paymentClient.refund(order.getPaymentId(), amount);\n    }',
    ],
  ]);
  out[J('order', 'OrderCancelController')] = patchCode(J('order', 'OrderCancelController'), [
    ['import org.springframework.web.bind.annotation.*;', 'import org.springframework.web.bind.annotation.*;\n\nimport java.util.List;'],
    [
      '    public record CancelRequest(String reason) {}',
      `    /** 주문 상품 일부 취소. */
    @PostMapping("/{orderId}/cancel-lines")
    public CancelResponse cancelLines(@PathVariable Long orderId, @RequestBody CancelLinesRequest request) {
        Order order = orderService.cancelOrderLines(orderId, request.lineIds(), request.reason());
        return CancelResponse.from(order);
    }

    public record CancelRequest(String reason) {}

    public record CancelLinesRequest(List<Long> lineIds, String reason) {}`,
    ],
  ]);
  out[J('order', 'CancelPolicy')] = patchCode(J('order', 'CancelPolicy'), [
    ['import java.util.EnumSet;', 'import java.util.EnumSet;\nimport java.util.List;'],
    [
      '    /** 부분 취소를 막는 임시 규칙: 일부라도 출고된 주문은 취소할 수 없다. */\n    public boolean isWholeOrderOnly() {\n        return true;\n    }',
      '    /** 부분 취소: 아직 출고되지 않은 상품만 취소할 수 있다. */\n    public boolean canCancelLines(Order order, List<Long> lineIds) {\n        return canCancel(order) && order.linesNotShipped(lineIds);\n    }',
    ],
  ]);
  out[J('order', 'OrderCanceledEvent')] = patchCode(J('order', 'OrderCanceledEvent'), [
    ['import java.time.Instant;', 'import java.time.Instant;\nimport java.util.List;'],
    [
      '        Instant canceledAt\n) {}',
      `        Instant canceledAt,
        List<Long> canceledLineIds, // 부분 취소일 때만 (전체 취소면 빈 목록)
        Long refundPoint            // null이면 usedPoint 전액 환불 (이전 이벤트 호환)
) {
    public OrderCanceledEvent(String eventId, Long orderId, Long userId, long usedPoint, Instant canceledAt) {
        this(eventId, orderId, userId, usedPoint, canceledAt, List.of(), null);
    }
}`,
    ],
  ]);
  out[J('order', 'Order')] = patchCode(J('order', 'Order'), [
    [
      '    public long totalAmount() {',
      `    public void cancelLines(List<Long> lineIds, String reason) {
        lines.stream().filter(l -> lineIds.contains(l.getId())).forEach(OrderLine::cancel);
        if (lines.stream().allMatch(OrderLine::isCanceled)) {
            changeStatus(OrderStatus.CANCELED);
        }
        this.cancelReason = reason;
    }

    public long totalAmount() {`,
    ],
  ]);
  out[J('order', 'InventoryClient')] = patchCode(J('order', 'InventoryClient'), [
    [
      '    record LineQuantity(Long productId, int quantity) {}',
      '    /** 주문 상품 일부 수량만 되돌린다 (부분 취소). */\n    @PostMapping("/restore-lines")\n    void restoreLines(@RequestParam Long orderId, @RequestBody List<LineQuantity> lines);\n\n    record LineQuantity(Long productId, int quantity) {}',
    ],
  ]);
  out[J('point', 'PointRefundHandler')] = patchCode(J('point', 'PointRefundHandler'), [
    [
      '        if (event.usedPoint() > 0) {\n            refundService.refund(event.userId(), event.orderId(), event.usedPoint());\n        }',
      '        // 부분 취소면 배분된 포인트만, 이전 형식 이벤트면 사용 포인트 전액\n        long amount = event.refundPoint() != null ? event.refundPoint() : event.usedPoint();\n        if (amount > 0) {\n            refundService.refund(event.userId(), event.orderId(), amount);\n        }',
    ],
  ]);
  out[J('inventory', 'StockRestoreService')] = patchCode(J('inventory', 'StockRestoreService'), [
    [
      '        reservation.markRestored();\n    }',
      '        reservation.markRestored();\n    }\n\n    /** 주문 상품 일부만 되돌린다 (부분 취소). */\n    @Transactional\n    public void restoreLines(Long orderId, List<LineQuantity> lines) {\n        lines.forEach(line -> stocks.increase(line.productId(), line.quantity()));\n        reservations.getByOrderId(orderId).markPartiallyRestored(lines);\n    }',
    ],
    ['import org.springframework.transaction.annotation.Transactional;', 'import org.springframework.transaction.annotation.Transactional;\n\nimport java.util.List;'],
  ]);
  out[J('payment', 'PaymentRefundService')] = patchCode(J('payment', 'PaymentRefundService'), [
    [
      '        PgCancelResult result = pgClient.cancel(payment.getTid(), amount); // PG 부분 취소 지원',
      '        // 부분 취소를 여러 번 해도 같은 요청은 한 번만 취소되도록 멱등 키를 보낸다 (SRC-05)\n        PgCancelResult result = pgClient.cancel(payment.getTid(), amount, cancelRequestId(paymentId, amount));',
    ],
  ]);
  return out;
}

const FILES: PlanCard['files'] = [
  { path: J('order', 'PartialCancelCalculator'), op: '+', note: '신규 · 환불액·포인트 배분 계산' },
  { path: J('order', 'OrderService'), op: '~', note: 'cancelOrderLines 추가, requestRefund(order, amount)' },
  { path: J('order', 'OrderCancelController'), op: '~', note: 'POST /orders/{id}/cancel-lines' },
  { path: J('order', 'CancelPolicy'), op: '~', note: 'isWholeOrderOnly 삭제, canCancelLines 추가' },
  { path: J('order', 'OrderCanceledEvent'), op: '~', note: 'canceledLineIds·refundPoint 추가 (이전 형식 호환)' },
  { path: J('order', 'Order'), op: '~', note: 'cancelLines 추가' },
  { path: J('order', 'InventoryClient'), op: '~', note: 'restoreLines 추가' },
  { path: J('point', 'PointRefundHandler'), op: '~', note: 'refundPoint가 있으면 그만큼만 복원' },
  { path: J('inventory', 'StockRestoreService'), op: '~', note: 'restoreLines 추가' },
  { path: 'inventory-service/src/main/java/com/shop/inventory/RestoreController.java', op: '~', note: '상품 단위 복원 요청 받기' },
  { path: J('payment', 'PaymentRefundService'), op: '~', note: '부분 취소 멱등 키 전달' },
  { path: 'order-service/src/test/java/com/shop/order/PartialCancelCalculatorTest.java', op: '+', note: '신규 테스트' },
];

function sessionDoc(ratio: boolean, tokensIn: number, tokensOut: number, ctx: string[]) {
  const id = `S-${today()}-partial-cancel`;
  const labels = ctx.map((c) => getIndex().nodes.get(c)?.label ?? c).join(', ');
  const text = `---
id: ${id}
title: 부분 취소 지원
date: ${today()}
agent: Claude Code (ACP)
nodes: [cmp-order-cancel, cls-OrderService, ${NEW_ID}]
tasks: [T-111, T-112]
decisions: [ADR-0008]
autonomy: ${useApp.getState().autonomy}
tokens_in: ${tokensIn}
tokens_out: ${tokensOut}
files:
${FILES.map((f) => `  - ${f.path}`).join('\n')}
result: 빌드·테스트 통과 (order-service 44, point-service 16, inventory-service 21)
introduced_by: ${FEAT_B}
---
## 요청

부분 취소도 지원해줘. (맥락: ${labels})

## 맥락 팩

- 결정: ADR-0003, ADR-0005, ADR-0007 · 가드레일 4개
- 일감: T-110, T-111
- 자료: SRC-01 취소·환불 정책 v1, SRC-05 PG 부분 취소 API

## 결정

- [[ADR-0008]] ${ratio ? '할인은 상품 금액 비율로 나눈다' : '할인은 취소 상품에 먼저 귀속한다'}

## 결과

- 파일 ${FILES.length}개 변경, 테스트 81개 통과
- 가드레일 확인: 주문 → 포인트 직접 호출 없음 (이벤트 필드 확장)
- 남은 일: 부분 취소 E2E 테스트 ([[T-112]]), 배송 준비 중 취소 정책 ([[T-110]])
`;
  return parseMd(`sessions/${today()}-partial-cancel.md`, text);
}

function adrDoc(ratio: boolean, status: 'proposed' | 'accepted') {
  const title = ratio ? '부분 취소 때 할인은 상품 금액 비율로 나눈다' : '부분 취소 때 할인은 취소 상품에 먼저 귀속한다';
  const text = `---
id: ADR-0008
title: ${title}
status: ${status}
date: ${today()}
nodes: [cmp-order-cancel, ${NEW_ID}]
guardrails:
  - 부분 취소 환불액의 합은 결제 금액을 넘지 않는다
sources: [SRC-05]
introduced_by: ${FEAT_B}
---
## 배경

여러 상품 중 일부만 취소해 달라는 문의가 늘었다 ([[T-111]]). 쿠폰·할인이 주문 전체에 걸려 있어 상품별 환불액을 정해야 한다.

## 검토한 선택지

1. 상품 금액 비율로 나눈다 — 여러 번 나눠 취소해도 합이 맞고, PG 부분 취소 규칙(누적 취소 ≤ 승인 금액, [[SRC-05]])과 맞는다.
2. 취소 상품에 할인을 먼저 귀속한다 — 계산은 단순하지만 고객에게 불리할 수 있다.

## 결정

${ratio ? '1번. 마지막 부분 취소에서 반올림 차액을 정리한다.' : '2번. 남은 할인을 취소 상품 금액 한도까지 먼저 쓴다.'}

## 결과

- 포인트도 같은 비율로 나눠 \`OrderCanceledEvent.refundPoint\`로 보낸다.
`;
  return parseMd('decisions/0008-partial-cancel-discount.md', text);
}

const T112 = () =>
  parseMd(
    'tasks/T-112.md',
    `---
id: T-112
title: 부분 취소 E2E 테스트
status: todo
node: cmp-order-cancel
feature: ${FEAT_B}
created: ${today()}
introduced_by: ${FEAT_B}
---
- [ ] 두 번 나눠 부분 취소 → 환불 합계 = 결제 금액
- [ ] 포인트를 쓴 주문 부분 취소 → 포인트 비율 복원
- [ ] 일부 출고된 주문 → 출고 상품 취소 거절
`,
  );

const FEATURE_DOC = () =>
  parseMd(
    'features/partial-cancel.md',
    `---
id: ${FEAT_B}
title: 주문 부분 취소
steps: [cmp-order-cancel, cls-OrderCancelController, cls-OrderService, ${NEW_ID}, cls-PaymentClient, cls-PaymentRefundService, cls-InventoryClient, cls-StockRestoreService, cls-OrderEventPublisher, cls-PointRefundHandler]
introduced_by: ${FEAT_B}
---
상품 일부만 취소한다. 환불액과 포인트를 상품 금액 비율로 나누고, 재고는 취소한 상품만 되돌린다.
`,
  );

function updateWiki() {
  const doc = useApp.getState().project.docs['wiki/order-cancel.md'];
  if (!doc) return;
  let body = doc.body.replace(
    '- 지금은 **전체 취소만** 지원한다. 부분 취소는 요구사항을 정리하는 중이다 ([[T-111]]).',
    '- 상품 일부만 취소할 수도 있다 (`POST /orders/{id}/cancel-lines`). 이미 출고된 상품은 제외한다.',
  );
  body = body.replace('- 부분 취소 때 쿠폰 할인은 상품별로 어떻게 나눌까?\n', '');
  body = body.replace(
    '\n## 열린 질문',
    `\n## 부분 취소

- 환불액은 \`PartialCancelCalculator\`가 계산한다 ([[ADR-0008]]).
- 쓴 포인트도 같은 비율로 나눠 \`OrderCanceledEvent.refundPoint\`로 보낸다. 포인트 서비스는 이 값이 있으면 그만큼만 복원한다.
- 모든 상품이 취소되면 주문 상태가 \`CANCELED\`가 된다.

## 열린 질문`,
  );
  upsertDoc({ ...doc, body });
}

/** 지시 → 대본 비트 */
export function scenarioB(contextIds: string[], text: string): Beat[] {
  if (isBApplied()) {
    return [
      {
        t: 'msg',
        text: '부분 취소는 이미 반영되어 있어요 (PartialCancelCalculator가 지도에 있습니다). 다시 해 보려면 상단 메뉴의 "예제 다시 불러오기"를 눌러 주세요.',
      },
    ];
  }
  const idx = getIndex();
  const inOrderCancel = (id: string) => id === 'cmp-order-cancel' || idx.nodes.get(id)?.parent === 'cmp-order-cancel' || id === 'svc-order';
  const beats: Beat[] = [];
  let ctx = contextIds.filter((id) => idx.nodes.has(id));
  if (!ctx.some(inOrderCancel)) {
    beats.push({ t: 'msg', text: '부분 취소는 "주문 취소" 맥락에서 보는 게 정확해요. 맥락을 OrderService로 바꿔서 진행할게요.' });
    ctx = ['cls-OrderService'];
    beats.push({ t: 'do', run: () => useApp.setState({ contextIds: ctx }) });
  }
  const pack = buildContextPack(idx, ctx);
  const fileTokens = FILES.reduce((sum, f) => sum + estimateTokens(useApp.getState().code[f.path] ?? ''), 0);
  const tokensIn = pack.tokens + fileTokens + estimateTokens(text) + 2400;
  const tokensOut = 7800;
  const { marks, memberMarks, ghostMembers } = marksForB();
  const ghost = ghostNode();

  beats.push(
    {
      t: 'tool',
      name: 'get_node_context',
      args: ctx.join(', '),
      result: `맥락 팩 약 ${pack.tokens.toLocaleString()} 토큰 · 연결 ${pack.counts.links} · 결정 ${pack.counts.decisions} · 가드레일 ${pack.counts.guardrails} · 일감 ${pack.counts.tasks} · 코드 ${pack.counts.files}`,
    },
    { t: 'tool', name: 'search_wiki', args: '"부분 취소"', result: 'wiki/order-cancel.md: "지금은 전체 취소만 지원한다 … ([[T-111]])"' },
    { t: 'tool', name: 'list_tasks', args: 'node=cmp-order-cancel', result: 'T-110 배송 준비 중 취소 정책 정리 · T-111 부분 취소 요구사항 정리' },
    { t: 'msg', text: '부분 취소를 하려면 주문 서비스 밖도 바뀌어야 해요. 영향 범위를 지도에 주황색으로 표시했습니다.' },
    {
      t: 'do',
      run: async () => {
        useApp.setState({
          ghosts: { nodes: ghost ? [ghost] : [], edges: ghost ? GHOST_EDGES : [], members: ghostMembers },
          lens: 'none',
          impact: null,
        });
        setMarks(marks, memberMarks);
        await nav.zoomTo('sys', { smooth: true });
      },
    },
    {
      t: 'msg',
      text:
        '영향 범위\n' +
        '· 주문: 컨트롤러·서비스·취소 정책·주문 엔티티·취소 이벤트 수정, 환불액 계산기(PartialCancelCalculator) 추가\n' +
        '· 결제: 같은 결제를 여러 번 나눠 환불 — PG 부분 취소 API가 지원함(SRC-05). 멱등 키만 추가\n' +
        '· 포인트: 취소 이벤트에 배분된 포인트(refundPoint)가 있으면 그만큼만 복원\n' +
        '· 재고: 주문 단위 복원만 있음 → 상품 단위 복원(restoreLines) 추가',
    },
    { t: 'wait', ms: 600 },
    { t: 'do', run: () => void nav.zoomTo('cmp-order-cancel', { smooth: true }) },
    {
      t: 'choice',
      text: '결정이 필요한 점이 하나 있어요. 부분 취소 때 쿠폰·할인 금액을 어떻게 나눌까요? (위키의 열린 질문과 같습니다)',
      options: [
        { id: 'ratio', label: '상품 금액 비율로 나눈다 (권장)', hint: '여러 번 나눠 취소해도 합이 맞고 PG 부분 취소 규칙과 맞음' },
        { id: 'first', label: '취소 상품에 할인을 먼저 귀속', hint: '계산은 단순하지만 고객에게 불리할 수 있음' },
      ],
      then: (choice) => afterChoice(choice === 'ratio', ctx, text, tokensIn, tokensOut),
    },
  );
  return beats;
}

function afterChoice(ratio: boolean, ctx: string[], _text: string, tokensIn: number, tokensOut: number): Beat[] {
  const cost = (tokensIn * 4 + tokensOut * 20) / 1e6;
  const plan: PlanCard = {
    title: '부분 취소 지원',
    steps: [
      'PartialCancelCalculator 추가 — 취소 상품별 환불액·포인트 배분 계산',
      'OrderService.cancelOrderLines() 추가, requestRefund(order) → requestRefund(order, amount)',
      'OrderCancelController: POST /orders/{id}/cancel-lines',
      'CancelPolicy.isWholeOrderOnly() 삭제, canCancelLines() 추가',
      'OrderCanceledEvent에 canceledLineIds·refundPoint 추가 (이전 형식 이벤트도 처리)',
      'PointRefundHandler: refundPoint가 있으면 그만큼만 복원',
      'InventoryClient.restoreLines() + StockRestoreService.restoreLines()',
      'PaymentRefundService: 부분 취소 멱등 키 전달',
      '테스트: PartialCancelCalculatorTest 신규, 기존 테스트 갱신',
    ],
    files: FILES,
    checks: [
      { level: 'ok', text: '가드레일 "주문 모듈은 포인트 모듈을 직접 참조하지 않는다" — 이벤트 필드 확장으로 처리, 직접 호출 없음' },
      { level: 'ok', text: '가드레일 "이벤트 처리기는 eventId 기준으로 멱등" — eventId 처리 그대로 유지' },
      { level: 'warn', text: 'ADR-0005 "결제 환불이 실패하면 취소를 확정하지 않는다" — 부분 취소에도 같은 규칙 적용 (2단계)' },
      { level: 'info', text: '드리프트: CancelPolicy의 설계·코드 차이는 이번 범위가 아님 → T-110에서 따로 정리' },
    ],
    tokensIn,
    tokensOut,
    outOfScope: '맥락 범위 밖(결제·포인트·재고 서비스)을 바꾸므로 "범위 내 자율"이어도 승인이 필요합니다.',
    approveLabel: '승인하고 실행',
  };
  return [
    {
      t: 'do',
      run: () => {
        upsertDoc(adrDoc(ratio, 'proposed'));
      },
    },
    { t: 'tool', name: 'record_decision', args: 'ADR-0008 (초안)', result: 'decisions/0008-partial-cancel-discount.md · 상태 proposed' },
    {
      t: 'plan',
      text: `결정 초안(ADR-0008)을 만들었고, 아래처럼 진행하려고 해요. 예상 비용은 약 $${cost.toFixed(2)}입니다 (입력 ${tokensIn.toLocaleString()} · 출력 ${tokensOut.toLocaleString()} 토큰, 기획서 11.5의 Opus 5.5 단가로 추정).`,
      plan,
      scopeOk: false,
      onApprove: () => execute(ratio, ctx, tokensIn, tokensOut),
      onReject: () => [
        { t: 'do', run: () => useApp.setState({ ghosts: { nodes: [], edges: [], members: {} }, marks: {}, memberMarks: {} }) },
        { t: 'msg', text: '계획을 접고 지도 표시를 지웠어요. 결정 초안(ADR-0008)은 "제안" 상태로 남겨 두었습니다.' },
      ],
    },
  ];
}

function execute(ratio: boolean, ctx: string[], tokensIn: number, tokensOut: number): Beat[] {
  let stats: Record<string, { add: number; del: number }> = {};
  const short = (p: string) => p.split('/').pop();
  return [
    { t: 'log', kind: 'info', text: '작업 브랜치 atlas/partial-cancel 생성' },
    {
      t: 'do',
      run: () => {
        stats = applyCode(ratio);
      },
    },
    ...FILES.slice(0, 11).map(
      (f): Beat => ({
        t: 'do',
        run: () => {
          const s = stats[f.path];
          const tag = f.op === '+' ? '생성' : '수정';
          pushLog('run', `${short(f.path)} ${tag}${s ? ` (+${s.add} −${s.del})` : ''}`);
        },
      }),
    ),
    { t: 'wait', ms: 400 },
    { t: 'log', kind: 'run', text: './gradlew :order-service:test' },
    { t: 'wait', ms: 700 },
    { t: 'log', kind: 'ok', text: 'order-service 테스트 44개 통과 (신규 7)' },
    { t: 'log', kind: 'run', text: './gradlew :point-service:test :inventory-service:test' },
    { t: 'wait', ms: 700 },
    { t: 'log', kind: 'ok', text: 'point-service 16개 · inventory-service 21개 통과' },
    { t: 'tool', name: 'record_decision', args: 'ADR-0008', result: '상태 accepted' },
    { t: 'tool', name: 'update_task', args: 'T-111 → done', result: '완료' },
    { t: 'tool', name: 'create_task', args: '"부분 취소 E2E 테스트"', result: 'T-112' },
    { t: 'tool', name: 'link_code', args: `${NEW_ID} → ${short(J('order', 'PartialCancelCalculator'))}`, result: '연결됨' },
    {
      t: 'do',
      run: () => {
        const ghost = ghostNode();
        if (ghost) {
          addCanvas(
            [{ ...ghost, type: 'file', file: J('order', 'PartialCancelCalculator'), text: undefined, atlas: { ...ghost.atlas, code_status: undefined } }],
            GHOST_EDGES.map((e) => ({ ...e })),
          );
        }
        applyMembers();
        upsertDoc(adrDoc(ratio, 'accepted'));
        const t111 = useApp.getState().project.docs['tasks/T-111.md'];
        if (t111) upsertDoc(withMeta(t111, { status: 'done' }));
        upsertDoc(T112());
        upsertDoc(FEATURE_DOC());
        upsertDoc(sessionDoc(ratio, tokensIn, tokensOut, ctx));
        updateWiki();
        appendLog('결정 · ADR-0008 부분 취소 할인 배분');
        appendLog(`AI 세션 · 부분 취소 지원 (S-${today()}-partial-cancel)`);
        const marks: Record<string, Mark> = { [NEW_ID]: 'changed' };
        for (const id of Object.keys(CHANGES)) if (getIndex().nodes.has(id)) marks[id] = 'changed';
        useApp.setState({ ghosts: { nodes: [], edges: [], members: {} } });
        setMarks(marks, {});
      },
    },
    { t: 'log', kind: 'ok', text: `세션 기록 저장: sessions/${today()}-partial-cancel.md` },
    {
      t: 'msg',
      text: '끝났어요. 바뀐 클래스는 청록색 테두리로 표시했고, 새 클래스 PartialCancelCalculator는 코드와 연결됐습니다. 결정·일감·위키·작업 기록도 .atlas/에 남겼어요.',
    },
    {
      t: 'card',
      card: {
        title: '부분 취소 지원 — 완료',
        lines: [
          `코드 파일 ${FILES.length}개 변경 (대본)`,
          '.atlas 변경: 캔버스, 위키(주문 취소), 결정 ADR-0008, 일감 T-111·T-112, 기능 1, 작업 기록 1, log.md',
          '테스트 81개 통과 (대본)',
        ],
        actions: [
          { id: 'open-session-b', label: 'AI 기록 열기' },
          { id: 'open-files', label: '바뀐 .atlas 파일 보기' },
          { id: 'open-code-b', label: '새 코드 보기' },
          { id: 'clear-marks', label: '변경 표시 지우기' },
        ],
      },
    },
    { t: 'do', run: () => emit('agent-approved', { scenario: 'B' }) },
  ];
}

export function openBSession() {
  const s = getIndex().sessions.find((x) => x.id === `S-${today()}-partial-cancel`);
  if (s) openDoc({ kind: 'session', id: s.id }, 'cls-OrderService');
}

export function openBCode() {
  openCode(NEW_ID, 'calculate');
  void nav.zoomTo('cmp-order-cancel');
}
