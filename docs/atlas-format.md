# .atlas 폴더 형식 (atlas/0.1 초안)

Atlas는 설계와 개발 지식을 **저장소 안의 평범한 파일**로 둡니다. 사람이 읽고, Git으로 리뷰하고, 다른 도구로도 열 수 있어야 하기 때문입니다.
이 문서는 프로토타입이 실제로 읽고 쓰는 형식을 정리한 것입니다. 예제는 `sample/commerce/.atlas/`에 있습니다.

## 폴더 구조

```
.atlas/
├─ atlas.json            프로젝트 정보 (이름, 스택, 에이전트 설정)
├─ canvas/main.canvas    지도: 노드와 연결 (JSON Canvas 1.0 + atlas 확장)
├─ wiki/*.md             노드별 위키 (사람이 쓰고 에이전트가 고침)
├─ decisions/*.md        결정 기록 (ADR) + 가드레일
├─ tasks/T-*.md          일감
├─ sessions/*.md         AI 작업 기록 (지시, 맥락 팩, 바꾼 파일, 결과, 비용)
├─ sources/SRC-*.md      자료 (기획서·회의록·슬랙 스레드의 요약과 원본 위치)
├─ features/*.md         기능 흐름 (노드 순서)
├─ log.md                작업 로그 (시간순 한 줄 기록)
└─ .gitignore            atlas.db (검색 색인, 언제든 다시 만듦)
```

원칙

- **한 사실은 한 파일에.** 노드의 위키·결정·일감·작업 기록은 서로 `nodes` 필드로 연결하고 내용을 복사하지 않습니다.
- **지도는 한 줄에 노드·연결 하나.** `main.canvas`는 노드 하나, 연결 하나를 한 줄에 써서 Git diff와 병합 충돌이 줄 단위로 보이게 합니다.
- **색인은 저장하지 않습니다.** 검색 색인(`atlas.db`)은 파일에서 다시 만들 수 있으므로 커밋하지 않습니다.
- **원본은 위치만.** 자료(`sources/`)에는 요약과 원본 위치만 남기고, 원본 파일은 사내 위키·드라이브에 둡니다.

## atlas.json

```json
{
  "format": "atlas/0.1",
  "name": "커머스 플랫폼",
  "description": "주문·결제·포인트 Spring 백엔드 예제",
  "repository": "commerce-backend",
  "stack": ["Java 21", "Spring Boot 3", "Kafka", "MySQL"],
  "canvas": "canvas/main.canvas",
  "agent": { "protocol": "acp", "name": "Claude Code", "autonomy": "approve" },
  "lenses": ["feature", "task", "ai", "drift"]
}
```

`agent.autonomy`는 `suggest`(제안만), `approve`(승인 후 실행, 기본), `auto`(범위 안에서 자율) 중 하나입니다.

## canvas/main.canvas

[JSON Canvas 1.0](https://jsoncanvas.org) 파일에 `atlas` 확장 필드를 더한 것입니다. Obsidian 같은 JSON Canvas 도구로 열면 확장 필드는 무시되고 상자와 선으로 보입니다.

### 노드

| 필드 | 뜻 |
| --- | --- |
| `id`, `type`, `x`, `y`, `width`, `height` | JSON Canvas 기본 필드. 시스템·서비스·컴포넌트는 `group`, 코드와 연결된 클래스는 `file`, 외부 시스템은 `text` |
| `file` | 클래스가 연결된 소스 파일 경로 (저장소 루트 기준) |
| `atlas.kind` | `system` · `service` · `component` · `class` · `external` |
| `atlas.level` | 의미 줌 수준. 0 시스템, 1 서비스·모듈, 2 컴포넌트·기능, 3 클래스. 코드(L4)는 `file`로 들어갑니다 |
| `atlas.parent` | 상위 노드 id. 없으면 좌표로 포함 관계를 찾습니다 |
| `atlas.summary` | 한 줄 설명 (지도와 맥락 팩에 쓰임) |
| `atlas.wiki` | 위키 파일 경로 (`wiki/order-cancel.md`) |
| `atlas.stereotype`, `atlas.members` | 클래스의 역할(`service`, `domain` …)과 멤버 시그니처 |
| `atlas.code_status` | 코드가 아직 없을 때: `design`(설계만 있음), `stub`(빈 껍데기) |
| `atlas.drift` | 설계와 코드가 다른 점. 드리프트 렌즈와 맥락 팩에 경고로 나옵니다 |

```json
{"id":"cls-OrderService","type":"file","x":1438,"y":1230,"width":240,"height":156,
 "file":"order-service/src/main/java/com/shop/order/OrderService.java",
 "atlas":{"kind":"class","level":3,"parent":"cmp-order-cancel","label":"OrderService","stereotype":"service",
          "members":["cancelOrder(orderId, reason)","validateCancelable(order)","requestRefund(order)","publishCanceled(order)"]}}
```

### 연결

| 필드 | 뜻 |
| --- | --- |
| `id`, `fromNode`, `toNode`, `label` | JSON Canvas 기본 필드 |
| `atlas.kind` | `call`(호출, 실선) · `event`(이벤트, 긴 점선) · `data`(데이터, 점선) · `depends`(의존, 짧은 점선) |
| `atlas.level` | 이 연결이 보이는 수준. 지도는 지금 수준의 연결만 그립니다 |

```json
{"id":"e010","fromNode":"svc-order","toNode":"svc-point","label":"order.canceled","atlas":{"kind":"event","level":1}}
```

## 마크다운 문서

모든 문서는 YAML 머리말(frontmatter) + 본문입니다. 본문 안의 `[[ADR-0007]]`, `[[T-120]]`, `[[SRC-02]]`, `[[주문 취소]]` 같은 위키 링크는 문서나 노드로 이어집니다.

### wiki/*.md

```yaml
---
title: 주문 취소
nodes: [cmp-order-cancel]
---
```

### decisions/*.md (결정 기록)

| 필드 | 뜻 |
| --- | --- |
| `id`, `title`, `date` | `ADR-0007` 형식 |
| `status` | `proposed` · `accepted` · `superseded` |
| `nodes` | 이 결정이 걸린 노드 |
| `guardrails` | 에이전트가 이 노드에서 일할 때 지켜야 할 규칙. 맥락 팩에 그대로 들어갑니다 |
| `sources` | 근거 자료 id |

### tasks/T-*.md (일감)

| 필드 | 뜻 |
| --- | --- |
| `id`, `title`, `assignee`, `created` | |
| `status` | `todo` · `doing` · `done` · `blocked` |
| `node` | 일감이 걸린 노드 하나 |
| `blocked_by` | 막힌 이유 (상태가 `blocked`일 때) |

실제 제품에서는 Jira·Linear 같은 이슈 트래커와 동기화하고, 이 파일은 노드와의 연결만 책임집니다.

### sessions/*.md (AI 작업 기록)

| 필드 | 뜻 |
| --- | --- |
| `id`, `title`, `date`, `agent` | |
| `nodes`, `tasks`, `decisions` | 이 작업이 다룬 노드·일감·결정 |
| `autonomy` | 작업 당시 자율 수준 |
| `tokens_in`, `tokens_out` | 사용량 (비용 추정에 씀) |
| `files` | 바꾼 파일 |
| `result` | 빌드·테스트 결과 한 줄 |

본문에는 요청, 맥락 팩 요약, 계획, 결과를 남깁니다. "이 코드는 왜 이렇게 되었나"를 노드에서 바로 찾게 하는 것이 목적입니다.

### sources/SRC-*.md (자료)

| 필드 | 뜻 |
| --- | --- |
| `id`, `title`, `added` | |
| `kind` | `doc` · `meeting` · `chat` · `link` 등 |
| `location` | 원본 위치 (사내 위키 경로, 슬랙 채널 등) |
| `nodes` | 붙은 노드 |

### features/*.md (기능 흐름)

```yaml
---
id: feat-point-refund
title: 주문 취소 시 포인트 환불
steps: [cmp-order-cancel, cls-OrderService, cls-OrderEventPublisher, cls-PointRefundHandler, cls-PointRefundService, cls-PointBalance]
---
```

기능 렌즈를 켜면 `steps` 순서대로 번호가 붙고, 둘러보기가 이 순서로 줌을 옮깁니다.

### log.md

`- 2026-10-15 · 결정 · ADR-0007 포인트 환불은 주문 취소 이벤트로 처리` 처럼 한 줄씩 덧붙입니다. 에이전트 작업이 승인되면 자동으로 한 줄이 추가됩니다.

## 맥락 팩 (get_node_context)

에이전트에게 지시하면 선택한 노드의 맥락 팩이 함께 갑니다. 파일 전체가 아니라 다음을 요약해 토큰을 아낍니다.

1. 노드 명세: 경로, 역할, 멤버, 위키 발췌
2. 경계를 넘는 연결: 이 노드 밖으로 나가고 들어오는 호출·이벤트
3. 결정과 가드레일
4. 열린 일감
5. 최근 AI 작업 기록
6. 코드 파일 위치와 드리프트 경고

실제 제품에서는 Atlas MCP 서버가 `get_node_context`, `search_wiki`, `list_tasks`, `update_task`, `record_decision`, `link_code` 도구로 이 내용을 돌려줍니다.

## 프로토타입에서만 쓰는 표시

시나리오 A("포인트 환불이 생기기 전")를 만들려고, 예제 파일에는 `introduced_by: feat-point-refund` 필드와 다음 표시가 들어 있습니다. 이 표시가 붙은 항목을 걷어내면 기능 이전 상태가 됩니다. 제품 형식에는 들어가지 않습니다.

- 마크다운: `<!-- atlas:begin feat-point-refund -->` … `<!-- atlas:end -->`
- 코드: `// @atlas-begin feat-point-refund` … `// @atlas-end`, 파일 전체는 `// @atlas-file feat-point-refund`
