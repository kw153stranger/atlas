// 작은 마크다운 렌더러 (HTML을 직접 넣지 않고 React 요소로 만든다).
// 제목·문단·목록·체크박스·인용·표·코드 블록, 인라인 **굵게**·`코드`·[링크](url)·[[위키 링크]]
import { Fragment, type ReactNode } from 'react';

type Props = { text: string; onLink?: (target: string) => void };

function inline(text: string, onLink?: (t: string) => void, key = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\]|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const k = `${key}-${i++}`;
    if (tok.startsWith('**')) out.push(<strong key={k}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith('`')) out.push(<code key={k}>{tok.slice(1, -1)}</code>);
    else if (tok.startsWith('[[')) {
      const [target, label] = tok.slice(2, -2).split('|');
      out.push(
        <button key={k} className="wikilink" onClick={() => onLink?.(target.trim())} title={`${target} 열기`}>
          {label ?? target}
        </button>,
      );
    } else {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok)!;
      const href = mm[2];
      if (/^https?:\/\//.test(href))
        out.push(
          <a key={k} href={href} target="_blank" rel="noreferrer">
            {mm[1]}
          </a>,
        );
      else
        out.push(
          <button key={k} className="wikilink" onClick={() => onLink?.(href)}>
            {mm[1]}
          </button>,
        );
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text, onLink }: Props) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === '') {
      i++;
      continue;
    }
    if (trimmed.startsWith('<!--')) {
      while (i < lines.length && !lines[i].includes('-->')) i++;
      i++;
      continue;
    }
    if (trimmed.startsWith('```')) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) body.push(lines[i++]);
      i++;
      blocks.push(<pre key={k++} className="md-code">{body.join('\n')}</pre>);
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (h) {
      const level = h[1].length;
      const content = inline(h[2], onLink, `h${k}`);
      blocks.push(
        level <= 1 ? <h3 key={k++}>{content}</h3> : level === 2 ? <h4 key={k++}>{content}</h4> : <h5 key={k++}>{content}</h5>,
      );
      i++;
      continue;
    }
    if (trimmed.startsWith('>')) {
      const body: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) body.push(lines[i++].trim().replace(/^>\s?/, ''));
      blocks.push(<blockquote key={k++}>{inline(body.join(' '), onLink, `q${k}`)}</blockquote>);
      continue;
    }
    if (trimmed.startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const r = lines[i++].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        if (r.every((c) => /^:?-+:?$/.test(c))) continue;
        rows.push(r);
      }
      const [head, ...body] = rows;
      blocks.push(
        <table key={k++} className="md-table">
          <thead>
            <tr>{head?.map((c, j) => <th key={j}>{inline(c, onLink, `th${j}`)}</th>)}</tr>
          </thead>
          <tbody>
            {body.map((r, ri) => (
              <tr key={ri}>{r.map((c, j) => <td key={j}>{inline(c, onLink, `td${ri}-${j}`)}</td>)}</tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    }
    const li = /^(\s*)([-*]|\d+\.)\s+(.*)$/;
    if (li.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: { text: string; depth: number; check: null | boolean }[] = [];
      while (i < lines.length && li.test(lines[i])) {
        const m = li.exec(lines[i])!;
        let t = m[3];
        let check: null | boolean = null;
        const cb = /^\[( |x|X)\]\s+(.*)$/.exec(t);
        if (cb) {
          check = cb[1] !== ' ';
          t = cb[2];
        }
        items.push({ text: t, depth: m[1].length >= 2 ? 1 : 0, check });
        i++;
      }
      const Tag = ordered ? 'ol' : 'ul';
      blocks.push(
        <Tag key={k++} className="md-list">
          {items.map((it, j) => (
            <li key={j} className={`${it.depth ? 'sub' : ''}${it.check !== null ? ' task' : ''}`}>
              {it.check !== null && <span className={`cb${it.check ? ' on' : ''}`} aria-label={it.check ? '완료' : '할 일'} />}
              {inline(it.text, onLink, `li${k}-${j}`)}
            </li>
          ))}
        </Tag>,
      );
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4}\s|```|>|\||\s*([-*]|\d+\.)\s)/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('<!--')
    )
      para.push(lines[i++].trim());
    if (para.length) blocks.push(<p key={k++}>{inline(para.join(' '), onLink, `p${k}`)}</p>);
    else i++;
  }
  return <div className="md">{blocks.map((b, j) => <Fragment key={j}>{b}</Fragment>)}</div>;
}
