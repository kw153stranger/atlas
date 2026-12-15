---
id: feat-point-refund
title: 주문 취소 시 포인트 환불
steps: [cmp-order-cancel, cls-OrderService, cls-OrderEventPublisher, cls-PointRefundHandler, cls-PointRefundService, cls-PointBalance]
introduced_by: feat-point-refund
---
주문 취소 이벤트를 포인트 서비스가 구독해 사용 포인트를 복원한다 ([[ADR-0007]]).
