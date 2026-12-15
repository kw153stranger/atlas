// 작은 이벤트 버스: 과제 모드·시나리오 안내가 "사용자가 무엇을 했는지" 듣는다.
type Handler = (type: string, payload: Record<string, unknown>) => void;
const handlers = new Set<Handler>();

export function emit(type: string, payload: Record<string, unknown> = {}) {
  for (const h of handlers) {
    try {
      h(type, payload);
    } catch (e) {
      console.error(e);
    }
  }
}

export function listen(h: Handler): () => void {
  handlers.add(h);
  return () => handlers.delete(h);
}
