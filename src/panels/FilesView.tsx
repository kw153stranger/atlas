// .atlas 파일 보기: 지도·위키·결정·일감·AI 기록이 실제로 어떤 파일로 저장되는지 보여 주고, 바뀐 곳을 비교한다.
// Chromium에서 로컬로 실행하면 실제 폴더를 열고 저장할 수 있다 (File System Access API).
import { useMemo, useState } from 'react';
import { parseAtlas, serializeAtlas } from '../atlas/format';
import { diffStat, hunks, lineDiff } from '../lib/diff';
import { loadProject, toast, useApp } from '../state/store';
import { Empty } from './common';

type FsDir = {
  name: string;
  values(): AsyncIterable<FsDir | FsFile>;
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<FsDir>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<FsFile>;
  kind: 'directory';
};
type FsFile = {
  name: string;
  kind: 'file';
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(d: string): Promise<void>; close(): Promise<void> }>;
};

let handles: { root: FsDir | null; atlas: FsDir } | null = null;

async function walk(dir: FsDir, prefix: string, out: Record<string, string>) {
  for await (const h of dir.values()) {
    const p = prefix ? `${prefix}/${h.name}` : h.name;
    if (h.kind === 'directory') await walk(h, p, out);
    else if (!/\.(db|sqlite|png|jpe?g|gif|pdf|zip)$/i.test(h.name)) out[p] = await (await h.getFile()).text();
  }
}
async function dirOf(root: FsDir, path: string, create: boolean) {
  const parts = path.split('/');
  const name = parts.pop()!;
  let d = root;
  for (const part of parts) d = await d.getDirectoryHandle(part, { create });
  return { d, name };
}
async function readPath(root: FsDir, path: string) {
  const { d, name } = await dirOf(root, path, false);
  return (await (await d.getFileHandle(name)).getFile()).text();
}
async function writePath(root: FsDir, path: string, text: string) {
  const { d, name } = await dirOf(root, path, true);
  const w = await (await d.getFileHandle(name, { create: true })).createWritable();
  await w.write(text);
  await w.close();
}

async function openFolder() {
  const picker = (window as unknown as { showDirectoryPicker?: (o: object) => Promise<FsDir> }).showDirectoryPicker;
  if (!picker) {
    toast('이 브라우저는 폴더 열기를 지원하지 않습니다. Chrome·Edge에서 로컬로 실행하세요 (README 참고).');
    return;
  }
  try {
    const dir = await picker({ mode: 'readwrite' });
    let atlas = dir;
    let root: FsDir | null = null;
    try {
      atlas = await dir.getDirectoryHandle('.atlas');
      root = dir;
    } catch {
      /* 고른 폴더가 .atlas 자체 */
    }
    const files: Record<string, string> = {};
    await walk(atlas, '', files);
    if (!files['atlas.json']) throw new Error('atlas.json이 없습니다. 저장소 루트나 .atlas 폴더를 고르세요.');
    const project = parseAtlas(files);
    const code: Record<string, string> = {};
    if (root)
      for (const n of project.canvas.nodes)
        if (typeof n.file === 'string' && !n.file.startsWith('.atlas/')) {
          try {
            code[n.file] = await readPath(root, n.file);
          } catch {
            /* 없는 파일은 건너뛴다 */
          }
        }
    handles = { root, atlas };
    loadProject(project, code, 'folder', `폴더: ${dir.name}`);
    useApp.setState({ scenario: null });
    toast(`폴더를 열었습니다: 파일 ${Object.keys(files).length}개, 코드 ${Object.keys(code).length}개`);
  } catch (e) {
    const err = e as Error;
    if (err.name === 'AbortError') return;
    toast(err.name === 'SecurityError' ? '이 화면(임베드)에서는 폴더 접근이 막혀 있습니다. 로컬에서 실행하세요.' : `폴더를 열 수 없습니다: ${err.message}`);
  }
}

async function saveFolder() {
  if (!handles) {
    toast('먼저 "폴더 열기"로 저장소를 여세요.');
    return;
  }
  const s = useApp.getState();
  const files = serializeAtlas(s.project);
  let n = 0;
  try {
    for (const [p, t] of Object.entries(files)) {
      if (s.baseFiles[p] === t) continue;
      await writePath(handles.atlas, p, t);
      n++;
    }
    if (handles.root)
      for (const [p, t] of Object.entries(s.code)) {
        if (s.baseCode[p] === t) continue;
        await writePath(handles.root, p, t);
        n++;
      }
    useApp.setState({ baseFiles: files, baseCode: s.code });
    toast(n ? `저장했습니다: 파일 ${n}개` : '바뀐 파일이 없습니다');
  } catch (e) {
    toast(`저장하지 못했습니다: ${(e as Error).message}`);
  }
}

type Entry = { path: string; group: 'atlas' | 'code'; now: string | null; base: string | null };

export function FilesView() {
  const project = useApp((s) => s.project);
  const code = useApp((s) => s.code);
  const baseFiles = useApp((s) => s.baseFiles);
  const baseCode = useApp((s) => s.baseCode);
  const dataset = useApp((s) => s.dataset);
  const [only, setOnly] = useState(dataset !== 'stress');
  const [cur, setCur] = useState<string | null>(null);
  const [mode, setMode] = useState<'diff' | 'full'>('diff');
  const close = () => useApp.setState({ overlay: null });

  const entries = useMemo(() => {
    const files = serializeAtlas(project);
    const out: Entry[] = [];
    const paths = new Set([...Object.keys(files), ...Object.keys(baseFiles)]);
    for (const p of [...paths].sort()) out.push({ path: p, group: 'atlas', now: files[p] ?? null, base: dataset === 'stress' ? files[p] ?? null : baseFiles[p] ?? null });
    const cpaths = new Set([...Object.keys(code), ...Object.keys(baseCode)]);
    for (const p of [...cpaths].sort()) out.push({ path: p, group: 'code', now: code[p] ?? null, base: baseCode[p] ?? null });
    return out;
  }, [project, code, baseFiles, baseCode, dataset]);
  const changed = entries.filter((e) => e.now !== e.base);
  const list = only ? changed : entries;
  const sel = entries.find((e) => e.path === cur) ?? list[0];
  const isChanged = sel && sel.now !== sel.base;
  const lines = useMemo(() => (sel && isChanged ? lineDiff(sel.base ?? '', sel.now ?? '') : null), [sel, isChanged]);

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal files" role="dialog" aria-label=".atlas 파일">
        <header>
          <div>
            <div className="kicker">저장 형식 atlas/0.1 · JSON Canvas 1.0 + 마크다운</div>
            <h2>.atlas 파일</h2>
          </div>
          <span className="grow" />
          <button onClick={() => void openFolder()} title="Chromium에서 로컬로 실행할 때만 동작">
            폴더 열기
          </button>
          <button onClick={() => void saveFolder()} disabled={!handles} title={handles ? '바뀐 파일만 씁니다' : '폴더를 연 뒤에 쓸 수 있습니다'}>
            폴더에 저장
          </button>
          <button className="icon" onClick={close} aria-label="닫기">
            ×
          </button>
        </header>
        <div className="files-main">
          <aside>
            <div className="seg">
              <button className={only ? 'on' : ''} onClick={() => setOnly(true)}>
                바뀐 파일 {changed.length}
              </button>
              <button className={!only ? 'on' : ''} onClick={() => setOnly(false)}>
                전체 {entries.length}
              </button>
            </div>
            {(['atlas', 'code'] as const).map((g) => {
              const items = list.filter((e) => e.group === g);
              if (!items.length) return null;
              return (
                <div key={g} className="fgroup">
                  <div className="kicker">{g === 'atlas' ? '.atlas/' : '코드 (저장소)'}</div>
                  <ul>
                    {items.map((e) => {
                      const st = e.now === null ? 'del' : e.base === null ? 'add' : e.now !== e.base ? 'mod' : '';
                      return (
                        <li key={e.path}>
                          <button className={`${sel?.path === e.path ? 'on' : ''} f-${st}`} onClick={() => setCur(e.path)} title={e.path}>
                            <span className="fs">{st === 'add' ? '+' : st === 'del' ? '−' : st === 'mod' ? '~' : ''}</span>
                            <span className="fp">{g === 'code' ? e.path.split('/').pop() : e.path}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
            {list.length === 0 && <Empty>아직 바뀐 파일이 없습니다. 지도를 고치거나 에이전트 작업을 승인하면 여기 나타납니다.</Empty>}
          </aside>
          <section className="fview">
            {sel ? (
              <>
                <div className="fhead">
                  <span className="mono">
                    {sel.group === 'atlas' ? '.atlas/' : ''}
                    {sel.path}
                  </span>
                  {sel.path === 'index.md' && <span className="tag">저장할 때 자동 생성</span>}
                  <span className="grow" />
                  {isChanged && lines && (
                    <div className="seg">
                      <button className={mode === 'diff' ? 'on' : ''} onClick={() => setMode('diff')}>
                        바뀐 곳 <span className="add">+{diffStat(lines).add}</span> <span className="del">−{diffStat(lines).del}</span>
                      </button>
                      <button className={mode === 'full' ? 'on' : ''} onClick={() => setMode('full')}>
                        전체
                      </button>
                    </div>
                  )}
                </div>
                <pre className="code plain">
                  {isChanged && lines && mode === 'diff'
                    ? hunks(lines, 3).map((l, i) => (
                        <div key={i} className={l.op === '+' ? 'd-add' : l.op === '-' ? 'd-del' : l.op === '…' ? 'd-skip' : 'd-eq'}>
                          <span className="dg">{l.op === '…' ? '⋯' : l.op}</span>
                          <span className="lc">{l.text || ' '}</span>
                        </div>
                      ))
                    : (sel.now ?? sel.base ?? '').split('\n').map((l, i) => (
                        <div key={i}>
                          <span className="ln">{i + 1}</span>
                          <span className="lc">{l || ' '}</span>
                        </div>
                      ))}
                </pre>
              </>
            ) : (
              <Empty>파일을 고르세요.</Empty>
            )}
          </section>
        </div>
        <footer className="hint">
          지도는 canvas/main.canvas(한 줄에 노드·연결 하나), 지식은 마크다운 파일 하나씩입니다. 사람이 읽고 Git으로 리뷰할 수 있고, Obsidian 같은 JSON Canvas 도구로도 열립니다. 검색 색인(atlas.db)은 저장하지 않고 다시 만듭니다.
        </footer>
      </div>
    </div>
  );
}
