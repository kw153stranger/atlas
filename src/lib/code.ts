// 코드 보기(L4) 도우미: 심볼 위치 찾기, 간단한 Java 구문 강조.
export function findSymbolRange(lines: string[], name: string): { start: number; end: number } | null {
  if (!name) return null;
  const esc = name.replace(/[$]/g, '\\$');
  const method = new RegExp(`^\\s*(?:@\\w+(?:\\([^)]*\\))?\\s+)*(?:(?:public|protected|private|static|final|abstract|synchronized|default)\\s+)*[\\w<>\\[\\],.?]+(?:\\s*<[^>]*>)?\\s+${esc}\\s*\\(`);
  const field = new RegExp(`(?:^|\\s)[\\w<>\\[\\],.?]+\\s+${esc}\\s*[;=,)]`);
  const any = new RegExp(`\\b${esc}\\b`);
  let at = lines.findIndex((l) => method.test(l) && !/\breturn\b|\bnew\b/.test(l));
  if (at < 0) at = lines.findIndex((l) => field.test(l));
  if (at < 0) at = lines.findIndex((l) => any.test(l));
  if (at < 0) return null;
  let start = at;
  while (start > 0) {
    const prev = lines[start - 1].trim();
    if (prev.startsWith('@') || prev.startsWith('*') || prev.startsWith('/**') || prev.startsWith('//')) start--;
    else break;
  }
  let end = at;
  if (lines[at].includes('{')) {
    let depth = 0;
    for (let i = at; i < lines.length; i++) {
      for (const ch of lines[i].replace(/"(?:\\.|[^"\\])*"/g, '""')) {
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
      }
      if (depth <= 0) {
        end = i;
        break;
      }
    }
  } else {
    let i = at;
    while (i < lines.length - 1 && !/[;{]\s*(\/\/.*)?$/.test(lines[i])) i++;
    end = i;
  }
  return { start, end };
}

export type Tok = { t: 'kw' | 'str' | 'com' | 'ann' | 'type' | 'num' | 'txt'; v: string };
const KW = new Set(
  'package import public private protected class record interface enum return if else new void final static throw throws try catch finally for while do this null true false extends implements var switch case default break continue super instanceof long int boolean double float char byte short'.split(' '),
);

/** 줄 단위 토큰화. 여러 줄 주석 상태를 넘겨받는다. */
export function tokenizeJava(lines: string[]): Tok[][] {
  const out: Tok[][] = [];
  let inBlock = false;
  for (const line of lines) {
    const toks: Tok[] = [];
    let i = 0;
    const push = (t: Tok['t'], v: string) => v && toks.push({ t, v });
    while (i < line.length) {
      if (inBlock) {
        const end = line.indexOf('*/', i);
        if (end < 0) {
          push('com', line.slice(i));
          i = line.length;
        } else {
          push('com', line.slice(i, end + 2));
          i = end + 2;
          inBlock = false;
        }
        continue;
      }
      const rest = line.slice(i);
      if (rest.startsWith('//')) {
        push('com', rest);
        break;
      }
      if (rest.startsWith('/*')) {
        inBlock = true;
        continue;
      }
      const str = /^"(?:\\.|[^"\\])*"?/.exec(rest);
      if (str && rest[0] === '"') {
        push('str', str[0]);
        i += str[0].length;
        continue;
      }
      const ann = /^@\w+/.exec(rest);
      if (ann) {
        push('ann', ann[0]);
        i += ann[0].length;
        continue;
      }
      const word = /^[A-Za-z_$][\w$]*/.exec(rest);
      if (word) {
        const w = word[0];
        push(KW.has(w) ? 'kw' : /^[A-Z]/.test(w) ? 'type' : 'txt', w);
        i += w.length;
        continue;
      }
      const num = /^\d[\d_]*(\.\d+)?L?/.exec(rest);
      if (num) {
        push('num', num[0]);
        i += num[0].length;
        continue;
      }
      push('txt', rest[0]);
      i++;
    }
    // 이웃한 txt 토큰 합치기
    const merged: Tok[] = [];
    for (const t of toks) {
      const last = merged[merged.length - 1];
      if (last && last.t === t.t && t.t === 'txt') last.v += t.v;
      else merged.push({ ...t });
    }
    out.push(merged);
  }
  return out;
}

/** 코드 파일이 없는 노드(스텁)를 위해 멤버 목록으로 뼈대를 만든다 */
export function stubCode(name: string, stereotype: string | undefined, members: string[]): string {
  const ann: Record<string, string> = {
    controller: '@RestController',
    service: '@Service',
    entity: '@Entity',
    handler: '@Component',
    client: '@FeignClient',
    domain: '@Component',
    repository: '',
    publisher: '@Component',
    event: '',
  };
  const head = ann[stereotype ?? ''] ?? '';
  const body = members
    .map((m) => (m.includes('(') ? `    public void ${m} {\n        // …\n    }` : `    private Object ${m.split(':')[0].trim()};`))
    .join('\n\n');
  return `// 예제에 코드 파일이 없는 클래스입니다. 지도 정보로 만든 뼈대입니다.\n${head ? head + '\n' : ''}public class ${name} {\n\n${body}\n}\n`;
}
