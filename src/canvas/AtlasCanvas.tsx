// 무한 캔버스. 한 장의 지도 안에 시스템 → 서비스 → 컴포넌트 → 클래스가 중첩되어 있고,
// 줌 값에 따라 보이는 수준(L0~L3)이 바뀐다(의미 줌). 클래스에서 코드(L4)로 들어간다.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type DragEvent, type SetStateAction } from 'react';
import {
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  useReactFlowStoreApi,
  useViewportStore,
  type FinalConnectionState,
  type Node,
  type NodeMouseHandler,
  type OnSelectionChangeParams,
  type Viewport,
} from '@xyflow/react';
import { buildIndex } from '../atlas/format';
import { LEVEL_NAMES } from '../atlas/types';
import { emit } from '../lib/bus';
import { useDark } from '../lib/theme';
import {
  addCanvas,
  appendLog,
  moveCanvasNodes,
  openCode,
  select,
  selectEdge,
  toast,
  useApp,
} from '../state/store';
import { attachFiles } from '../agent/actions';
import { edgeTypes } from './edges';
import { buildFlow, cullState, mergeNodes, withGhosts, type FlowEdge, type FlowNode } from './flow';
import { BAND_MIN, bandOf, cullKey, lodKey, nav } from './nav';
import { nodeTypes } from './nodes';

// React Flow에 넘기는 값은 렌더마다 새로 만들지 않는다.
// (새 콜백·배열을 넘기면 노드 하나를 골라도 연결선 수천 개가 다시 그려진다)
const MULTI_SELECT_KEYS = ['Meta', 'Control'];
const FIT_VIEW_OPTIONS = { padding: 0.05 };
const MINIMAP_STYLE = { width: 176, height: 120 };
const minimapClass = (n: Node) => `mm-l${(n as FlowNode).data.view.level}${n.className?.includes('mk-') ? ' mm-mk' : ''}`;
const onPaneContextMenu = (e: React.MouseEvent | MouseEvent) => {
  e.preventDefault();
  useApp.setState({ menu: { x: e.clientX, y: e.clientY, nodeId: null } });
};
const onPaneClick = () => useApp.setState({ menu: null, selectedEdge: null });
const onEdgeClick = (_e: unknown, edge: FlowEdge) => selectEdge(edge.id);

/** 선택이 바뀌면 해당 노드의 selected만 바꾼다. 캔버스 전체는 다시 렌더하지 않도록 따로 구독한다. */
function SelectionSync({ setNodes }: { setNodes: Dispatch<SetStateAction<FlowNode[]>> }) {
  const selected = useApp((s) => s.selected);
  useLayoutEffect(() => {
    const sel = new Set(selected);
    setNodes((prev) => {
      let changed = false;
      const next = prev.map((n) => {
        const want = sel.has(n.id);
        if (!!n.selected === want) return n;
        changed = true;
        return { ...n, selected: want };
      });
      return changed ? next : prev;
    });
  }, [selected, setNodes]);
  return null;
}

/** 너무 작아 안 보이는 수준의 노드는 hidden으로 바꿔 DOM에서 뺀다 (줌 문턱을 넘을 때만 갱신).
 *  노드가 아주 많을 때 이동이 부드러워지는 대신, 문턱을 넘는 순간 노드를 새로 붙이느라 멈칫할 수 있다. */
function CullSync({ setNodes }: { setNodes: Dispatch<SetStateAction<FlowNode[]>> }) {
  const on = useApp((s) => s.perf.cull && s.perf.lod);
  const key = useViewportStore((s) => cullKey(s.transform[2]));
  const apply = useCallback(
    (levels: boolean[]) => {
      if (levels.every((v, i) => v === cullState.levels[i])) return false;
      cullState.levels = levels;
      const externalsOff = !useApp.getState().layers.externals;
      setNodes((prev) => {
        let changed = false;
        const next = prev.map((n) => {
          const hid = (n.data.view.kind === 'external' && externalsOff) || levels[n.data.view.level];
          if (!!n.hidden === hid) return n;
          changed = true;
          return { ...n, hidden: hid };
        });
        return changed ? next : prev;
      });
      return true;
    },
    [setNodes],
  );
  const levelsOf = useCallback((k: string) => [false, ...k.split('').map((c) => on && c === '1')], [on]);
  useLayoutEffect(() => {
    apply(levelsOf(key));
  }, [key, levelsOf, apply]);
  return null;
}

export function getFlowIndex() {
  const s = useApp.getState();
  return buildIndex(withGhosts(s.project, s.ghosts));
}

export function AtlasCanvas({ children }: { children?: React.ReactNode }) {
  return (
    <ReactFlowProvider>
      <CanvasInner>{children}</CanvasInner>
    </ReactFlowProvider>
  );
}

function CanvasInner({ children }: { children?: React.ReactNode }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const project = useApp((s) => s.project);
  const ghosts = useApp((s) => s.ghosts);
  const marks = useApp((s) => s.marks);
  const memberMarks = useApp((s) => s.memberMarks);
  const lens = useApp((s) => s.lens);
  const featureId = useApp((s) => s.featureId);
  const impact = useApp((s) => s.impact);
  const tour = useApp((s) => s.tour);
  const layers = useApp((s) => s.layers);
  const editLayout = useApp((s) => s.editLayout);
  const perf = useApp((s) => s.perf);
  const datasetLabel = useApp((s) => s.datasetLabel);
  const dark = useDark();

  const idx = useMemo(() => buildIndex(withGhosts(project, ghosts)), [project, ghosts]);
  const tourNode = useMemo(() => {
    if (!tour) return null;
    return idx.features.find((f) => f.id === tour.featureId)?.steps[tour.index] ?? null;
  }, [tour, idx]);
  const built = useMemo(
    () =>
      buildFlow(idx, {
        marks,
        memberMarks,
        ghosts,
        lens,
        featureId,
        impact,
        tourNode,
        layers,
        showEdges: perf.edges,
        editLayout,
        dark,
      }),
    [idx, marks, memberMarks, ghosts, lens, featureId, impact, tourNode, layers, perf.edges, editLayout, dark],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(built.nodes);
  useEffect(() => {
    setNodes((prev) => mergeNodes(prev, built.nodes, useApp.getState().selected));
  }, [built.nodes, setNodes]);

  const selectedEdge = useApp((s) => s.selectedEdge);
  const edges = useMemo(
    () => (selectedEdge ? built.edges.map((e) => (e.id === selectedEdge ? { ...e, selected: true } : e)) : built.edges),
    [built.edges, selectedEdge],
  );

  // 데이터가 바뀌면 전체 보기로
  useEffect(() => {
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => void nav.home(0));
    });
    return () => cancelAnimationFrame(raf);
  }, [datasetLabel]);

  const onSelectionChange = useCallback(({ nodes: sel }: OnSelectionChangeParams) => {
    const ids = sel.map((n) => n.id);
    const cur = useApp.getState().selected;
    if ([...ids].sort().join('\n') === [...cur].sort().join('\n')) return;
    select(ids);
  }, []);

  // 마우스를 올리면 잠시 뒤 요약 말풍선
  const hoverTimer = useRef(0);
  const pointer = useRef({ x: 0, y: 0 });
  const onNodeMouseEnter: NodeMouseHandler<FlowNode> = useCallback((e, n) => {
    pointer.current = { x: e.clientX, y: e.clientY };
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => {
      useApp.setState({ hover: { id: n.id, x: pointer.current.x, y: pointer.current.y } });
    }, 420);
  }, []);
  const onNodeMouseMove: NodeMouseHandler<FlowNode> = useCallback((e) => {
    pointer.current = { x: e.clientX, y: e.clientY };
  }, []);
  const onNodeMouseLeave: NodeMouseHandler<FlowNode> = useCallback(() => {
    window.clearTimeout(hoverTimer.current);
    if (useApp.getState().hover) useApp.setState({ hover: null });
  }, []);

  const onNodeDoubleClick: NodeMouseHandler<FlowNode> = useCallback((_e, n) => {
    window.clearTimeout(hoverTimer.current);
    useApp.setState({ hover: null });
    emit('dblclick', { id: n.id });
    if (n.data.view.kind === 'class') openCode(n.id);
    else void nav.zoomTo(n.id, { select: true });
  }, []);

  const onNodeContextMenu: NodeMouseHandler<FlowNode> = useCallback((e, n) => {
    e.preventDefault();
    select([n.id]);
    useApp.setState({ menu: { x: e.clientX, y: e.clientY, nodeId: n.id }, hover: null });
  }, []);

  const onMoveEnd = useCallback((_e: unknown, vp: Viewport) => {
    const el = wrapRef.current;
    if (!el) return;
    const cx = (el.clientWidth / 2 - vp.x) / vp.zoom;
    const cy = (el.clientHeight / 2 - vp.y) / vp.zoom;
    const band = bandOf(vp.zoom);
    const fi = getFlowIndex();
    const path: string[] = [];
    for (const n of fi.nodes.values()) {
      if (n.level >= band || n.kind === 'class' || n.kind === 'external') continue;
      if (cx >= n.abs.x && cx <= n.abs.x + n.abs.w && cy >= n.abs.y && cy <= n.abs.y + n.abs.h) path.push(n.id);
    }
    path.sort((a, b) => fi.nodes.get(a)!.level - fi.nodes.get(b)!.level);
    const cur = useApp.getState().focusPath;
    if (cur.join() !== path.join()) useApp.setState({ focusPath: path });
    emit('view', { band, zoom: vp.zoom, focus: path[path.length - 1] ?? null, path });
  }, []);

  const rf = useReactFlow<FlowNode, FlowEdge>();
  const onNodeDragStop = useCallback(
    (_e: unknown, _n: FlowNode, dragged: FlowNode[]) => {
      const positions: Record<string, { x: number; y: number }> = {};
      for (const d of dragged) {
        const internal = rf.getInternalNode(d.id);
        if (internal) positions[d.id] = { ...internal.internals.positionAbsolute };
      }
      moveCanvasNodes(positions);
    },
    [rf],
  );

  const onConnectEnd = useCallback((event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
    const from = state.fromNode?.id;
    if (!from) return;
    const pt = 'changedTouches' in event ? event.changedTouches[0] : event;
    const el = document.elementsFromPoint(pt.clientX, pt.clientY).find((x) => x.classList?.contains('react-flow__node'));
    const to = el?.getAttribute('data-id');
    if (!to || to === from) return;
    const fi = getFlowIndex();
    const a = fi.nodes.get(from);
    const b = fi.nodes.get(to);
    if (!a || !b) return;
    const id = `u${Date.now().toString(36)}`;
    addCanvas([], [{ id, fromNode: from, toNode: to, label: '새 연결', atlas: { kind: 'call', level: Math.max(a.level, b.level) } }]);
    appendLog(`설계 · 연결 추가: ${a.label} → ${b.label}`);
    selectEdge(id);
    toast(`연결을 추가했습니다: ${a.label} → ${b.label} (오른쪽에서 종류를 바꿀 수 있어요)`);
  }, []);

  const [fileOver, setFileOver] = useState(false);
  const onDragOver = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!fileOver) setFileOver(true);
  };
  const onDrop = (e: DragEvent) => {
    setFileOver(false);
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    const el = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.classList?.contains('react-flow__node'));
    const nodeId = el?.getAttribute('data-id') ?? useApp.getState().selected[0];
    if (!nodeId) {
      toast('자료를 붙일 노드 위에 놓아 주세요');
      return;
    }
    void attachFiles(nodeId, [...e.dataTransfer.files]);
  };

  return (
    <div
      ref={wrapRef}
      className={`atlas-canvas${fileOver ? ' file-over' : ''}${editLayout ? ' edit-layout' : ''}`}
      data-band="0"
      data-lod="on"
      data-badges={layers.badges ? 'on' : 'off'}
      data-lens={lens}
      onDragOver={onDragOver}
      onDragLeave={() => setFileOver(false)}
      onDrop={onDrop}
    >
      <ReactFlow<FlowNode, FlowEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onSelectionChange={onSelectionChange}
        onNodeDoubleClick={onNodeDoubleClick}
        onNodeContextMenu={onNodeContextMenu}
        onNodeMouseEnter={onNodeMouseEnter}
        onNodeMouseMove={onNodeMouseMove}
        onNodeMouseLeave={onNodeMouseLeave}
        onPaneContextMenu={onPaneContextMenu}
        onPaneClick={onPaneClick}
        onEdgeClick={onEdgeClick}
        onMoveEnd={onMoveEnd}
        onNodeDragStop={onNodeDragStop}
        onConnectEnd={onConnectEnd}
        minZoom={0.02}
        maxZoom={4}
        zoomOnDoubleClick={false}
        elevateNodesOnSelect={false}
        elevateEdgesOnSelect={false}
        nodesDraggable={editLayout}
        nodesConnectable={editLayout}
        onlyRenderVisibleElements={perf.onlyVisible}
        selectionKeyCode="Shift"
        multiSelectionKeyCode={MULTI_SELECT_KEYS}
        deleteKeyCode={null}
        nodeDragThreshold={3}
        connectionRadius={30}
        forceColorMode={dark ? 'dark' : 'light'}
        fitView
        fitViewOptions={FIT_VIEW_OPTIONS}
      >
        <SelectionSync setNodes={setNodes} />
        <CullSync setNodes={setNodes} />
        <LodSync wrapRef={wrapRef} />
        <LabelScale wrapRef={wrapRef} />
        <NavBinder />
        <ZoomBar />
        <LayerMenu />
        {layers.minimap && (
          <MiniMap
            pannable
            zoomable
            position="bottom-right"
            nodeClassName={minimapClass}
            nodeStrokeWidth={0}
            style={MINIMAP_STYLE}
            ariaLabel="미니맵"
          />
        )}
        {perf.fps && <FpsMeter />}
      </ReactFlow>
      {children}
    </div>
  );
}

/** 줌 값이 바뀔 때 상세도 속성만 갱신한다 (노드는 다시 그리지 않는다) */
function LodSync({ wrapRef }: { wrapRef: React.RefObject<HTMLDivElement | null> }) {
  const key = useViewportStore((s) => lodKey(s.transform[2]));
  const lod = useApp((s) => s.perf.lod);
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const [b, d0, d1, d2, d3, sub] = key.split('|');
    el.dataset.band = b;
    el.dataset.sub = sub;
    el.dataset.lod = lod ? 'on' : 'off';
    el.dataset.d0 = d0;
    el.dataset.d1 = d1;
    el.dataset.d2 = d2;
    el.dataset.d3 = d3;
    const band = Number(b);
    if (useApp.getState().band !== band) {
      useApp.setState({ band });
      emit('band', { band });
    }
  }, [key, lod, wrapRef]);
  return null;
}

/** 연결 라벨은 화면에서 늘 비슷한 크기로: 줌을 1/4옥타브 단위로 나눠, 라벨 묶음의 CSS 변수(--lz)만 바꾼다 */
function LabelScale({ wrapRef }: { wrapRef: React.RefObject<HTMLDivElement | null> }) {
  const q = useViewportStore((s) => Math.round(Math.log2(Math.max(s.transform[2], 0.01)) * 4));
  const edgeCount = useApp((s) => s.project.canvas.edges.length);
  useLayoutEffect(() => {
    const el = wrapRef.current?.querySelector<HTMLElement>('.react-flow__edgelabel-renderer');
    el?.style.setProperty('--lz', String(1 / Math.pow(2, q / 4)));
  }, [q, edgeCount, wrapRef]);
  return null;
}

function NavBinder() {
  const rf = useReactFlow<FlowNode, FlowEdge>();
  const api = useReactFlowStoreApi<FlowNode, FlowEdge>();
  useEffect(() => {
    const size = () => {
      const s = api.viewportStore.getState();
      return { w: s.width || 1200, h: s.height || 700 };
    };
    nav.zoomTo = async (id, opts = {}) => {
      const n = rf.getInternalNode(id);
      if (!n) return;
      const v = getFlowIndex().nodes.get(id);
      const w = n.measured.width ?? n.width ?? 200;
      const h = n.measured.height ?? n.height ?? 120;
      const { w: cw, h: ch } = size();
      let z = Math.min(cw / w, ch / h) * 0.88;
      const lvl = v?.level ?? 0;
      if (v?.kind === 'class') z = Math.min(Math.max(z, BAND_MIN[3] * 1.2), 1.5);
      else if (v?.kind === 'external') z = Math.min(z, BAND_MIN[1] * 0.95);
      else if (lvl < 3) z = Math.max(z, BAND_MIN[lvl + 1] * 1.06);
      z = Math.min(z, 3.5);
      const p = n.internals.positionAbsolute;
      const cur = rf.getViewport().zoom;
      const far = Math.abs(Math.log(z / cur)) > 1.6;
      await rf.setCenter(p.x + w / 2, p.y + h / 2, {
        zoom: z,
        duration: opts.duration ?? (far ? 450 : 300),
        interpolate: opts.smooth || far ? 'smooth' : 'linear',
      });
      if (opts.select) select([id]);
    };
    nav.fitIds = async (ids, opts = {}) => {
      const list = ids.filter((id) => rf.getInternalNode(id));
      if (!list.length) return;
      await rf.fitView({ nodes: list.map((id) => ({ id })), duration: opts.duration ?? 380, padding: opts.padding ?? 0.12 });
    };
    nav.home = async (duration = 320) => {
      await rf.fitView({ padding: 0.05, duration });
      emit('home', {});
    };
    nav.up = async () => {
      const { focusPath, band } = useApp.getState();
      if (band === 0 || focusPath.length === 0) return nav.home();
      const deepest = focusPath[focusPath.length - 1];
      const parent = getFlowIndex().nodes.get(deepest)?.parent;
      emit('level-up', {});
      if (parent) return nav.zoomTo(parent);
      return nav.home();
    };
    nav.toLevel = async (level) => {
      if (level === 0) return nav.home();
      const target = [0, 0.16, 0.42, 1.05][level];
      const { w, h } = size();
      const vp = rf.getViewport();
      await rf.setCenter((w / 2 - vp.x) / vp.zoom, (h / 2 - vp.y) / vp.zoom, { zoom: target, duration: 320 });
    };
    nav.setZoom = async (z, duration = 0) => {
      const { w, h } = size();
      const vp = rf.getViewport();
      await rf.setCenter((w / 2 - vp.x) / vp.zoom, (h / 2 - vp.y) / vp.zoom, { zoom: z, duration });
    };
    nav.getViewport = () => rf.getViewport();
    nav.setViewport = (vp) => void rf.setViewport(vp);
    nav.size = size;
    nav.ready = () => true;
  }, [rf, api]);
  return null;
}

function ZoomBar() {
  const band = useApp((s) => s.band);
  const code = useApp((s) => !!s.codeView);
  const pct = useViewportStore((s) => Math.round(s.transform[2] * 100));
  return (
    <Panel position="bottom-left" className="zoombar">
      <button onClick={() => void nav.home()} title="전체 보기 (H)">
        전체
      </button>
      {[0, 1, 2, 3].map((i) => (
        <button key={i} className={!code && band === i ? 'on' : ''} onClick={() => void nav.toLevel(i)} title={LEVEL_NAMES[i]}>
          L{i}
        </button>
      ))}
      <span className={`lv${code ? ' on' : ''}`} title="클래스를 더블클릭하면 코드(L4)가 열립니다">
        L4
      </span>
      <span className="zl">
        {code ? 'L4 코드' : LEVEL_NAMES[band]} · {pct}%
      </span>
    </Panel>
  );
}

function LayerMenu() {
  const [open, setOpen] = useState(false);
  const layers = useApp((s) => s.layers);
  const edit = useApp((s) => s.editLayout);
  const set = (k: keyof typeof layers) => useApp.setState({ layers: { ...layers, [k]: !layers[k] } });
  return (
    <Panel position="top-right" className="layermenu">
      <button className={open ? 'on' : ''} onClick={() => setOpen(!open)} aria-expanded={open}>
        레이어
      </button>
      {open && (
        <div className="pop">
          <label>
            <input type="checkbox" checked={layers.labels} onChange={() => set('labels')} /> 연결 라벨
          </label>
          <label>
            <input type="checkbox" checked={layers.badges} onChange={() => set('badges')} /> 지식 배지 (위키·결정·일감·AI)
          </label>
          <label>
            <input type="checkbox" checked={layers.externals} onChange={() => set('externals')} /> 외부 시스템
          </label>
          <label>
            <input type="checkbox" checked={layers.minimap} onChange={() => set('minimap')} /> 미니맵
          </label>
          <hr />
          <label title="켜면 노드를 끌어 옮기고, 오른쪽 점을 끌어 연결을 그릴 수 있습니다">
            <input type="checkbox" checked={edit} onChange={() => useApp.setState({ editLayout: !edit })} /> 배치·연결 편집
          </label>
          <p className="hint">빈 곳이 없어도 Space를 누른 채 끌면 이동, Shift를 누른 채 끌면 범위 선택</p>
        </div>
      )}
    </Panel>
  );
}

function FpsMeter() {
  const [stat, setStat] = useState({ fps: 0, p95: 0 });
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const times: number[] = [];
    let acc = 0;
    const loop = (t: number) => {
      const dt = t - last;
      last = t;
      times.push(dt);
      if (times.length > 120) times.shift();
      acc += dt;
      if (acc > 500) {
        acc = 0;
        const sorted = [...times].sort((a, b) => a - b);
        const avg = times.reduce((a, b) => a + b, 0) / times.length;
        setStat({ fps: Math.round(1000 / avg), p95: Math.round(sorted[Math.floor(sorted.length * 0.95)] * 10) / 10 });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <Panel position="top-left" className={`fps${stat.fps < 50 ? ' bad' : ''}`}>
      {stat.fps} fps · p95 {stat.p95}ms
    </Panel>
  );
}
