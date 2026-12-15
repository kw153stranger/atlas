// 겹쳐 뜨는 것들: ⌘K 검색, 맥락 팩, 도움말, 말풍선, 우클릭 메뉴, 알림, 시나리오 안내, 기능 둘러보기
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buildContextPack } from '../atlas/contextPack';
import { buildIndex, nodePath } from '../atlas/format';
import { KIND_NAMES, LEVEL_NAMES, TASK_STATUS_NAMES } from '../atlas/types';
import { nav } from '../canvas/nav';
import { emit } from '../lib/bus';
import { Markdown } from '../lib/Markdown';
import { buildSearchItems, search, type SearchItem } from '../lib/search';
import { A_STEPS, autoAnswer, instruct, scenarioAuto, showImpact, startScenarioA } from '../agent/actions';
import { B_STEPS, autoB, startScenarioB } from '../scenario/guideB';
import {
  clearMarks,
  closeCode,
  loadSample,
  openCode,
  openDoc,
  select,
  setLens,
  useApp,
  type DocRef,
} from '../state/store';
import { askHere, openPack } from './Inspector';
import { copyText, Kbd, MOD, useFlowIndex } from './common';
import { useFloat } from './float';
import { useStudy } from '../scenario/study';

// ── ⌘K 검색 ────────────────────────────────────────────────────
export const searchTimes: number[] = [];

const KIND_LABEL: Record<SearchItem['kind'], string> = {
  node: '노드',
  wiki: '위키',
  decision: '결정',
  task: '일감',
  session: 'AI 기록',
  source: '자료',
  feature: '기능',
  command: '명령',
};

function commands(): (SearchItem & { run: () => void })[] {
  const c = (id: string, title: string, subtitle: string, run: () => void) => ({ kind: 'command' as const, id, title, subtitle, text: '', run });
  return [
    c('cmd-home', '전체 보기', '지도 전체 (H)', () => void nav.home()),
    c('cmd-b', '시나리오 B 시작', '원안 예시: 지도에서 코드까지', () => startScenarioB()),
    c('cmd-a', '시나리오 A 시작', '새 기능 만들기: 포인트 환불', () => startScenarioA()),
    c('cmd-lens-task', '일감 렌즈', '일감 상태로 지도 색칠 (2)', () => setLens('task')),
    c('cmd-lens-ai', 'AI 작업 렌즈', 'AI 기록이 있는 곳 (3)', () => setLens('ai')),
    c('cmd-lens-drift', '드리프트 렌즈', '설계와 코드가 다른 곳 (4)', () => setLens('drift')),
    c('cmd-lens-off', '렌즈 끄기', '(0)', () => setLens('none')),
    c('cmd-files', '.atlas 파일 보기', '바뀐 파일 비교 · 폴더 열기/저장', () => useApp.setState({ overlay: 'files' })),
    c('cmd-perf', '성능 실험실', '노드 500~10,000개 측정', () => useFloat.setState({ perf: true })),
    c('cmd-study', '과제 모드', '사용성 검증 과제 8개', () => useStudy.setState({ open: true })),
    c('cmd-reload', '예제 다시 불러오기', '커머스 플랫폼', () => (loadSample(), useApp.setState({ scenario: null }))),
    c('cmd-help', '도움말', '조작법과 범례 (?)', () => useApp.setState({ overlay: 'help' })),
  ];
}

export function CommandPalette() {
  const project = useApp((s) => s.project);
  const [q, setQ] = useState('');
  const [cur, setCur] = useState(0);
  const cmds = useMemo(commands, []);
  const items = useMemo(() => buildSearchItems(buildIndex(project), cmds), [project, cmds]);
  const results = useMemo(() => {
    const t0 = performance.now();
    const r = search(items, q, 40);
    searchTimes.push(performance.now() - t0);
    if (searchTimes.length > 200) searchTimes.shift();
    return r;
  }, [items, q]);
  useEffect(() => setCur(0), [q]);
  const listRef = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    listRef.current?.querySelector(`[data-i="${cur}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cur]);

  const choose = (it: SearchItem) => {
    useApp.setState({ overlay: null });
    emit('palette-choose', { kind: it.kind, id: it.id });
    if (it.kind === 'command') return cmds.find((c) => c.id === it.id)?.run();
    if (it.kind === 'feature') {
      setLens('feature', it.id);
      const f = buildIndex(project).features.find((x) => x.id === it.id);
      if (f) void nav.fitIds(f.steps);
      return;
    }
    if (it.kind === 'node') {
      closeCode();
      select([it.id]);
      void nav.zoomTo(it.id);
      return;
    }
    if (it.kind === 'wiki') {
      if (it.nodeId) {
        select([it.nodeId], { tab: 'wiki' });
        void nav.zoomTo(it.nodeId);
      }
      return;
    }
    const kind = it.kind as DocRef['kind'];
    openDoc({ kind, id: it.id }, it.nodeId);
    if (it.nodeId) void nav.zoomTo(it.nodeId);
  };

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && useApp.setState({ overlay: null })}>
      <div className="palette" role="dialog" aria-label="검색">
        <input
          autoFocus
          value={q}
          placeholder="노드·멤버·위키·결정·일감·AI 기록 검색 (초성 가능: ㅈㅁㅊㅅ)"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setCur((c) => Math.min(results.length - 1, c + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setCur((c) => Math.max(0, c - 1));
            } else if (e.key === 'Enter' && results[cur]) {
              e.preventDefault();
              choose(results[cur]);
            } else if (e.key === 'Escape') useApp.setState({ overlay: null });
          }}
          aria-label="검색어"
        />
        <ul ref={listRef} className="results" role="listbox">
          {results.map((r, i) => (
            <li key={`${r.kind}:${r.id}`} data-i={i} role="option" aria-selected={i === cur} className={i === cur ? 'cur' : ''} onPointerEnter={() => setCur(i)} onClick={() => choose(r)}>
              <span className={`rk k-${r.kind}`}>{KIND_LABEL[r.kind]}</span>
              <span className="rt">{r.title}</span>
              <span className="rs">{r.subtitle}</span>
            </li>
          ))}
          {results.length === 0 && <li className="none">결과가 없습니다</li>}
        </ul>
        <footer>
          <span>
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> 이동 · <Kbd>Enter</Kbd> 열기 · <Kbd>Esc</Kbd> 닫기
          </span>
          <span className="muted">{items.length.toLocaleString()}개 항목</span>
        </footer>
      </div>
    </div>
  );
}

// ── 맥락 팩 ────────────────────────────────────────────────────
export function PackView() {
  const project = useApp((s) => s.project);
  const ctxIds = useApp((s) => s.contextIds);
  const selected = useApp((s) => s.selected);
  const ids = ctxIds ?? selected;
  const pack = useMemo(() => {
    const idx = buildIndex(project);
    return buildContextPack(idx, ids.filter((id) => idx.nodes.has(id)));
  }, [project, ids]);
  const [copied, setCopied] = useState<null | boolean>(null);
  const close = () => useApp.setState({ overlay: null });
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal pack" role="dialog" aria-label="맥락 팩">
        <header>
          <div>
            <div className="kicker">맥락 팩 · get_node_context</div>
            <h2>{pack.title || '선택한 노드 없음'}</h2>
          </div>
          <button className="icon" onClick={close} aria-label="닫기">
            ×
          </button>
        </header>
        <div className="pack-stats">
          <div>
            <b>{pack.tokens.toLocaleString()}</b>
            <span>토큰 (추정)</span>
          </div>
          <div>
            <b>{pack.counts.links}</b>
            <span>경계 연결</span>
          </div>
          <div>
            <b>{pack.counts.decisions}</b>
            <span>결정</span>
          </div>
          <div>
            <b>{pack.counts.guardrails}</b>
            <span>가드레일</span>
          </div>
          <div>
            <b>{pack.counts.tasks}</b>
            <span>열린 일감</span>
          </div>
          <div>
            <b>{pack.counts.files}</b>
            <span>코드 파일</span>
          </div>
          <div>
            <b>{pack.ms < 1 ? '<1' : pack.ms.toFixed(0)}ms</b>
            <span>생성 시간</span>
          </div>
        </div>
        <p className="hint">
          지시할 때 에이전트에게 함께 가는 내용입니다. 실제 제품에서는 Atlas MCP 서버의 get_node_context가 이걸 돌려줍니다. 원본 문서 전체가 아니라 요약과 위치만 넣어 토큰을 아낍니다.
        </p>
        <div className="pack-body">
          <Markdown text={pack.markdown} />
        </div>
        <footer>
          {copied === false && <textarea className="copybox" readOnly value={pack.markdown} onFocus={(e) => e.currentTarget.select()} aria-label="맥락 팩 원문" />}
          <span className="grow" />
          <button onClick={async () => setCopied(await copyText(pack.markdown))}>{copied ? '복사했습니다' : '마크다운 복사'}</button>
          <button
            className="primary-ink"
            onClick={() => {
              close();
              askHere(ids);
            }}
            disabled={!ids.length}
          >
            이 맥락으로 지시
          </button>
        </footer>
      </div>
    </div>
  );
}

// ── 도움말 ─────────────────────────────────────────────────────
export function Help() {
  const close = () => useApp.setState({ overlay: null });
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal help" role="dialog" aria-label="도움말">
        <header>
          <div>
            <div className="kicker">도움말</div>
            <h2>Atlas 프로토타입 쓰는 법</h2>
          </div>
          <button className="icon" onClick={close} aria-label="닫기">
            ×
          </button>
        </header>
        <div className="help-grid">
          <section>
            <h4>지도 다루기</h4>
            <ul>
              <li>휠·트랙패드: 확대·축소. 확대할수록 시스템 → 서비스 → 컴포넌트 → 클래스로 보이는 수준이 바뀝니다 (의미 줌).</li>
              <li>빈 곳을 끌기: 이동. 빈 곳이 없으면 Space를 누른 채 끌기</li>
              <li>클릭: 선택 → 오른쪽 인스펙터에 위키·결정·일감·AI 기록</li>
              <li>더블클릭: 그 노드로 줌인. 클래스는 코드(L4)가 열림</li>
              <li>클래스의 멤버 줄 클릭: 그 메서드 위치로 코드 열기</li>
              <li>우클릭: 에이전트 메뉴 (설계 초안 · 일감으로 나누기 · 구현 · 설명 · 영향 보기)</li>
              <li>파일을 노드 위로 끌어다 놓기: 자료로 첨부</li>
              <li>Shift+끌기: 범위 선택, {MOD}+클릭: 여러 개 선택</li>
            </ul>
          </section>
          <section>
            <h4>단축키</h4>
            <dl className="keys">
              <dt>
                <Kbd>{MOD}K</Kbd>
              </dt>
              <dd>검색</dd>
              <dt>
                <Kbd>H</Kbd>
              </dt>
              <dd>전체 보기</dd>
              <dt>
                <Kbd>U</Kbd> <Kbd>⌫</Kbd>
              </dt>
              <dd>한 수준 위로</dd>
              <dt>
                <Kbd>Enter</Kbd>
              </dt>
              <dd>선택한 노드로 들어가기 (클래스는 코드)</dd>
              <dt>
                <Kbd>[</Kbd> <Kbd>]</Kbd>
              </dt>
              <dd>수준 올리기·내리기 (L0~L3)</dd>
              <dt>
                <Kbd>0</Kbd>~<Kbd>4</Kbd>
              </dt>
              <dd>렌즈: 끄기 · 기능 · 일감 · AI 작업 · 드리프트</dd>
              <dt>
                <Kbd>/</Kbd>
              </dt>
              <dd>에이전트 입력창으로</dd>
              <dt>
                <Kbd>Esc</Kbd>
              </dt>
              <dd>닫기 · 코드에서 지도로 · 렌즈와 표시 지우기</dd>
              <dt>
                <Kbd>?</Kbd>
              </dt>
              <dd>이 도움말</dd>
            </dl>
          </section>
          <section>
            <h4>지도 위 표시</h4>
            <ul className="legend">
              <li>
                <span className="sw sw-add" /> 추가 예정 (점선 고스트) — AI 설계 초안
              </li>
              <li>
                <span className="sw sw-mod" /> 수정 예정 (주황 테두리)
              </li>
              <li>
                <span className="sw sw-del" /> 삭제 예정 (빨간 취소선)
              </li>
              <li>
                <span className="sw sw-chg" /> 방금 바뀐 곳 (승인 후 실행 결과)
              </li>
              <li>
                <span className="sw sw-imp" /> 영향 받는 곳
              </li>
              <li>
                <span className="ln ln-call" /> 호출 <span className="ln ln-event" /> 이벤트 <span className="ln ln-data" /> 데이터 <span className="ln ln-dep" /> 의존
              </li>
              <li>배지: 위키 · 자료 n · 결정 n · 일감 열린/전체 · AI n · 코드 n · 드리프트</li>
            </ul>
          </section>
          <section>
            <h4>이 프로토타입의 범위</h4>
            <ul>
              <li>에이전트 응답은 미리 쓴 대본입니다. 실제 AI를 부르지 않고, 코드도 이 화면 안에서만 바뀝니다.</li>
              <li>데이터는 기획서의 커머스 예제(.atlas 폴더 + Java 19개)입니다. 저장 형식은 실제 파일 구조 그대로입니다 ("파일" 버튼).</li>
              <li>비용은 Opus 5.5 가격으로 계산한 추정치입니다.</li>
              <li>과제 모드: 사용성 검증용 과제 8개와 측정 기록. 성능: 노드 500~10,000개 지도로 기술 검증.</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

// ── 말풍선 ─────────────────────────────────────────────────────
export function Tooltip() {
  const hover = useApp((s) => s.hover);
  const menu = useApp((s) => s.menu);
  const code = useApp((s) => s.codeView);
  const idx = useFlowIndex();
  if (!hover || menu || code) return null;
  const n = idx.nodes.get(hover.id);
  if (!n) return null;
  const tasks = idx.tasks.filter((t) => t.node === n.id);
  const open = tasks.filter((t) => t.status !== 'done');
  const x = Math.min(hover.x + 16, window.innerWidth - 300);
  const y = Math.min(hover.y + 18, window.innerHeight - 160);
  return (
    <div className="tooltip" style={{ left: x, top: y }} role="tooltip">
      <div className="kicker">
        {LEVEL_NAMES[n.level]} · {KIND_NAMES[n.kind]}
      </div>
      <b>{n.label}</b>
      {n.summary && <p>{n.summary}</p>}
      {open.length > 0 && (
        <p className="tt-tasks">
          {open.slice(0, 3).map((t) => (
            <span key={t.id}>
              {t.id} {t.title} · {TASK_STATUS_NAMES[t.status]}
            </span>
          ))}
        </p>
      )}
      {n.drift && <p className="tt-drift">드리프트: {n.drift}</p>}
      <p className="tt-hint">{n.kind === 'class' ? '더블클릭: 코드 열기 · 우클릭: 에이전트 메뉴' : '더블클릭: 들어가기 · 우클릭: 에이전트 메뉴'}</p>
    </div>
  );
}

// ── 우클릭 메뉴 ────────────────────────────────────────────────
export function ContextMenu() {
  const menu = useApp((s) => s.menu);
  const idx = useFlowIndex();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    if (!menu || !ref.current) return setPos(null);
    const r = ref.current.getBoundingClientRect();
    setPos({ x: Math.min(menu.x, window.innerWidth - r.width - 8), y: Math.min(menu.y, window.innerHeight - r.height - 8) });
  }, [menu]);
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) useApp.setState({ menu: null });
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [menu]);
  if (!menu) return null;
  const close = () => useApp.setState({ menu: null });
  const n = menu.nodeId ? idx.nodes.get(menu.nodeId) : null;
  const run = (fn: () => void, name: string) => () => {
    close();
    emit('menu', { action: name, id: menu.nodeId });
    fn();
  };
  const style = { left: pos?.x ?? menu.x, top: pos?.y ?? menu.y, visibility: pos ? 'visible' : 'hidden' } as const;
  if (!n) {
    return (
      <div className="ctxmenu" ref={ref} style={style} role="menu">
        <button role="menuitem" onClick={run(() => void nav.home(), 'home')}>
          전체 보기 <Kbd>H</Kbd>
        </button>
        <button role="menuitem" onClick={run(() => void nav.up(), 'up')}>
          한 수준 위로 <Kbd>U</Kbd>
        </button>
        <button role="menuitem" onClick={run(() => useApp.setState({ overlay: 'palette' }), 'search')}>
          검색 <Kbd>{MOD}K</Kbd>
        </button>
      </div>
    );
  }
  const id = n.id;
  return (
    <div className="ctxmenu" ref={ref} style={style} role="menu">
      <div className="cm-h">
        <span className="kicker">{KIND_NAMES[n.kind]}</span>
        <b>{n.label}</b>
      </div>
      <div className="cm-g">에이전트</div>
      <button role="menuitem" onClick={run(() => instruct(`${n.label} 설계 초안 만들어줘`, [id]), 'design')}>
        설계 초안
      </button>
      <button role="menuitem" onClick={run(() => instruct('일감으로 나눠줘', [id]), 'split')}>
        일감으로 나누기
      </button>
      <button role="menuitem" onClick={run(() => instruct(`${n.label} 구현해줘`, [id]), 'implement')}>
        구현
      </button>
      <button role="menuitem" onClick={run(() => instruct('설명해줘', [id]), 'explain')}>
        설명
      </button>
      <button role="menuitem" onClick={run(() => void showImpact(id), 'impact')}>
        영향 보기
      </button>
      <button role="menuitem" onClick={run(() => askHere([id]), 'ask')}>
        여기서 지시하기…
      </button>
      <div className="cm-g">보기</div>
      {n.kind === 'class' ? (
        <button role="menuitem" onClick={run(() => openCode(id), 'code')}>
          코드 열기 <span className="k">L4</span>
        </button>
      ) : (
        <button role="menuitem" onClick={run(() => void nav.zoomTo(id, { select: true }), 'zoom')}>
          들어가기
        </button>
      )}
      <button role="menuitem" onClick={run(() => openPack([id]), 'pack')}>
        맥락 팩 보기
      </button>
      <div className="cm-path">{nodePath(idx, id)}</div>
    </div>
  );
}

// ── 알림 ───────────────────────────────────────────────────────
export function Toast() {
  const toast = useApp((s) => s.toast);
  if (!toast) return null;
  return (
    <div className="toast" role="status">
      {toast}
    </div>
  );
}

// ── 시나리오 안내 ──────────────────────────────────────────────
export function GuideCard() {
  const sc = useApp((s) => s.scenario);
  const busy = useApp((s) => s.busy);
  const [min, setMin] = useState(false);
  if (!sc) return null;
  const steps = sc.id === 'A' ? A_STEPS : B_STEPS;
  const done = sc.done || sc.step >= steps.length;
  const step = steps[Math.min(sc.step, steps.length - 1)];
  const end = () => useApp.setState({ scenario: null });
  const auto = () => (sc.id === 'A' ? scenarioAuto() : autoB());
  return (
    <div className={`guide${min ? ' min' : ''}`} role="region" aria-label="시나리오 안내">
      <header>
        <span className="kicker">
          시나리오 {sc.id} · {sc.id === 'A' ? '새 기능 만들기' : '원안 예시'}
        </span>
        <span className="grow" />
        <button className="link" onClick={() => setMin(!min)}>
          {min ? '펼치기' : '접기'}
        </button>
        <button className="icon" onClick={end} aria-label="시나리오 끝내기" title="시나리오 끝내기">
          ×
        </button>
      </header>
      <ol className="progress" aria-label="진행">
        {steps.map((s, i) => (
          <li key={s.title} className={i < sc.step || done ? 'done' : i === sc.step ? 'cur' : ''} title={s.title}>
            <span>{i + 1}</span>
          </li>
        ))}
      </ol>
      {!min &&
        (done ? (
          <div className="g-body">
            <h4>끝났습니다</h4>
            <p>
              {sc.id === 'A'
                ? '자료에서 시작한 결정·일감·코드·기록이 모두 지도에 붙었습니다. 이제 누가 OrderService에서 일하든 이 맥락을 같이 받습니다.'
                : '전체 구성도에서 코드까지 들어가 지시했고, 바뀐 곳과 기록이 지도에 남았습니다.'}
            </p>
            <div className="acts">
              {sc.id === 'A' ? (
                <button onClick={() => (useApp.setState({ scenario: { id: 'B', step: 0 } }), void nav.home())}>이어서 시나리오 B</button>
              ) : (
                <button onClick={() => startScenarioA()}>시나리오 A 해 보기</button>
              )}
              <button onClick={() => (clearMarks(), end())}>표시 지우고 끝내기</button>
            </div>
          </div>
        ) : (
          <div className="g-body">
            <h4>
              {sc.step + 1}. {step.title}
            </h4>
            <p>{step.guide}</p>
            <div className="acts">
              {step.auto && (
                <button onClick={auto} disabled={busy && !(sc.id === 'B' && (sc.step === 4 || sc.step === 5))}>
                  대신 해 주기: {step.auto}
                </button>
              )}
              {sc.id === 'A' && sc.step > 0 && sc.step < 5 && (
                <button className="link" onClick={() => autoAnswer()}>
                  지금 질문에 첫 번째로 답하기
                </button>
              )}
            </div>
          </div>
        ))}
    </div>
  );
}

// ── 기능 둘러보기 ──────────────────────────────────────────────
export function TourBar() {
  const tour = useApp((s) => s.tour);
  const speed = useApp((s) => s.speed);
  const idx = useFlowIndex();
  const f = tour ? idx.features.find((x) => x.id === tour.featureId) : null;
  const nodeId = f && tour ? f.steps[tour.index] : null;
  useEffect(() => {
    if (!nodeId) return;
    select([nodeId], { silent: true });
    void nav.zoomTo(nodeId, { duration: 420 });
    emit('tour-step', { featureId: tour?.featureId, index: tour?.index });
  }, [nodeId, tour?.featureId, tour?.index]);
  useEffect(() => {
    if (!tour?.playing || !f) return;
    const t = window.setTimeout(() => {
      const cur = useApp.getState().tour;
      if (!cur) return;
      if (cur.index >= f.steps.length - 1) useApp.setState({ tour: { ...cur, playing: false } });
      else useApp.setState({ tour: { ...cur, index: cur.index + 1 } });
    }, 2300 * Math.max(speed, 0.05));
    return () => window.clearTimeout(t);
  }, [tour, f, speed]);
  if (!tour || !f) return null;
  const set = (patch: Partial<NonNullable<typeof tour>>) => useApp.setState({ tour: { ...tour, ...patch } });
  const n = nodeId ? idx.nodes.get(nodeId) : null;
  return (
    <div className="tourbar" role="region" aria-label="기능 둘러보기">
      <span className="kicker">기능 흐름</span>
      <b>{f.title}</b>
      <span className="tstep">
        {tour.index + 1}/{f.steps.length}
      </span>
      <span className="tnode">
        {n?.label}
        {n ? <small> · {KIND_NAMES[n.kind]}</small> : null}
      </span>
      <span className="grow" />
      <button onClick={() => set({ index: Math.max(0, tour.index - 1), playing: false })} disabled={tour.index === 0} aria-label="이전">
        ‹ 이전
      </button>
      <button onClick={() => set({ playing: !tour.playing })}>{tour.playing ? '멈춤' : '재생'}</button>
      <button onClick={() => set({ index: Math.min(f.steps.length - 1, tour.index + 1), playing: false })} disabled={tour.index >= f.steps.length - 1} aria-label="다음">
        다음 ›
      </button>
      <button className="icon" onClick={() => useApp.setState({ tour: null })} aria-label="둘러보기 끝내기">
        ×
      </button>
    </div>
  );
}
