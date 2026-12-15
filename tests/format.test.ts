import { describe, expect, test } from 'vitest';
import { sampleAtlasFiles, sampleCode } from '../src/atlas/sample';
import { parseMd, stringifyMd, withMeta } from '../src/atlas/frontmatter';
import { buildIndex, decisionsFor, parseAtlas, serializeAtlas, serializeCanvas, tasksFor, wikiFor } from '../src/atlas/format';
import { rewind } from '../src/atlas/rewind';
import { buildContextPack, estimateTokens } from '../src/atlas/contextPack';
import { generateStress, STRESS_SIZES } from '../src/atlas/stress';
import { buildSearchItems, choseong, search } from '../src/lib/search';
import { findSymbolRange } from '../src/lib/code';
import { lineDiff, diffStat } from '../src/lib/diff';

const files = sampleAtlasFiles();
const code = sampleCode();

describe('예제 .atlas 읽기', () => {
  test('파일이 모두 묶였다', () => {
    expect(files['atlas.json']).toBeDefined();
    expect(files['canvas/main.canvas']).toBeDefined();
    expect(files['.gitignore']).toBe('atlas.db\n');
    expect(Object.keys(files).filter((f) => f.startsWith('tasks/'))).toHaveLength(11);
    expect(Object.keys(code)).toHaveLength(19);
  });

  test('마크다운 문서는 읽고 다시 써도 한 글자도 안 바뀐다', () => {
    for (const [path, text] of Object.entries(files)) {
      if (!path.endsWith('.md') || path === 'log.md') continue;
      expect(stringifyMd(parseMd(path, text)), path).toBe(text);
    }
  });

  test('캔버스 파일도 그대로 다시 쓴다', () => {
    const text = files['canvas/main.canvas'];
    expect(serializeCanvas(JSON.parse(text))).toBe(text);
  });

  test('저장 → 다시 읽기 → 저장 결과가 같다', () => {
    const p = parseAtlas(files);
    const out1 = serializeAtlas(p);
    const out2 = serializeAtlas(parseAtlas(out1));
    expect(out2).toEqual(out1);
    for (const [path, text] of Object.entries(files)) if (path !== 'index.md') expect(out1[path], path).toBe(text);
    expect(out1['index.md']).toContain('ADR-0007');
  });

  test('프런트매터를 고쳐도 목록 모양이 유지된다', () => {
    const doc = parseMd('decisions/x.md', files['decisions/0007-refund-by-event.md']);
    const next = stringifyMd(withMeta(doc, { status: 'superseded' }));
    expect(next).toContain('status: superseded');
    expect(next).toContain('guardrails:\n  - 주문 모듈은 포인트 모듈을 직접 참조하지 않는다');
    expect(next).toContain('nodes: [cmp-order-cancel, cmp-point-refund, svc-order, svc-point]');
  });
});

describe('색인', () => {
  const idx = buildIndex(parseAtlas(files));
  test('노드 계층', () => {
    expect(idx.nodes.size).toBe(67);
    expect(idx.nodes.get('sys')?.level).toBe(0);
    expect(idx.nodes.get('svc-order')?.parent).toBe('sys');
    expect(idx.nodes.get('cls-OrderService')?.parent).toBe('cmp-order-cancel');
    expect(idx.nodes.get('cls-OrderService')?.codePath).toMatch(/OrderService\.java$/);
    expect(idx.nodes.get('cls-PgClient')?.codeStatus).toBe('stub');
    expect(idx.children.get('cmp-order-cancel')).toHaveLength(4);
  });
  test('연결 수준', () => {
    const e = idx.edges.find((x) => x.from === 'ext-customer' && x.to === 'svc-order');
    expect(e?.level).toBe(1);
    expect(idx.edges.filter((x) => x.level === 3).length).toBeGreaterThan(30);
  });
  test('문서 연결', () => {
    expect(wikiFor(idx, 'cls-OrderService')?.path).toBe('wiki/order-cancel.md');
    expect(decisionsFor(idx, 'cls-OrderService').map((d) => d.id)).toEqual(['ADR-0003', 'ADR-0005', 'ADR-0007']);
    expect(tasksFor(idx, 'cls-OrderService', { withAncestors: true }).map((t) => t.id)).toContain('T-111');
    expect(idx.features.map((f) => f.id)).toEqual(['feat-order-cancel', 'feat-order-create', 'feat-point-refund']);
  });
  test('JSON Canvas만 있는 파일(atlas 확장 없음)도 포함 관계로 계층을 추론한다', () => {
    const plain = {
      'canvas/main.canvas': JSON.stringify({
        nodes: [
          { id: 'g', type: 'group', x: 0, y: 0, width: 1000, height: 800, label: 'API' },
          { id: 'g2', type: 'group', x: 50, y: 100, width: 500, height: 500, label: 'Auth' },
          { id: 't', type: 'text', x: 80, y: 200, width: 200, height: 100, text: '# Login\n로그인 처리' },
          { id: 'ext', type: 'text', x: 1200, y: 0, width: 200, height: 100, text: 'DB' },
        ],
        edges: [{ id: 'e', fromNode: 't', toNode: 'ext' }],
      }),
    };
    const i2 = buildIndex(parseAtlas(plain));
    expect(i2.nodes.get('t')?.parent).toBe('g2');
    expect(i2.nodes.get('t')?.kind).toBe('class');
    expect(i2.nodes.get('t')?.label).toBe('Login');
    expect(i2.nodes.get('g2')?.kind).toBe('component');
    expect(i2.nodes.get('ext')?.kind).toBe('external');
  });
});

describe('시나리오 A 되감기', () => {
  test('포인트 환불로 생긴 항목만 빠진다', () => {
    const p = parseAtlas(files);
    const r = rewind(p, code, 'feat-point-refund');
    const idx = buildIndex(r.project);
    expect(idx.nodes.has('cmp-point-refund')).toBe(false);
    expect(idx.nodes.has('cls-PointRefundHandler')).toBe(false);
    expect(idx.nodes.has('cls-OrderCanceledEvent')).toBe(false);
    expect(idx.nodes.get('cls-OrderService')?.members.map((m) => m.name)).not.toContain('publishCanceled');
    expect(idx.decisions.map((d) => d.id)).toEqual(['ADR-0003', 'ADR-0005']);
    expect(idx.tasks.some((t) => t.id === 'T-101')).toBe(false);
    expect(r.project.docs['wiki/order-cancel.md'].body).not.toContain('포인트 환불');
    expect(r.project.other['log.md']).not.toContain('ADR-0007');
    expect(Object.keys(r.bundle.code).sort()).toHaveLength(3);
    expect(r.code['order-service/src/main/java/com/shop/order/OrderService.java']).not.toContain('publishCanceled');
    expect(r.code['order-service/src/main/java/com/shop/order/OrderService.java']).toContain('cancelOrder');
    expect(r.bundle.edges.length).toBeGreaterThanOrEqual(8);
  });
});

describe('맥락 팩', () => {
  const idx = buildIndex(parseAtlas(files));
  test('OrderService 맥락 팩에 결정·가드레일·일감·코드가 들어간다', () => {
    const pack = buildContextPack(idx, ['cls-OrderService']);
    expect(pack.markdown).toContain('ADR-0007');
    expect(pack.markdown).toContain('주문 모듈은 포인트 모듈을 직접 참조하지 않는다');
    expect(pack.markdown).toContain('T-111');
    expect(pack.files).toContain('order-service/src/main/java/com/shop/order/OrderService.java');
    expect(pack.counts.links).toBeGreaterThan(3);
    expect(pack.tokens).toBeGreaterThan(300);
    expect(pack.tokens).toBeLessThan(6000);
  });
  test('토큰 추정', () => {
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('가나다')).toBe(2);
  });
});

describe('검색·코드·diff', () => {
  const idx = buildIndex(parseAtlas(files));
  const items = buildSearchItems(idx);
  test('초성 검색', () => {
    expect(choseong('주문 취소')).toBe('ㅈㅁ ㅊㅅ');
    expect(search(items, 'ㅈㅁㅊㅅ')[0].title).toBe('주문 취소');
  });
  test('멤버 이름으로 찾기', () => {
    expect(search(items, 'cancelOrder').some((i) => i.id === 'cls-OrderService')).toBe(true);
  });
  test('메서드 범위', () => {
    const lines = code['order-service/src/main/java/com/shop/order/OrderService.java'].split('\n');
    const r = findSymbolRange(lines, 'requestRefund')!;
    expect(lines[r.start]).toContain('void requestRefund');
    expect(lines[r.end].trim()).toBe('}');
    const c = findSymbolRange(lines, 'cancelOrder')!;
    expect(lines[c.start]).toContain('@Transactional');
  });
  test('diff', () => {
    const d = lineDiff('a\nb\nc', 'a\nB\nc\nd');
    expect(diffStat(d)).toEqual({ add: 2, del: 1 });
  });
});

describe('성능 실험 데이터', () => {
  test.each(STRESS_SIZES)('%i개 목표', (n) => {
    const p = generateStress(n);
    const idx = buildIndex(p);
    expect(idx.nodes.size).toBeGreaterThan(n * 0.85);
    expect(idx.nodes.size).toBeLessThan(n * 1.2);
    expect(idx.edges.length).toBeGreaterThan(n);
  });
});
