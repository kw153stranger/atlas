---
title: 주문 서비스
nodes: [svc-order]
---
# 주문 서비스

주문의 생성부터 취소까지 상태를 책임진다. 결제와 재고는 동기로 호출하고, 다른 서비스에는 이벤트로 알린다.

## 컴포넌트

- **주문 생성**: 주문서 검증 → 가격 계산 → 재고 예약 → 결제 승인
- **주문 취소**: 취소 가능 여부 확인 → 결제 환불 → 재고 복원 → 상태 변경 ([[cmp-order-cancel|주문 취소 위키]])
- **주문 조회**: 목록·상세 조회 (읽기 모델)
- **주문 도메인**: `Order`, `OrderLine`, 상태 머신 ([[ADR-0003]])
- **외부 연동**: `PaymentClient`, `InventoryClient`, `OrderEventPublisher`

## 주문 상태

`CREATED → PAID → PREPARING → SHIPPED → DELIVERED`, 그리고 `CANCELED`.
상태 변경은 `Order.changeStatus()`로만 한다.

## 발행하는 이벤트

| 토픽 | 언제 | 구독 |
|---|---|---|
| order.paid | 결제 완료 | 배송 |
| order.status-changed | 상태가 바뀔 때 | 알림 |
| order.canceled | 주문 취소 | 포인트 |
