---
id: S-2026-11-02-cancel-policy
title: 취소 정책 설명 요청
date: 2026-11-02
agent: Claude Code (ACP)
nodes: [cls-CancelPolicy]
tasks: [T-110]
autonomy: suggest
tokens_in: 9800
tokens_out: 1400
result: 설계와 코드의 취소 가능 상태가 달라 드리프트로 표시
---
## 요청

`CancelPolicy`가 언제 취소를 허용하는지 설명해줘.

## 결과

- 코드는 `CREATED`, `PAID`, `PREPARING`에서 취소를 허용하고, `PREPARING`이면 수수료 3,000원을 뗀다.
- 위키(주문 취소)는 `PAID`까지만 허용한다고 적혀 있다.
- 지도에 드리프트로 표시하고, 정책을 정하는 일감 [[T-110]]을 만들었다.
