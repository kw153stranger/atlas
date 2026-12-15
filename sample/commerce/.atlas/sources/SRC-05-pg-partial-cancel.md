---
id: SRC-05
title: PG 연동 가이드 — 부분 취소 API
kind: doc
location: PG사 개발자 문서 › 결제 취소 › 부분 취소
nodes: [cmp-pay-refund]
added: 2026-08-02
---
- 승인 금액 안에서 여러 번 나눠 취소할 수 있다 (누적 취소 금액 ≤ 승인 금액).
- 부분 취소 요청마다 새 취소 승인번호가 발급된다.
- 같은 요청을 재시도할 때는 멱등 키(`cancelRequestId`)를 보내야 중복 취소를 막을 수 있다.
