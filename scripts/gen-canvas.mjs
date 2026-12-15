// 예제 지도(.atlas/canvas/main.canvas) 생성기.
// 구조(서비스 → 컴포넌트 → 클래스)와 연결을 여기서 정의하고, 좌표는 격자 규칙으로 계산한다.
// 실행: node scripts/gen-canvas.mjs  → sample/commerce/.atlas/canvas/main.canvas
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const A = 'feat-point-refund'; // 시나리오 A(주문 취소 시 포인트 환불)로 생긴 항목 표시

// ── 크기 규칙(월드 좌표) ──────────────────────────────────────────
const CLASS_W = 240, CLASS_H = 156, G3 = 36;           // 클래스
const COMP_W = 2 * 40 + 3 * CLASS_W + 2 * G3, H2 = 170, P2 = 40; // 컴포넌트
const H1 = 440, P1 = 70, G2 = 60;                        // 서비스
const H0 = 620, P0 = 120, G1 = 160;                      // 플랫폼

const java = (module, name) => `${module}-service/src/main/java/com/shop/${module}/${name}.java`;
const m = (sig, introduced_by) => (introduced_by ? { sig, introduced_by } : sig);

// cls(이름, 스테레오타입, 멤버, 옵션)
const cls = (name, stereotype, members, opt = {}) => ({ name, stereotype, members, ...opt });

const services = [
  {
    id: 'svc-order', label: '주문 서비스', module: 'order', cols: 3, wiki: 'wiki/order.md',
    summary: '주문 생성·취소·조회와 주문 상태 관리',
    components: [
      { id: 'cmp-order-create', label: '주문 생성', summary: '주문서 검증, 가격 계산, 결제 승인·재고 예약 요청', wiki: 'wiki/order.md',
        classes: [
          cls('OrderController', 'controller', ['createOrder(request)', 'getOrder(orderId)']),
          cls('OrderCreateService', 'service', ['createOrder(command)', 'validateCart(cart)']),
          cls('PriceCalculator', 'domain', ['calculate(lines, coupons)', 'applyPointUse(amount)']),
        ] },
      { id: 'cmp-order-cancel', label: '주문 취소', summary: '고객·운영자 취소 요청 처리, 환불·재고 복원 요청', wiki: 'wiki/order-cancel.md', slots: 6,
        classes: [
          cls('OrderCancelController', 'controller', ['cancel(orderId, request)']),
          cls('OrderService', 'service', ['cancelOrder(orderId, reason)', 'validateCancelable(order)', 'requestRefund(order)', m('publishCanceled(order)', A)]),
          cls('CancelPolicy', 'domain', ['canCancel(order)', 'cancelFee(order)', 'isWholeOrderOnly()'],
            { drift: '설계: 결제 완료(PAID)까지만 취소 가능 · 코드: 배송 준비 중(PREPARING)까지 취소 허용' }),
          cls('OrderCanceledEvent', 'event', ['eventId', 'orderId', 'userId', 'usedPoint', 'canceledAt'], { introduced_by: A }),
        ] },
      { id: 'cmp-order-query', label: '주문 조회', summary: '주문 목록·상세 조회 (읽기 모델)', wiki: 'wiki/order.md',
        classes: [
          cls('OrderQueryController', 'controller', ['list(userId, page)', 'detail(orderId)'], { nofile: true }),
          cls('OrderQueryService', 'service', ['findOrders(condition)', 'findDetail(orderId)'], { nofile: true }),
        ] },
      { id: 'cmp-order-domain', label: '주문 도메인', summary: '주문·주문 상품 엔티티와 상태 머신', wiki: 'wiki/order.md',
        classes: [
          cls('Order', 'entity', ['status: OrderStatus', 'cancel(reason)', 'totalAmount()', 'usedPoint()']),
          cls('OrderLine', 'entity', ['productId', 'quantity', 'price']),
          cls('OrderRepository', 'repository', ['findById(id)', 'save(order)']),
        ] },
      { id: 'cmp-order-integration', label: '외부 연동', summary: '결제·재고 호출과 주문 이벤트 발행', wiki: 'wiki/order.md',
        classes: [
          cls('PaymentClient', 'client', ['approve(orderId, amount)', 'refund(paymentId, amount)']),
          cls('InventoryClient', 'client', ['reserve(orderId, lines)', 'restore(orderId)']),
          cls('OrderEventPublisher', 'publisher', ['publishStatusChanged(order)', 'publishPaid(order)', m('publish(OrderCanceledEvent)', A)]),
        ] },
    ],
  },
  {
    id: 'svc-payment', label: '결제 서비스', module: 'payment', cols: 3, wiki: 'wiki/payment.md',
    summary: '결제 승인·환불과 결제 원장, 포인트 사용 차감',
    components: [
      { id: 'cmp-pay-approve', label: '결제 승인', summary: 'PG 승인 요청, 포인트 사용 차감',
        classes: [
          cls('PaymentController', 'controller', ['approve(request)'], { nofile: true }),
          cls('PaymentApproveService', 'service', ['approve(orderId, amount, point)'], { nofile: true }),
          cls('PgClient', 'client', ['authorize(card, amount)', 'cancel(tid, amount)'], { nofile: true }),
        ] },
      { id: 'cmp-pay-refund', label: '결제 환불', summary: '전체·부분 환불, PG 취소 연동',
        classes: [
          cls('RefundController', 'controller', ['refund(paymentId, request)', 'manualRefund(request)'],
            { drift: '설계에 없는 엔드포인트 POST /refunds/manual 이 코드에 있음' }),
          cls('PaymentRefundService', 'service', ['refund(paymentId, amount)', 'retryFailed()']),
        ] },
      { id: 'cmp-pay-ledger', label: '결제 원장', summary: '승인·환불 내역 기록',
        classes: [cls('PaymentLedger', 'entity', ['record(entry)', 'balanceOf(orderId)'], { nofile: true })] },
    ],
  },
  {
    id: 'svc-point', label: '포인트 서비스', module: 'point', cols: 3, wiki: 'wiki/point.md',
    summary: '포인트 적립·사용·환불과 잔액 관리',
    components: [
      { id: 'cmp-point-earn', label: '포인트 적립', summary: '구매 확정 시 등급별 적립',
        classes: [
          cls('PointEarnService', 'service', ['earn(userId, amount)'], { nofile: true }),
          cls('EarnPolicy', 'domain', ['rateOf(grade)'], { nofile: true }),
        ] },
      { id: 'cmp-point-use', label: '포인트 사용', summary: '결제 시 차감, 잔액 관리',
        classes: [
          cls('PointUseService', 'service', ['use(userId, amount, orderId)'], { nofile: true }),
          cls('PointBalance', 'entity', ['available()', 'deduct(amount)', 'restore(amount)']),
        ] },
      { id: 'cmp-point-refund', label: '포인트 환불', summary: '주문 취소 이벤트를 받아 사용 포인트 복원', wiki: 'wiki/point-refund.md', introduced_by: A,
        classes: [
          cls('PointRefundHandler', 'handler', ['on(OrderCanceledEvent)', 'isDuplicate(eventId)'], { introduced_by: A }),
          cls('PointRefundService', 'service', ['refund(userId, orderId, amount)'], { introduced_by: A }),
        ] },
    ],
  },
  {
    id: 'svc-inventory', label: '재고 서비스', module: 'inventory', cols: 2, wiki: 'wiki/inventory.md',
    summary: '재고 예약·차감·복원',
    components: [
      { id: 'cmp-inv-reserve', label: '재고 예약', summary: '주문 시 재고 선점, 만료 시 해제',
        classes: [
          cls('StockReserveService', 'service', ['reserve(orderId, lines)', 'release(orderId)'], { nofile: true }),
          cls('StockReservation', 'entity', ['orderId', 'items', 'expiresAt'], { nofile: true }),
        ] },
      { id: 'cmp-inv-restore', label: '재고 복원', summary: '취소·반품 시 재고 되돌림',
        classes: [
          cls('RestoreController', 'controller', ['restore(request)'], { nofile: true }),
          cls('StockRestoreService', 'service', ['restore(orderId)']),
        ] },
    ],
  },
  {
    id: 'svc-notify', label: '알림 서비스', module: 'notify', cols: 2, wiki: 'wiki/notify.md',
    summary: '주문 상태 변화를 고객에게 알림',
    components: [
      { id: 'cmp-noti-order', label: '주문 알림', summary: '주문 이벤트 구독, 템플릿 선택',
        classes: [
          cls('OrderNotificationListener', 'handler', ['on(OrderStatusChanged)'], { nofile: true }),
          cls('MessageTemplate', 'domain', ['render(type, vars)'], { nofile: true }),
        ] },
      { id: 'cmp-noti-send', label: '발송', summary: '채널별 발송과 재시도',
        classes: [cls('MessageSender', 'client', ['send(channel, message)', 'retry(messageId)'], { nofile: true })] },
    ],
  },
  {
    id: 'svc-delivery', label: '배송 서비스', module: 'delivery', cols: 2, wiki: 'wiki/delivery.md',
    summary: '송장 발급과 배송 추적',
    components: [
      { id: 'cmp-dlv-request', label: '배송 요청', summary: '결제 완료 주문의 송장 발급',
        classes: [
          cls('DeliveryRequestHandler', 'handler', ['on(OrderPaid)'], { nofile: true }),
          cls('CourierClient', 'client', ['issueInvoice(order)', 'track(invoiceNo)'], { nofile: true }),
        ] },
      { id: 'cmp-dlv-track', label: '배송 추적', summary: '택배사 웹훅으로 배송 상태 갱신',
        classes: [
          cls('TrackingWebhookController', 'controller', ['receive(payload, signature)'], { nofile: true }),
          cls('DeliveryTrackingService', 'service', ['update(invoiceNo, status)'], { nofile: true }),
        ] },
    ],
  },
];

// [from, to, kind, label, introduced_by?]  (클래스 이름은 cls- 접두어로 바뀐다)
const edgeSpec = [
  // L0 시스템 맥락
  ['ext-customer', 'sys', 'call', 'HTTPS API'],
  ['ext-admin', 'sys', 'call', '운영 API'],
  ['sys', 'ext-pg', 'call', '결제 승인·취소'],
  ['sys', 'ext-courier', 'call', '배송 요청·추적'],
  ['sys', 'ext-msg', 'call', '알림 발송'],
  // L1 서비스
  ['ext-customer', 'svc-order', 'call', '주문·취소 API'],
  ['ext-admin', 'svc-order', 'call', '운영자 취소'],
  ['svc-order', 'svc-payment', 'call', '결제 승인·환불'],
  ['svc-order', 'svc-inventory', 'call', '재고 예약·복원'],
  ['svc-order', 'svc-point', 'event', 'order.canceled', A],
  ['svc-order', 'svc-notify', 'event', 'order.status-changed'],
  ['svc-order', 'svc-delivery', 'event', 'order.paid'],
  ['svc-payment', 'svc-point', 'call', '포인트 차감'],
  ['svc-payment', 'ext-pg', 'call', '승인·취소'],
  ['svc-delivery', 'ext-courier', 'call', '송장·추적'],
  ['svc-notify', 'ext-msg', 'call', '알림톡·SMS'],
  // L2 컴포넌트
  ['cmp-order-create', 'cmp-order-domain', 'data', '주문 저장'],
  ['cmp-order-create', 'cmp-order-integration', 'call', '결제 승인·재고 예약'],
  ['cmp-order-cancel', 'cmp-order-domain', 'data', '상태 변경'],
  ['cmp-order-cancel', 'cmp-order-integration', 'call', '환불·재고 복원·이벤트'],
  ['cmp-order-query', 'cmp-order-domain', 'data', '조회'],
  ['cmp-order-integration', 'cmp-pay-approve', 'call', '결제 승인'],
  ['cmp-order-integration', 'cmp-pay-refund', 'call', '환불'],
  ['cmp-order-integration', 'cmp-inv-reserve', 'call', '재고 예약'],
  ['cmp-order-integration', 'cmp-inv-restore', 'call', '재고 복원'],
  ['cmp-order-integration', 'cmp-point-refund', 'event', 'order.canceled', A],
  ['cmp-order-integration', 'cmp-noti-order', 'event', 'order.status-changed'],
  ['cmp-order-integration', 'cmp-dlv-request', 'event', 'order.paid'],
  ['cmp-pay-approve', 'cmp-point-use', 'call', '포인트 차감'],
  ['cmp-pay-approve', 'cmp-pay-ledger', 'data', '승인 기록'],
  ['cmp-pay-refund', 'cmp-pay-ledger', 'data', '환불 기록'],
  ['cmp-point-refund', 'cmp-point-use', 'data', '잔액 복원', A],
  ['cmp-point-earn', 'cmp-point-use', 'data', '잔액 적립'],
  ['cmp-noti-order', 'cmp-noti-send', 'call', '발송 요청'],
  ['cmp-dlv-track', 'cmp-dlv-request', 'data', '배송 상태'],
  // L3 클래스
  ['OrderController', 'OrderCreateService', 'call', 'createOrder()'],
  ['OrderCreateService', 'PriceCalculator', 'call', 'calculate()'],
  ['OrderCreateService', 'OrderRepository', 'data', 'save()'],
  ['OrderCreateService', 'PaymentClient', 'call', 'approve()'],
  ['OrderCreateService', 'InventoryClient', 'call', 'reserve()'],
  ['OrderCancelController', 'OrderService', 'call', 'cancelOrder()'],
  ['OrderService', 'CancelPolicy', 'call', 'canCancel()'],
  ['OrderService', 'Order', 'data', 'cancel()'],
  ['OrderService', 'OrderRepository', 'data', 'save()'],
  ['OrderService', 'PaymentClient', 'call', 'refund()'],
  ['OrderService', 'InventoryClient', 'call', 'restore()'],
  ['OrderService', 'OrderEventPublisher', 'call', 'publish()', A],
  ['OrderService', 'OrderCanceledEvent', 'depends', '생성', A],
  ['OrderQueryController', 'OrderQueryService', 'call', 'findOrders()'],
  ['OrderQueryService', 'OrderRepository', 'data', '조회'],
  ['PaymentClient', 'PaymentController', 'call', 'POST /payments'],
  ['PaymentClient', 'RefundController', 'call', 'POST /payments/{id}/refunds'],
  ['InventoryClient', 'StockReserveService', 'call', 'POST /stocks/reservations'],
  ['InventoryClient', 'RestoreController', 'call', 'POST /stocks/restore'],
  ['OrderEventPublisher', 'PointRefundHandler', 'event', 'order.canceled', A],
  ['OrderEventPublisher', 'OrderNotificationListener', 'event', 'order.status-changed'],
  ['OrderEventPublisher', 'DeliveryRequestHandler', 'event', 'order.paid'],
  ['PaymentController', 'PaymentApproveService', 'call', 'approve()'],
  ['PaymentApproveService', 'PgClient', 'call', 'authorize()'],
  ['PaymentApproveService', 'PointUseService', 'call', 'use()'],
  ['PaymentApproveService', 'PaymentLedger', 'data', 'record()'],
  ['RefundController', 'PaymentRefundService', 'call', 'refund()'],
  ['PaymentRefundService', 'PgClient', 'call', 'cancel()'],
  ['PaymentRefundService', 'PaymentLedger', 'data', 'record()'],
  ['PointRefundHandler', 'PointRefundService', 'call', 'refund()', A],
  ['PointRefundService', 'PointBalance', 'data', 'restore()', A],
  ['PointUseService', 'PointBalance', 'data', 'deduct()'],
  ['PointEarnService', 'EarnPolicy', 'call', 'rateOf()'],
  ['RestoreController', 'StockRestoreService', 'call', 'restore()'],
  ['StockReserveService', 'StockReservation', 'data', 'save()'],
  ['OrderNotificationListener', 'MessageTemplate', 'call', 'render()'],
  ['OrderNotificationListener', 'MessageSender', 'call', 'send()'],
  ['DeliveryRequestHandler', 'CourierClient', 'call', 'issueInvoice()'],
  ['TrackingWebhookController', 'DeliveryTrackingService', 'call', 'update()'],
];

// ── 배치 계산 ──────────────────────────────────────────────────────
const nodes = [];
const levelOf = new Map();
const idOfName = (n) => (/^(sys|ext-|svc-|cmp-)/.test(n) ? n : `cls-${n}`);

function compSize(c) {
  const slots = Math.max(c.slots ?? 0, c.classes.length);
  const rows = Math.max(1, Math.ceil(slots / 3));
  return { w: COMP_W, h: H2 + rows * CLASS_H + (rows - 1) * G3 + P2 };
}
function svcLayout(s) {
  const rows = [];
  s.components.forEach((c, i) => { const r = Math.floor(i / s.cols); (rows[r] ??= []).push(c); });
  const rowH = rows.map((r) => Math.max(...r.map((c) => compSize(c).h)));
  const w = 2 * P1 + s.cols * COMP_W + (s.cols - 1) * G2;
  const h = H1 + rowH.reduce((a, b) => a + b, 0) + (rows.length - 1) * G2 + P1;
  return { rows, rowH, w, h };
}

const L = Object.fromEntries(services.map((s) => [s.id, svcLayout(s)]));
// 플랫폼 안 배치: 1행 = 주문 | (결제 위, 포인트 아래), 2행 = 재고 | 알림 | 배송
const o = L['svc-order'], pay = L['svc-payment'], pt = L['svc-point'];
const inv = L['svc-inventory'], noti = L['svc-notify'], dlv = L['svc-delivery'];
const row2W = inv.w + noti.w + dlv.w + 2 * G1;
const row1W = o.w + G1 + Math.max(pay.w, pt.w);
const innerW = Math.max(row1W, row2W);
const row1H = Math.max(o.h, pay.h + G1 + pt.h);
const pos = {
  'svc-order': [P0, H0],
  'svc-payment': [P0 + innerW - pay.w, H0],
  'svc-point': [P0 + innerW - pt.w, H0 + pay.h + G1],
  'svc-inventory': [P0, H0 + row1H + G1],
  'svc-notify': [P0 + inv.w + G1, H0 + row1H + G1],
  'svc-delivery': [P0 + inv.w + noti.w + 2 * G1, H0 + row1H + G1],
};
const sysW = 2 * P0 + innerW;
const sysH = H0 + row1H + G1 + Math.max(inv.h, noti.h, dlv.h) + P0;

nodes.push({
  id: 'sys', type: 'group', x: 0, y: 0, width: sysW, height: sysH, label: '커머스 플랫폼',
  atlas: { kind: 'system', level: 0, summary: '주문·결제·포인트·재고·알림·배송 6개 서비스로 이루어진 커머스 백엔드 (Spring Boot)', wiki: 'wiki/platform.md' },
});
levelOf.set('sys', 0);

const EXT_W = 2000, EXT_H = 900;
const externals = [
  ['ext-customer', '고객 앱', '웹·iOS·Android 쇼핑 앱', -EXT_W - 700, H0],
  ['ext-admin', '운영자 콘솔', '주문 관리·CS 처리용 내부 웹', -EXT_W - 700, H0 + 1400],
  ['ext-pg', 'PG사 결제 API', '카드 승인·취소 (외부 결제대행)', sysW + 700, H0],
  ['ext-courier', '택배사 API', '송장 발급·배송 추적 웹훅', pos['svc-delivery'][0] + (dlv.w - EXT_W) / 2, sysH + 600],
  ['ext-msg', '메시지 발송 대행', '알림톡·SMS·푸시 발송', pos['svc-notify'][0] + (noti.w - EXT_W) / 2, sysH + 600],
];
for (const [id, label, summary, x, y] of externals) {
  nodes.push({ id, type: 'text', x: Math.round(x), y: Math.round(y), width: EXT_W, height: EXT_H, text: `**${label}**\n${summary}`,
    atlas: { kind: 'external', level: 0, summary } });
  levelOf.set(id, 0);
}

for (const s of services) {
  const [sx, sy] = pos[s.id];
  const lay = L[s.id];
  nodes.push({ id: s.id, type: 'group', x: sx, y: sy, width: lay.w, height: lay.h, label: s.label,
    atlas: { kind: 'service', level: 1, parent: 'sys', summary: s.summary, wiki: s.wiki, module: `${s.module}-service` } });
  levelOf.set(s.id, 1);
  let cy = sy + H1;
  lay.rows.forEach((row, ri) => {
    row.forEach((c, ci) => {
      const cx = sx + P1 + ci * (COMP_W + G2);
      const size = compSize(c);
      const atlas = { kind: 'component', level: 2, parent: s.id, summary: c.summary };
      if (c.wiki) atlas.wiki = c.wiki;
      if (c.introduced_by) atlas.introduced_by = c.introduced_by;
      nodes.push({ id: c.id, type: 'group', x: cx, y: cy, width: size.w, height: size.h, label: c.label, atlas });
      levelOf.set(c.id, 2);
      c.classes.forEach((k, ki) => {
        const kx = cx + P2 + (ki % 3) * (CLASS_W + G3);
        const ky = cy + H2 + Math.floor(ki / 3) * (CLASS_H + G3);
        const id = `cls-${k.name}`;
        const a = { kind: 'class', level: 3, parent: c.id, label: k.name, stereotype: k.stereotype, members: k.members };
        if (k.drift) a.drift = k.drift;
        if (k.introduced_by) a.introduced_by = k.introduced_by;
        const base = { id, x: kx, y: ky, width: CLASS_W, height: CLASS_H };
        if (k.nofile) nodes.push({ ...base, type: 'text', text: `**${k.name}**`, atlas: { ...a, code_status: 'stub' } });
        else nodes.push({ ...base, type: 'file', file: java(s.module, k.name), atlas: a });
        levelOf.set(id, 3);
      });
    });
    cy += lay.rowH[ri] + G2;
  });
}

const edges = edgeSpec.map(([f, t, kind, label, introduced_by], i) => {
  const from = idOfName(f), to = idOfName(t);
  if (!levelOf.has(from) || !levelOf.has(to)) throw new Error(`edge ${f} → ${t}: 노드 없음`);
  const level = Math.max(levelOf.get(from), levelOf.get(to));
  const atlas = { kind, level };
  if (introduced_by) atlas.introduced_by = introduced_by;
  return { id: `e${String(i + 1).padStart(3, '0')}`, fromNode: from, toNode: to, label, atlas };
});

const out = '{\n  "nodes": [\n' + nodes.map((n) => '    ' + JSON.stringify(n)).join(',\n') +
  '\n  ],\n  "edges": [\n' + edges.map((e) => '    ' + JSON.stringify(e)).join(',\n') + '\n  ]\n}\n';
const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.join(here, '..', 'sample', 'commerce', '.atlas', 'canvas', 'main.canvas');
writeFileSync(target, out);
console.log(`nodes ${nodes.length}, edges ${edges.length}, platform ${sysW}x${sysH} → ${path.relative(process.cwd(), target)}`);
