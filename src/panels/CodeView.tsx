// 코드 보기(L4): 클래스에서 한 단계 더 들어가면 그 자리에서 코드가 열린다. 지도는 뒤에 그대로 있다.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ancestors, stripMarkers } from '../atlas/format';
import { nav } from '../canvas/nav';
import { findSymbolRange, stubCode, tokenizeJava } from '../lib/code';
import { diffStat, hunks, lineDiff } from '../lib/diff';
import { closeCode, select, useApp } from '../state/store';
import { askHere } from './Inspector';
import { useFlowIndex } from './common';

export function CodeView() {
  const cv = useApp((s) => s.codeView);
  if (!cv) return null;
  return <CodeBody key={`${cv.nodeId}|${cv.path ?? ''}`} nodeId={cv.nodeId} path={cv.path} symbol={cv.symbol} />;
}

function CodeBody({ nodeId, path: path0, symbol: symbol0 }: { nodeId: string; path?: string; symbol?: string }) {
  const idx = useFlowIndex();
  const code = useApp((s) => s.code);
  const baseCode = useApp((s) => s.baseCode);
  const [symbol, setSymbol] = useState(symbol0);
  const [mode, setMode] = useState<'code' | 'diff'>('code');
  useEffect(() => setSymbol(symbol0), [symbol0]);

  const n = idx.nodes.get(nodeId);
  const path = path0 ?? n?.codePath;
  const raw = path ? code[path] : undefined;
  const status: 'linked' | 'stub' | 'design' = raw != null ? 'linked' : n?.codeStatus === 'design' ? 'design' : 'stub';
  const text = useMemo(
    () => (raw != null ? stripMarkers(raw) : stubCode(n?.label ?? 'Unknown', n?.stereotype, (n?.members ?? []).map((m) => m.sig))),
    [raw, n],
  );
  const base = path && baseCode[path] != null ? stripMarkers(baseCode[path]) : raw != null ? '' : null;
  const lines = useMemo(() => text.split('\n'), [text]);
  const toks = useMemo(() => tokenizeJava(lines), [lines]);
  const diff = useMemo(() => (base != null && base !== text ? lineDiff(base, text) : null), [base, text]);
  const changed = useMemo(() => {
    const add = new Set<number>();
    const delBefore = new Set<number>();
    if (!diff) return { add, delBefore };
    let lastB = 0;
    for (const l of diff) {
      if (l.op === '+' && l.b) add.add(l.b);
      if (l.op === ' ' && l.b) lastB = l.b;
      if (l.op === '-') delBefore.add(lastB + 1);
    }
    return { add, delBefore };
  }, [diff]);
  const range = useMemo(() => (symbol ? findSymbolRange(lines, symbol) : null), [lines, symbol]);

  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (range && mode === 'code') {
      const row = el.querySelector<HTMLElement>(`[data-ln="${range.start + 1}"]`);
      if (row) el.scrollTop = Math.max(0, row.offsetTop - el.clientHeight * 0.22);
    } else el.scrollTop = 0;
  }, [range, mode]);

  if (!n) return null;
  const anc = ancestors(idx, nodeId);
  const st = diff ? diffStat(diff) : null;
  const isNew = base === '' && raw != null;

  return (
    <div className="codeview" role="dialog" aria-label={`${n.label} 코드`}>
      <header className="cv-h">
        <div className="cv-path">
          <span className="lv">L4 코드</span>
          {anc.map((a) => (
            <Fragment key={a}>
              <button className="nlink" onClick={() => (closeCode(), select([a]), void nav.zoomTo(a))}>
                {idx.nodes.get(a)?.label}
              </button>
              <span className="sep">›</span>
            </Fragment>
          ))}
          <b>{n.label}</b>
          {symbol && <span className="sym">.{symbol}</span>}
        </div>
        <div className="cv-file mono">{path ?? '(코드 파일 없음)'}</div>
        <div className="cv-acts">
          {diff && (
            <div className="seg">
              <button className={mode === 'code' ? 'on' : ''} onClick={() => setMode('code')}>
                코드
              </button>
              <button className={mode === 'diff' ? 'on' : ''} onClick={() => setMode('diff')}>
                {isNew ? '새 파일' : '바뀐 곳'} <span className="add">+{st!.add}</span> <span className="del">−{st!.del}</span>
              </button>
            </div>
          )}
          <button onClick={() => askHere([nodeId])}>여기서 지시</button>
          <button className="close" onClick={closeCode} title="지도로 돌아가기 (Esc)">
            지도로 <span className="k">Esc</span>
          </button>
        </div>
      </header>
      {status !== 'linked' && (
        <p className={`cv-note ${status}`}>
          {status === 'design'
            ? '설계만 있고 아직 코드가 없습니다. 아래는 지도 정보로 만든 미리보기입니다.'
            : '예제 저장소에 코드 파일이 없는 클래스입니다. 지도의 멤버 정보로 만든 뼈대를 보여 줍니다.'}
        </p>
      )}
      <div className="cv-main">
        <aside className="cv-outline" aria-label="멤버">
          <div className="kicker">멤버</div>
          <ul>
            {n.members.map((m) => (
              <li key={m.sig}>
                <button className={symbol === m.name ? 'on' : ''} onClick={() => (setSymbol(m.name), setMode('code'))}>
                  {m.sig}
                </button>
              </li>
            ))}
          </ul>
          {n.drift && (
            <p className="cv-drift">
              <b>드리프트</b>
              {n.drift}
            </p>
          )}
        </aside>
        <div className="cv-code" ref={scroller}>
          {mode === 'code' ? (
            <pre className="code">
              {toks.map((line, i) => {
                const ln = i + 1;
                const inRange = range && i >= range.start && i <= range.end;
                const cls = [inRange ? 'hl' : '', changed.add.has(ln) ? 'g-add' : '', changed.delBefore.has(ln) ? 'g-del' : ''].filter(Boolean).join(' ');
                return (
                  <div key={i} data-ln={ln} className={cls || undefined}>
                    <span className="ln">{ln}</span>
                    <span className="lc">
                      {line.length === 0 ? ' ' : line.map((t, j) => (t.t === 'txt' ? <Fragment key={j}>{t.v}</Fragment> : <span key={j} className={`t-${t.t}`}>{t.v}</span>))}
                    </span>
                  </div>
                );
              })}
            </pre>
          ) : (
            <pre className="code diff">
              {hunks(diff!, 4).map((l, i) => (
                <div key={i} className={l.op === '+' ? 'd-add' : l.op === '-' ? 'd-del' : l.op === '…' ? 'd-skip' : 'd-eq'}>
                  <span className="ln">{'b' in l && l.b ? l.b : 'a' in l && l.a ? l.a : ''}</span>
                  <span className="dg">{l.op === '…' ? '⋯' : l.op}</span>
                  <span className="lc">{l.text || ' '}</span>
                </div>
              ))}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
