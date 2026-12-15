---
id: S-2026-10-16-point-refund
title: 포인트 환불 구현
date: 2026-10-16
agent: Claude Code (ACP)
nodes: [cmp-point-refund, cls-OrderService, cls-OrderEventPublisher]
tasks: [T-101, T-102, T-103]
decisions: [ADR-0007]
autonomy: approve
tokens_in: 38200
tokens_out: 9100
files:
  - order-service/src/main/java/com/shop/order/OrderCanceledEvent.java
  - order-service/src/main/java/com/shop/order/OrderService.java
  - order-service/src/main/java/com/shop/order/OrderEventPublisher.java
  - point-service/src/main/java/com/shop/point/PointRefundHandler.java
  - point-service/src/main/java/com/shop/point/PointRefundService.java
  - point-service/src/test/java/com/shop/point/PointRefundHandlerTest.java
result: 빌드·테스트 통과 (order-service 37/37, point-service 14/14)
introduced_by: feat-point-refund
---
## 요청

주문 취소 시 쓴 포인트를 환불하도록 구현해줘. ADR-0007과 가드레일을 지켜줘.

## 맥락 팩

- 노드: 포인트 환불, OrderService, OrderEventPublisher
- 결정: ADR-0007 (가드레일 2개)
- 일감: T-101, T-102, T-103

## 계획

1. `OrderCanceledEvent` 정의, `OrderEventPublisher.publish()` 추가
2. `OrderService.cancelOrder()` 끝에서 이벤트 발행
3. `PointRefundHandler`(구독)와 `PointRefundService`(잔액 복원)
4. `eventId` 기준 중복 처리 방지
5. 단위·통합 테스트

## 결과

- 파일 6개 변경, 테스트 51개 통과
- 남은 일: 통합 테스트 보강 ([[T-104]])
