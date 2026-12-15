---
id: feat-order-cancel
title: 주문 취소
steps: [ext-customer, svc-order, cmp-order-cancel, cls-OrderCancelController, cls-OrderService, cls-CancelPolicy, cls-PaymentClient, cls-RefundController, cls-PaymentRefundService, cls-InventoryClient, cls-RestoreController, cls-StockRestoreService, cls-OrderEventPublisher, cls-PointRefundHandler, cls-PointRefundService]
---
고객이 취소를 요청하면 주문 서비스가 취소 가능 여부를 확인하고, 결제 환불(동기)과 재고 복원을 요청한 뒤, 취소 이벤트로 포인트를 환불한다.
