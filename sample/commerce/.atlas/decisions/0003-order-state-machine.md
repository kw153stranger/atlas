---
id: ADR-0003
title: 주문 상태는 상태 머신으로 관리한다
status: accepted
date: 2026-06-10
nodes: [cmp-order-domain, svc-order]
guardrails:
  - 주문 상태 변경은 Order.changeStatus()로만 한다
---
## 배경

주문 상태를 여러 서비스 클래스에서 직접 바꾸다 보니 `SHIPPED → PAID` 같은 잘못된 전이가 운영에서 두 번 발생했다.

## 결정

허용된 전이만 정의한 상태 머신(`OrderStatus.canMoveTo`)을 두고, 상태 변경은 `Order.changeStatus()` 한 곳에서만 한다.

## 결과

- 잘못된 전이는 예외로 막힌다.
- 새 상태를 추가할 때는 전이 표를 먼저 고친다.
