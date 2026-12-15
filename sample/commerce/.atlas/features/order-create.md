---
id: feat-order-create
title: 주문 생성
steps: [ext-customer, svc-order, cmp-order-create, cls-OrderController, cls-OrderCreateService, cls-PriceCalculator, cls-InventoryClient, cls-StockReserveService, cls-PaymentClient, cls-PaymentController, cls-PaymentApproveService, cls-PgClient, cls-PointUseService]
---
주문서를 검증하고 가격을 계산한 뒤, 재고를 예약하고 결제를 승인받는다. 결제에 쓴 포인트는 결제 서비스가 차감한다.
