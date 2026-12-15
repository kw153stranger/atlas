// 마크다운 프런트매터(YAML의 작은 부분집합) 읽기·쓰기.
// 지원: key: 값 / key: [a, b] / key:\n  - 항목 / 숫자·불리언 / 큰따옴표 문자열.
// 원래 파일이 인라인 목록이었는지 블록 목록이었는지 기억해서, 저장해도 모양이 바뀌지 않게 한다.
import type { FmValue, Frontmatter, MdDoc } from './types';

export type FmStyle = Record<string, 'inline' | 'block'>;
const styles = new WeakMap<Frontmatter, FmStyle>();

const NUM = /^-?(0|[1-9]\d*)(\.\d+)?$/;

function parseScalar(raw: string): FmValue {
  const s = raw.trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try {
      return JSON.parse(s) as string;
    } catch {
      return s.slice(1, -1);
    }
  }
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) return s.slice(1, -1).replace(/''/g, "'");
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (NUM.test(s)) return Number(s);
  return s;
}

function splitInline(inner: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q: string | null = null;
  for (const ch of inner) {
    if (q) {
      cur += ch;
      if (ch === q) q = null;
    } else if (ch === '"' || ch === "'") {
      q = ch;
      cur += ch;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim() !== '' || out.length > 0) out.push(cur);
  return out.map((x) => x.trim()).filter((x) => x !== '');
}

export function parseFrontmatter(src: string): { meta: Frontmatter; style: FmStyle } {
  const meta: Frontmatter = {};
  const style: FmStyle = {};
  const lines = src.split('\n');
  let listKey: string | null = null;
  for (const line of lines) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    const item = /^\s+-\s?(.*)$/.exec(line);
    if (item && listKey) {
      (meta[listKey] as FmValue[]).push(parseScalar(item[1]));
      continue;
    }
    const kv = /^([A-Za-z0-9_\-.]+):(?:\s(.*))?$/.exec(line);
    if (!kv) continue;
    const key = kv[1];
    const rest = (kv[2] ?? '').trim();
    listKey = null;
    if (rest === '') {
      meta[key] = [];
      style[key] = 'block';
      listKey = key;
    } else if (rest.startsWith('[') && rest.endsWith(']')) {
      meta[key] = splitInline(rest.slice(1, -1)).map(parseScalar);
      style[key] = 'inline';
    } else {
      meta[key] = parseScalar(rest);
    }
  }
  styles.set(meta, style);
  return { meta, style };
}

const SIMPLE = /^[\w\-./@]+$/;

function scalarOut(v: FmValue): string {
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `[${v.map(scalarOut).join(', ')}]`;
  const s = v;
  const needsQuote =
    s === '' ||
    s !== s.trim() ||
    /^[[\]{}"'!&*#?|>%@`,-]/.test(s) ||
    s.includes(': ') ||
    s.includes(' #') ||
    s.endsWith(':') ||
    s === 'true' ||
    s === 'false' ||
    s === 'null' ||
    NUM.test(s) ||
    s.includes('\n');
  return needsQuote ? JSON.stringify(s) : s;
}

export function stringifyFrontmatter(meta: Frontmatter, style?: FmStyle): string {
  const st = style ?? styles.get(meta) ?? {};
  const out: string[] = [];
  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      const simple = value.every((x) => typeof x !== 'object' && SIMPLE.test(String(x)));
      const inlineLen = value.map((x) => String(x)).join(', ').length;
      const mode = st[key] ?? (simple && inlineLen <= 80 ? 'inline' : 'block');
      if (value.length === 0) out.push(mode === 'block' ? `${key}:` : `${key}: []`);
      else if (mode === 'inline') out.push(`${key}: [${value.map(scalarOut).join(', ')}]`);
      else {
        out.push(`${key}:`);
        for (const x of value) out.push(`  - ${scalarOut(x)}`);
      }
    } else out.push(`${key}: ${scalarOut(value)}`);
  }
  return out.join('\n');
}

export function parseMd(path: string, text: string): MdDoc {
  const norm = text.replace(/\r\n/g, '\n');
  if (norm.startsWith('---\n')) {
    const end = norm.indexOf('\n---\n', 3);
    const endAtEof = end < 0 && norm.endsWith('\n---') ? norm.length - 4 : -1;
    const stop = end >= 0 ? end : endAtEof;
    if (stop >= 0) {
      const fm = norm.slice(4, stop);
      const body = end >= 0 ? norm.slice(end + 5) : '';
      const { meta } = parseFrontmatter(fm);
      return { path, meta, body, hasFrontmatter: true };
    }
  }
  return { path, meta: {}, body: norm, hasFrontmatter: false };
}

export function stringifyMd(doc: MdDoc): string {
  const keys = Object.keys(doc.meta);
  if (!doc.hasFrontmatter && keys.length === 0) return doc.body;
  const fm = stringifyFrontmatter(doc.meta);
  return `---\n${fm}${fm ? '\n' : ''}---\n${doc.body}`;
}

/** 프런트매터를 바꾼 새 문서. 원래 목록 모양(style)을 이어받는다. */
export function withMeta(doc: MdDoc, patch: Frontmatter): MdDoc {
  const meta: Frontmatter = { ...doc.meta };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete meta[k];
    else meta[k] = v;
  }
  const st = styles.get(doc.meta);
  if (st) styles.set(meta, { ...st });
  return { ...doc, meta, hasFrontmatter: true };
}

export function fmString(v: FmValue | undefined): string | undefined {
  if (v === undefined) return undefined;
  if (Array.isArray(v)) return v.join(', ');
  return String(v);
}

export function fmList(v: FmValue | undefined): string[] {
  if (v === undefined || v === '') return [];
  if (Array.isArray(v)) return v.map((x) => String(x));
  return [String(v)];
}

export function fmNumber(v: FmValue | undefined): number | undefined {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && NUM.test(v)) return Number(v);
  return undefined;
}
