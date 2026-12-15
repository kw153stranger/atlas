---
id: SRC-04
title: "슬랙 #order-dev 스레드 — 포인트 이중 지급 우려"
kind: chat
location: "슬랙 #order-dev (2026-10-13)"
nodes: [cmp-point-refund]
added: 2026-10-14
introduced_by: feat-point-refund
---
- Kafka는 최소 한 번 전달이라 같은 취소 이벤트가 두 번 올 수 있다는 지적.
- 이중 지급되면 회수가 어렵다 → eventId로 처리 여부를 저장하자는 의견에 합의.
