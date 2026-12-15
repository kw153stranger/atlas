---
title: 포인트 환불
nodes: [cmp-point-refund]
introduced_by: feat-point-refund
---
# 포인트 환불

주문 취소 이벤트(`order.canceled`)를 구독해, 그 주문에 쓴 포인트를 사용자 잔액으로 되돌린다.

## 규칙

- 같은 `eventId`는 한 번만 처리한다 (`processed_event` 테이블).
- 사용 포인트가 0이면 아무것도 하지 않는다.
- 환불 내역은 포인트 이력(`point_history`)에 `REFUND`로 남긴다.

## 실패 처리

- 처리 중 예외가 나면 Kafka가 3번 재시도한 뒤 DLQ(`order.canceled.dlq`)로 보낸다.
- DLQ 건은 운영 배치가 하루 한 번 다시 처리한다.
