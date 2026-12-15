// 줄 단위 diff (공통 앞뒤를 잘라낸 뒤 LCS). 파일 보기와 변경 미리보기에서 쓴다.
export type DiffLine = { op: ' ' | '+' | '-'; text: string; a?: number; b?: number };

export function lineDiff(before: string, after: string): DiffLine[] {
  const A = before.split('\n');
  const B = after.split('\n');
  let start = 0;
  while (start < A.length && start < B.length && A[start] === B[start]) start++;
  let endA = A.length - 1;
  let endB = B.length - 1;
  while (endA >= start && endB >= start && A[endA] === B[endB]) {
    endA--;
    endB--;
  }
  const a = A.slice(start, endA + 1);
  const b = B.slice(start, endB + 1);
  const out: DiffLine[] = [];
  for (let i = 0; i < start; i++) out.push({ op: ' ', text: A[i], a: i + 1, b: i + 1 });
  if (a.length * b.length > 4_000_000) {
    a.forEach((t, i) => out.push({ op: '-', text: t, a: start + i + 1 }));
    b.forEach((t, i) => out.push({ op: '+', text: t, b: start + i + 1 }));
  } else {
    const dp: Uint32Array[] = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--)
      for (let j = b.length - 1; j >= 0; j--)
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) {
        out.push({ op: ' ', text: a[i], a: start + i + 1, b: start + j + 1 });
        i++;
        j++;
      } else if (j < b.length && (i === a.length || dp[i][j + 1] >= dp[i + 1][j])) {
        out.push({ op: '+', text: b[j], b: start + j + 1 });
        j++;
      } else {
        out.push({ op: '-', text: a[i], a: start + i + 1 });
        i++;
      }
    }
  }
  const tailA = endA + 2;
  const tailB = endB + 2;
  for (let k = 0; k < A.length - (endA + 1); k++) out.push({ op: ' ', text: A[endA + 1 + k], a: tailA + k, b: tailB + k });
  return out;
}

/** 바뀐 곳 주변만 남긴다 (앞뒤 context 줄) */
export function hunks(lines: DiffLine[], context = 3): (DiffLine | { op: '…'; text: string })[] {
  const keep = new Array(lines.length).fill(false);
  lines.forEach((l, i) => {
    if (l.op !== ' ') for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++) keep[k] = true;
  });
  const out: (DiffLine | { op: '…'; text: string })[] = [];
  let skipped = 0;
  lines.forEach((l, i) => {
    if (keep[i]) {
      if (skipped) out.push({ op: '…', text: `${skipped}줄 같음` });
      skipped = 0;
      out.push(l);
    } else skipped++;
  });
  if (skipped && out.length) out.push({ op: '…', text: `${skipped}줄 같음` });
  return out;
}

export function diffStat(lines: DiffLine[]) {
  return { add: lines.filter((l) => l.op === '+').length, del: lines.filter((l) => l.op === '-').length };
}
