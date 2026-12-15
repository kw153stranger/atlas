// 성능 실험실 (기술 검증): 큰 지도를 만들어 기획서의 성능 목표와 비교한다.
// 측정값은 이 브라우저·이 기기 기준이다. 테스터마다 자기 기기에서 돌린다.
import { useState } from 'react';
import { buildContextPack } from '../atlas/contextPack';
import { buildIndex, parseAtlas, serializeAtlas } from '../atlas/format';
import { generateStress, STRESS_SIZES } from '../atlas/stress';
import { nav } from '../canvas/nav';
import { buildSearchItems, search } from '../lib/search';
import { getIndex, loadProject, loadSample, metrics, select, useApp } from '../state/store';
import { copyText } from './common';
import { useFloat } from './float';

const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
const frames = async (n: number) => {
  for (let i = 0; i < n; i++) await frame();
};
const pct = (arr: number[], p: number) => {
  if (!arr.length) return NaN;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
};
const mean = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : NaN);
const r1 = (v: number) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);

interface Bench {
  at: string;
  dataset: string;
  nodes: number;
  edges: number;
  options: { onlyVisible: boolean; lod: boolean; cull: boolean; edges: boolean };
  load?: { generateMs: number; firstPaintMs: number };
  pan: { fps: number; p95: number; longFrames: number; frames: number };
  transition: { avgMs: number; fps: number };
  inspector: { medianMs: number; p95Ms: number; samples: number };
  search: { maxMs: number; medianMs: number; items: number };
  pack: { ms: number; tokens: number; node: string };
  file: { bytes: number; canvasBytes: number; files: number; serializeMs: number; parseMs: number; indexMs: number };
  env: { dpr: number; cores: number | null; viewport: string };
}

let lastLoad: Bench['load'] | undefined;

async function measureFrames(ms: number, step: (t: number) => void) {
  const dts: number[] = [];
  const start = performance.now();
  let last = start;
  for (;;) {
    const now = await frame();
    dts.push(now - last);
    last = now;
    const t = (now - start) / ms;
    if (t >= 1) break;
    step(t);
  }
  return dts.slice(1);
}

async function runBench(onStep: (s: string) => void): Promise<Bench> {
  const st = useApp.getState();
  const idx = getIndex();
  const { w, h } = nav.size();

  // 1) 줌·이동: 전체 → 12배 확대(모든 수준 통과) → 옆으로 이동 → 다시 전체
  onStep('줌·이동 프레임 측정 중…');
  await nav.home(0);
  await frames(3);
  const vp0 = nav.getViewport();
  const z0 = vp0.zoom;
  const cx = (w / 2 - vp0.x) / z0;
  const cy = (h / 2 - vp0.y) / z0;
  const worldW = w / z0;
  const set = (z: number, wx: number, wy: number) => nav.setViewport({ x: w / 2 - wx * z, y: h / 2 - wy * z, zoom: z });
  const dts = [
    ...(await measureFrames(2400, (t) => set(z0 * Math.pow(12, t), cx, cy))),
    ...(await measureFrames(2200, (t) => set(z0 * 12, cx + (t - 0.5) * worldW * 0.6, cy + Math.sin(t * Math.PI * 2) * worldW * 0.08))),
    ...(await measureFrames(1800, (t) => set(z0 * Math.pow(12, 1 - t), cx, cy))),
  ];
  const pan = { fps: r1(1000 / mean(dts))!, p95: r1(pct(dts, 0.95))!, longFrames: dts.filter((d) => d > 25).length, frames: dts.length };

  // 2) 줌 전환 (애니메이션 이동) 5회
  onStep('줌 전환 측정 중…');
  const targets = [...idx.nodes.values()].filter((n) => n.kind !== 'external');
  const pick = [1, 2, 3, 2, 1].map((lv) => targets.find((n, i) => n.level === lv && i % 7 === 3) ?? targets[0]).filter(Boolean);
  const tms: number[] = [];
  const tdts: number[] = [];
  for (const n of pick) {
    const t0 = performance.now();
    let last = t0;
    let alive = true;
    const loop = async () => {
      while (alive) {
        const now = await frame();
        tdts.push(now - last);
        last = now;
      }
    };
    void loop();
    await nav.zoomTo(n.id, { duration: 320 });
    alive = false;
    tms.push(performance.now() - t0);
    await frames(2);
  }
  const transition = { avgMs: r1(mean(tms))!, fps: r1(1000 / mean(tdts.slice(1)))! };

  // 3) 선택 → 인스펙터
  onStep('선택 → 인스펙터 측정 중…');
  const before = metrics.selectSamples.length;
  const sel = targets.filter((_, i) => i % Math.max(1, Math.floor(targets.length / 16)) === 0).slice(0, 16);
  for (const n of sel) {
    select([n.id]);
    await frames(3);
  }
  const samples = metrics.selectSamples.slice(before);
  const inspector = { medianMs: r1(pct(samples, 0.5))!, p95Ms: r1(pct(samples, 0.95))!, samples: samples.length };

  // 4) ⌘K 검색 (결과 계산 시간)
  onStep('검색 측정 중…');
  const items = buildSearchItems(idx);
  const qs = ['주문', 'ㅈㅁ', 'refund', 'Service', 'T-1', '취소 정책', 'zzz'];
  const sms: number[] = [];
  for (let k = 0; k < 3; k++)
    for (const q of qs) {
      const t0 = performance.now();
      search(items, q, 40);
      sms.push(performance.now() - t0);
    }
  const searchRes = { maxMs: r1(Math.max(...sms))!, medianMs: r1(pct(sms, 0.5))!, items: items.length };

  // 5) 맥락 팩: 가장 큰 서비스 노드
  onStep('맥락 팩 측정 중…');
  const svc = [...idx.nodes.values()].filter((n) => n.kind === 'service').sort((a, b) => (idx.children.get(b.id)?.length ?? 0) - (idx.children.get(a.id)?.length ?? 0))[0] ?? targets[0];
  const t5 = performance.now();
  const pack = buildContextPack(idx, [svc.id]);
  const packRes = { ms: r1(performance.now() - t5)!, tokens: pack.tokens, node: svc.label };

  // 6) .atlas 저장·불러오기
  onStep('.atlas 직렬화 측정 중…');
  const t6 = performance.now();
  const files = serializeAtlas(st.project);
  const serializeMs = performance.now() - t6;
  const t7 = performance.now();
  const parsed = parseAtlas(files);
  const parseMs = performance.now() - t7;
  const t8 = performance.now();
  buildIndex(parsed);
  const indexMs = performance.now() - t8;
  const enc = new TextEncoder();
  let bytes = 0;
  for (const v of Object.values(files)) bytes += enc.encode(v).length;
  const canvasBytes = enc.encode(files[st.project.canvasPath] ?? '').length;

  await nav.home(300);
  onStep('');
  return {
    at: new Date().toISOString(),
    dataset: st.datasetLabel,
    nodes: idx.nodes.size,
    edges: idx.edges.length,
    options: { onlyVisible: st.perf.onlyVisible, lod: st.perf.lod, cull: st.perf.cull, edges: st.perf.edges },
    load: lastLoad,
    pan,
    transition,
    inspector,
    search: searchRes,
    pack: packRes,
    file: { bytes, canvasBytes, files: Object.keys(files).length, serializeMs: r1(serializeMs)!, parseMs: r1(parseMs)!, indexMs: r1(indexMs)! },
    env: { dpr: window.devicePixelRatio, cores: navigator.hardwareConcurrency ?? null, viewport: `${w}×${h}` },
  };
}

type Verdict = 'pass' | 'fail' | 'note';
function rows(b: Bench): { item: string; goal: string; got: string; v: Verdict; why?: string }[] {
  return [
    {
      item: '큰 지도',
      goal: '노드 2,000개에서 줌·이동 60fps',
      got: `${b.pan.fps}fps · p95 ${b.pan.p95}ms · 긴 프레임 ${b.pan.longFrames}/${b.pan.frames} (노드 ${b.nodes.toLocaleString()})`,
      v: b.nodes < 2000 ? 'note' : b.pan.fps >= 55 && b.pan.p95 <= 25 ? 'pass' : 'fail',
      why: b.nodes < 2000 ? '노드 2,000개 이상 데이터에서 판정' : undefined,
    },
    {
      item: '줌 전환',
      goal: '300ms 안팎',
      got: `평균 ${b.transition.avgMs}ms · 전환 중 ${b.transition.fps}fps`,
      v: b.transition.avgMs <= 420 && b.transition.fps >= 45 ? 'pass' : 'fail',
    },
    {
      item: '노드 선택 후 인스펙터 표시',
      goal: '100ms 이하',
      got: `중앙 ${b.inspector.medianMs}ms · p95 ${b.inspector.p95Ms}ms (${b.inspector.samples}회)`,
      v: b.inspector.samples === 0 ? 'note' : b.inspector.p95Ms <= 100 ? 'pass' : 'fail',
      why: b.inspector.samples === 0 ? '인스펙터가 닫혀 있으면 잴 수 없음' : undefined,
    },
    {
      item: '⌘K 검색 결과',
      goal: '200ms 이하',
      got: `최대 ${b.search.maxMs}ms · 중앙 ${b.search.medianMs}ms (항목 ${b.search.items.toLocaleString()}, 화면 그리기 제외)`,
      v: b.search.maxMs <= 200 ? 'pass' : 'fail',
    },
    {
      item: '맥락 팩 생성 (LLM 요약 제외)',
      goal: '2초 이하',
      got: `${b.pack.ms}ms · 약 ${b.pack.tokens.toLocaleString()} 토큰 (${b.pack.node})`,
      v: b.pack.ms <= 2000 ? 'pass' : 'fail',
    },
    {
      item: '코드 변경 후 L3 반영',
      goal: '저장 후 1초 이하 (증분 분석)',
      got: '이 프로토타입 범위 밖 — 코드 분석기 없음',
      v: 'note',
    },
    {
      item: '.atlas 저장·불러오기 (참고)',
      goal: '-',
      got: `파일 ${b.file.files}개 ${(b.file.bytes / 1024).toFixed(0)}KB (캔버스 ${(b.file.canvasBytes / 1024).toFixed(0)}KB) · 저장 ${b.file.serializeMs}ms · 읽기 ${b.file.parseMs}ms · 색인 ${b.file.indexMs}ms`,
      v: 'note',
    },
    ...(b.load
      ? [
          {
            item: '불러오기 + 첫 화면 (참고)',
            goal: '-',
            got: `생성 ${b.load.generateMs}ms · 첫 화면까지 ${b.load.firstPaintMs}ms`,
            v: 'note' as Verdict,
          },
        ]
      : []),
  ];
}

export function PerfLab() {
  const open = useFloat((s) => s.perf);
  const perf = useApp((s) => s.perf);
  const dataset = useApp((s) => s.dataset);
  const label = useApp((s) => s.datasetLabel);
  const nodes = useApp((s) => s.project.canvas.nodes.length);
  const edges = useApp((s) => s.project.canvas.edges.length);
  const [busy, setBusy] = useState('');
  const [bench, setBench] = useState<Bench | null>(null);
  const [copied, setCopied] = useState<null | boolean>(null);
  if (!open) return null;

  const load = async (n: number | null) => {
    setBusy('데이터 만드는 중…');
    await frame();
    const t0 = performance.now();
    if (n === null) {
      loadSample();
      useApp.setState({ scenario: null });
    } else {
      const p = generateStress(n);
      const t1 = performance.now();
      loadProject(p, {}, 'stress', `성능 실험: 노드 ${n.toLocaleString()}개`);
      useApp.setState({ scenario: null, messages: [], log: [] });
      await frames(4);
      lastLoad = { generateMs: r1(t1 - t0)!, firstPaintMs: r1(performance.now() - t0)! };
    }
    if (n === null) lastLoad = undefined;
    setBench(null);
    setBusy('');
  };
  const setPerf = (k: keyof typeof perf) => useApp.setState({ perf: { ...perf, [k]: !perf[k] } });
  const run = async () => {
    setCopied(null);
    setBench(await runBench(setBusy));
  };

  return (
    <div className="perf float-card" role="region" aria-label="성능 실험실">
      <header>
        <span className="kicker">성능 실험실 · 기술 검증</span>
        <span className="grow" />
        <button className="icon" onClick={() => useFloat.setState({ perf: false })} aria-label="성능 실험실 닫기">
          ×
        </button>
      </header>
      <section>
        <div className="lbl">데이터</div>
        <div className="seg wrap">
          <button className={dataset !== 'stress' ? 'on' : ''} onClick={() => void load(null)} disabled={!!busy}>
            예제 67
          </button>
          {STRESS_SIZES.map((n) => (
            <button key={n} className={label.includes(`${n.toLocaleString()}개`) ? 'on' : ''} onClick={() => void load(n)} disabled={!!busy}>
              {n.toLocaleString()}
            </button>
          ))}
        </div>
        <p className="cur">
          지금: {label} · 노드 {nodes.toLocaleString()} · 연결 {edges.toLocaleString()}
        </p>
      </section>
      <section>
        <div className="lbl">그리기 옵션</div>
        <label>
          <input type="checkbox" checked={perf.lod} onChange={() => setPerf('lod')} /> 의미 줌 (수준별 상세도)
        </label>
        <label>
          <input type="checkbox" checked={perf.cull} disabled={!perf.lod} onChange={() => setPerf('cull')} /> 너무 작아 숨는 수준은 DOM에서 빼기
        </label>
        <label>
          <input type="checkbox" checked={perf.onlyVisible} onChange={() => setPerf('onlyVisible')} /> 화면 밖 노드는 그리지 않기
        </label>
        <label>
          <input type="checkbox" checked={perf.edges} onChange={() => setPerf('edges')} /> 연결선 그리기
        </label>
        <label>
          <input type="checkbox" checked={perf.fps} onChange={() => setPerf('fps')} /> FPS 표시
        </label>
      </section>
      <section>
        <button className="primary-ink" onClick={() => void run()} disabled={!!busy}>
          {busy || '측정 실행 (약 12초)'}
        </button>
        <p className="hint">
          측정 중에는 지도가 저절로 움직입니다. 마우스를 움직이지 마세요. 결과는 이 기기와 브라우저 기준입니다. GPU 가속이 꺼진 환경(가상 머신, 원격 데스크톱)에서는 프레임이 크게
          낮게 나오니, 테스터 각자의 기기에서 돌려 주세요.
        </p>
        <p className="hint">
          "숨는 수준은 DOM에서 빼기"는 노드 5,000개 이상에서 이동을 부드럽게 하지만, 줌 문턱을 넘을 때 노드를 새로 붙이느라 줌 전환이 느려집니다. 두 설정으로 각각 재 보세요.
        </p>
      </section>
      {bench && (
        <section className="results">
          <table>
            <thead>
              <tr>
                <th>항목 · 기획서 목표</th>
                <th>측정</th>
                <th>판정</th>
              </tr>
            </thead>
            <tbody>
              {rows(bench).map((r) => (
                <tr key={r.item}>
                  <td>
                    <b>{r.item}</b>
                    <small>{r.goal}</small>
                  </td>
                  <td>{r.got}</td>
                  <td className={`v-${r.v}`} title={r.why}>
                    {r.v === 'pass' ? '통과' : r.v === 'fail' ? '미달' : '참고'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="acts">
            <button onClick={async () => setCopied(await copyText(JSON.stringify(bench, null, 2)))}>{copied ? '복사했습니다' : '결과 JSON 복사'}</button>
          </div>
          {copied === false && <textarea className="copybox" readOnly rows={6} value={JSON.stringify(bench, null, 2)} onFocus={(e) => e.currentTarget.select()} aria-label="측정 결과 JSON" />}
        </section>
      )}
    </div>
  );
}
