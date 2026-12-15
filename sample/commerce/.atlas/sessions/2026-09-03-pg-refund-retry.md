---
id: S-2026-09-03-pg-refund-retry
title: PG 환불 재시도 조사
date: 2026-09-03
agent: Claude Code (ACP)
nodes: [cls-PaymentRefundService]
tasks: [T-120]
autonomy: suggest
tokens_in: 12400
tokens_out: 1900
result: 재시도 한도는 PG사 확인이 필요해 일감을 막힘으로 둠
---
## 요청

PG 환불이 실패했을 때 지금 코드가 어떻게 재시도하는지 설명하고, 개선안을 제안해줘.

## 결과

- `retryFailed()`가 1분마다 실패 건 전체를 다시 시도한다. 횟수 제한이 없다.
- PG사마다 같은 거래 취소 재시도 한도가 있어, 한도를 확인한 뒤 지수 백오프를 넣자고 제안했다.
- 코드는 바꾸지 않았다 (제안 모드).
