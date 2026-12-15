// 캔버스 이동 API. 캔버스가 마운트되면 실제 구현을 채운다. 패널·검색·시나리오가 이걸로 카메라를 움직인다.
export interface NavApi {
  zoomTo(id: string, opts?: { duration?: number; select?: boolean; smooth?: boolean }): Promise<void>;
  fitIds(ids: string[], opts?: { duration?: number; padding?: number }): Promise<void>;
  home(duration?: number): Promise<void>;
  up(): Promise<void>;
  toLevel(level: number): Promise<void>;
  setZoom(z: number, duration?: number): Promise<void>;
  /** 벤치마크용: 애니메이션 없이 카메라를 바로 옮긴다 */
  getViewport(): { x: number; y: number; zoom: number };
  setViewport(vp: { x: number; y: number; zoom: number }): void;
  size(): { w: number; h: number };
  ready(): boolean;
}

const noop = async () => {};
export const nav: NavApi = {
  zoomTo: noop,
  fitIds: noop,
  home: noop,
  up: noop,
  toLevel: noop,
  setZoom: noop,
  getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
  setViewport: () => {},
  size: () => ({ w: 1200, h: 700 }),
  ready: () => false,
};

// 의미 줌(semantic zoom) 규칙 ─────────────────────────────────────
// 줌 값에 따라 지금 읽기 좋은 수준(band)을 정한다. L0 시스템 … L3 클래스.
export const BAND_MIN = [0, 0.108, 0.25, 0.71];
export const TITLE_FONT = [230, 150, 50, 16];
const TILE_FACTOR = [1, 1.8, 1.8, 1.35];
const CHAR_W = [2000, 1944, 872, 240];

export function bandOf(z: number): number {
  return z >= BAND_MIN[3] ? 3 : z >= BAND_MIN[2] ? 2 : z >= BAND_MIN[1] ? 1 : 0;
}

export type Detail = 'outer' | 'frame' | 'full' | 'tile' | 'block' | 'hide';

export function detailOf(level: number, band: number, z: number): Detail {
  if (level < band - 1) return 'outer';
  if (level === band - 1) return 'frame';
  if (level === band) return 'full';
  if (CHAR_W[level] * z < 36) return 'hide';
  if (TITLE_FONT[level] * TILE_FACTOR[level] * z < 9) return 'block';
  return 'tile';
}

/** 지금 수준(band) 노드의 요약·배지가 읽힐 만큼 큰가 (요약 글자가 화면에서 8px 이상).
 *  아니면 제목만 크게 보여 주고, 더 줌인하면 요약·배지가 나타난다. */
export function subOn(band: number, z: number): boolean {
  return band === 3 || TITLE_FONT[band] * 0.4 * z >= 8;
}

/** 너무 작아 'hide'가 된 수준(L1~L3) 표시: 예) '001' = 클래스만 숨김 */
export function cullKey(z: number): string {
  const b = bandOf(z);
  return [1, 2, 3].map((l) => (detailOf(l, b, z) === 'hide' ? '1' : '0')).join('');
}

export function lodKey(z: number): string {
  const b = bandOf(z);
  return [b, detailOf(0, b, z), detailOf(1, b, z), detailOf(2, b, z), detailOf(3, b, z), subOn(b, z) ? 'on' : 'off'].join('|');
}
