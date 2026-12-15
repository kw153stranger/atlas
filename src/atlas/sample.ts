// 앱에 함께 묶이는 예제: sample/commerce/.atlas/ 와 Java 코드
const atlasRaw = import.meta.glob('/sample/commerce/.atlas/**/*', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const dotRaw = import.meta.glob('/sample/commerce/.atlas/.gitignore', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const codeRaw = import.meta.glob('/sample/commerce/*-service/**/*.java', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const ATLAS_PREFIX = '/sample/commerce/.atlas/';
const CODE_PREFIX = '/sample/commerce/';

export function sampleAtlasFiles(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...atlasRaw, ...dotRaw })) out[k.slice(ATLAS_PREFIX.length)] = v;
  return out;
}

export function sampleCode(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(codeRaw)) out[k.slice(CODE_PREFIX.length)] = v;
  return out;
}
