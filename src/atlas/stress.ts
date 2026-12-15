// 성능 실험용 지도 생성기. 예제와 같은 크기 규칙(클래스 240×156)으로 서비스 → 컴포넌트 → 클래스를 만든다.
import type { AtlasProject, CanvasEdge, CanvasNode, EdgeKind } from './types';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DOMAINS = ['Order', 'Payment', 'Point', 'Stock', 'Coupon', 'Member', 'Review', 'Search', 'Cart', 'Delivery', 'Settlement', 'Catalog', 'Price', 'Notify', 'Auth', 'Report', 'Batch', 'Gateway', 'Admin', 'Ad', 'Chat', 'Event', 'Media', 'Store'];
const SUFFIX = ['Controller', 'Service', 'Repository', 'Client', 'Handler', 'Policy', 'Validator', 'Mapper', 'Event', 'Scheduler', 'Facade', 'Reader'];
const STEREO: Record<string, string> = { Controller: 'controller', Service: 'service', Repository: 'repository', Client: 'client', Handler: 'handler', Policy: 'domain', Validator: 'domain', Mapper: 'domain', Event: 'event', Scheduler: 'service', Facade: 'service', Reader: 'repository' };
const METHODS = ['handle()', 'validate(input)', 'save(entity)', 'find(id)', 'apply(rule)', 'publish(event)', 'calculate()', 'sync()'];
const KR = ['주문', '결제', '포인트', '재고', '쿠폰', '회원', '리뷰', '검색', '장바구니', '배송', '정산', '카탈로그', '가격', '알림', '인증', '리포트', '배치', '게이트웨이', '관리', '광고', '채팅', '이벤트', '미디어', '상점'];
const KR_CMP = ['생성', '조회', '변경', '취소', '정책', '연동', '집계', '동기화', '검증', '이력', '설정', '알림'];

export const STRESS_SIZES = [500, 2000, 5000, 10000] as const;

export function shapeFor(target: number) {
  // target ≈ S + S·C + S·C·K
  const K = target >= 8000 ? 24 : target >= 4000 ? 19 : target >= 1500 ? 13 : 9;
  const SC = Math.max(4, Math.round(target / (K + 1)));
  const S = Math.max(2, Math.round(Math.sqrt(SC / 1.2)));
  const C = Math.max(2, Math.round(SC / S));
  return { S, C, K };
}

export function generateStress(target: number, seed = 7): AtlasProject {
  const r = rng(seed);
  const { S, C, K } = shapeFor(target);
  const CLASS_W = 240, CLASS_H = 156, G3 = 36, P2 = 40, H2 = 170, H1 = 440, P1 = 70, G2 = 60, H0 = 620, P0 = 120, G1 = 160;
  const kc = Math.ceil(Math.sqrt(K * 1.3));
  const kr = Math.ceil(K / kc);
  const compW = 2 * P2 + kc * CLASS_W + (kc - 1) * G3;
  const compH = H2 + kr * CLASS_H + (kr - 1) * G3 + P2;
  const cc = Math.ceil(Math.sqrt(C * 1.4));
  const cr = Math.ceil(C / cc);
  const svcW = 2 * P1 + cc * compW + (cc - 1) * G2;
  const svcH = H1 + cr * compH + (cr - 1) * G2 + P1;
  const sc = Math.ceil(Math.sqrt(S * 1.6));
  const sr = Math.ceil(S / sc);
  const sysW = 2 * P0 + sc * svcW + (sc - 1) * G1;
  const sysH = H0 + sr * svcH + (sr - 1) * G1 + P0;

  const nodes: CanvasNode[] = [];
  const edges: CanvasEdge[] = [];
  const classIds: string[][][] = [];
  const compIds: string[][] = [];
  nodes.push({ id: 'sys', type: 'group', x: 0, y: 0, width: sysW, height: sysH, label: `실험 지도 (${target.toLocaleString()}개 목표)`, atlas: { kind: 'system', level: 0, summary: `서비스 ${S} × 컴포넌트 ${C} × 클래스 ${K}` } });
  for (let s = 0; s < S; s++) {
    const sx = P0 + (s % sc) * (svcW + G1);
    const sy = H0 + Math.floor(s / sc) * (svcH + G1);
    const sid = `s${s}`;
    const dom = DOMAINS[s % DOMAINS.length];
    nodes.push({ id: sid, type: 'group', x: sx, y: sy, width: svcW, height: svcH, label: `${KR[s % KR.length]} 서비스 ${s + 1}`, atlas: { kind: 'service', level: 1, parent: 'sys', summary: `${dom} 도메인 실험 서비스` } });
    classIds.push([]);
    compIds.push([]);
    for (let c = 0; c < C; c++) {
      const cx = sx + P1 + (c % cc) * (compW + G2);
      const cy = sy + H1 + Math.floor(c / cc) * (compH + G2);
      const cid = `s${s}c${c}`;
      compIds[s].push(cid);
      nodes.push({ id: cid, type: 'group', x: cx, y: cy, width: compW, height: compH, label: `${KR[s % KR.length]} ${KR_CMP[c % KR_CMP.length]} ${c + 1}`, atlas: { kind: 'component', level: 2, parent: sid, summary: `클래스 ${K}개` } });
      classIds[s].push([]);
      for (let k = 0; k < K; k++) {
        const id = `s${s}c${c}k${k}`;
        const suf = SUFFIX[(k + c) % SUFFIX.length];
        const name = `${dom}${KR_CMP.length > c ? '' : ''}${suf}${c}_${k}`;
        const members = [0, 1, 2].map((i) => METHODS[(k + i * 3 + c) % METHODS.length]);
        nodes.push({
          id,
          type: 'text',
          x: cx + P2 + (k % kc) * (CLASS_W + G3),
          y: cy + H2 + Math.floor(k / kc) * (CLASS_H + G3),
          width: CLASS_W,
          height: CLASS_H,
          text: `**${name}**`,
          atlas: { kind: 'class', level: 3, parent: cid, label: name, stereotype: STEREO[suf], members, code_status: 'stub' },
        });
        classIds[s][c].push(id);
      }
    }
  }
  let e = 0;
  const add = (from: string, to: string, kind: EdgeKind, level: number, label = '') =>
    edges.push({ id: `x${e++}`, fromNode: from, toNode: to, label, atlas: { kind, level } });
  const pick = <T,>(arr: T[]) => arr[Math.floor(r() * arr.length)];
  for (let s = 0; s < S; s++) {
    for (let t = 0; t < 2 && S > 1; t++) {
      let o = Math.floor(r() * S);
      if (o === s) o = (o + 1) % S;
      add(`s${s}`, `s${o}`, t === 0 ? 'call' : 'event', 1, t === 0 ? 'REST' : 'event');
    }
    for (let c = 0; c < C; c++) {
      const cid = compIds[s][c];
      if (C > 1) {
        let o = Math.floor(r() * C);
        if (o === c) o = (o + 1) % C;
        add(cid, compIds[s][o], 'call', 2, '호출');
      }
      if (S > 1 && r() < 0.35) add(cid, pick(compIds[(s + 1 + Math.floor(r() * (S - 1))) % S]), 'event', 2, '이벤트');
      const ks = classIds[s][c];
      for (let k = 0; k < ks.length - 1; k++) add(ks[k], ks[k + 1], k % 4 === 3 ? 'data' : 'call', 3);
      for (let k = 0; k < ks.length; k += 3) add(ks[k], pick(ks), 'depends', 3);
      if (C > 1) add(pick(ks), pick(classIds[s][(c + 1) % C]), 'call', 3);
    }
  }
  const meta = { format: 'atlas/0.1', name: `성능 실험 ${target.toLocaleString()}`, canvas: 'canvas/main.canvas' };
  return {
    meta,
    metaRaw: JSON.stringify(meta, null, 2) + '\n',
    canvasPath: 'canvas/main.canvas',
    canvas: { nodes: nodes.filter((n, i) => i === 0 || n.id !== 'sys'), edges: edges.filter((x) => x.fromNode !== x.toNode) },
    docs: {},
    other: {},
  };
}
