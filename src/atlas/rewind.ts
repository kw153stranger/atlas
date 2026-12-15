// 특정 기능(introduced_by)으로 생긴 항목을 걷어내 "그 기능 전" 상태를 만든다.
// 시나리오 A는 포인트 환불 이전 상태에서 시작하고, 단계마다 걷어낸 항목을 하나씩 되돌려 놓는다.
import type { AtlasProject, CanvasEdge, CanvasNode, MdDoc, Member } from './types';

export interface RewindBundle {
  feature: string;
  nodes: CanvasNode[]; // 통째로 빠진 노드 (원래 모양)
  nodeOriginals: Record<string, CanvasNode>; // 멤버만 빠진 노드의 원래 모양
  edges: CanvasEdge[];
  docs: Record<string, MdDoc>; // 통째로 빠진 문서
  docOriginals: Record<string, MdDoc>; // 일부 블록만 빠진 문서의 원래 모양
  otherOriginals: Record<string, string>; // log.md 등
  code: Record<string, string>; // 통째로 빠진 코드 파일
  codeOriginals: Record<string, string>; // 일부 블록만 빠진 코드 파일의 원래 내용
}

const BEGIN_MD = (f: string) => new RegExp(`^\\s*<!--\\s*atlas:begin\\s+${f}\\s*-->\\s*$`);
const END_MD = /^\s*<!--\s*atlas:end\s*-->\s*$/;
const BEGIN_CODE = (f: string) => new RegExp(`^\\s*//\\s*@atlas-begin\\s+${f}\\b`);
const END_CODE = /^\s*\/\/\s*@atlas-end\b/;
const FILE_CODE = (f: string) => new RegExp(`^\\s*//\\s*@atlas-file\\s+${f}\\b`);

export function stripBlocks(text: string, begin: RegExp, end: RegExp): string {
  const out: string[] = [];
  let skipping = false;
  for (const line of text.split('\n')) {
    if (!skipping && begin.test(line)) {
      skipping = true;
      continue;
    }
    if (skipping) {
      if (end.test(line)) skipping = false;
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
}

const memberIntro = (m: Member) => (typeof m === 'string' ? undefined : m.introduced_by);

export function rewind(
  project: AtlasProject,
  code: Record<string, string>,
  feature: string,
): { project: AtlasProject; code: Record<string, string>; bundle: RewindBundle } {
  const bundle: RewindBundle = {
    feature,
    nodes: [],
    nodeOriginals: {},
    edges: [],
    docs: {},
    docOriginals: {},
    otherOriginals: {},
    code: {},
    codeOriginals: {},
  };

  const removed = new Set<string>();
  const nodes: CanvasNode[] = [];
  for (const n of project.canvas.nodes) {
    if (n.atlas?.introduced_by === feature || (n.atlas?.parent && removed.has(n.atlas.parent))) {
      bundle.nodes.push(n);
      removed.add(n.id);
      continue;
    }
    const members = n.atlas?.members;
    if (members?.some((m) => memberIntro(m) === feature)) {
      bundle.nodeOriginals[n.id] = n;
      nodes.push({ ...n, atlas: { ...n.atlas, members: members.filter((m) => memberIntro(m) !== feature) } });
    } else nodes.push(n);
  }
  const edges: CanvasEdge[] = [];
  for (const e of project.canvas.edges) {
    if (e.atlas?.introduced_by === feature || removed.has(e.fromNode) || removed.has(e.toNode)) bundle.edges.push(e);
    else edges.push(e);
  }

  const docs: Record<string, MdDoc> = {};
  for (const [path, d] of Object.entries(project.docs)) {
    if (d.meta.introduced_by === feature) {
      bundle.docs[path] = d;
      continue;
    }
    const body = stripBlocks(d.body, BEGIN_MD(feature), END_MD);
    if (body !== d.body) {
      bundle.docOriginals[path] = d;
      docs[path] = { ...d, body };
    } else docs[path] = d;
  }
  const other: Record<string, string> = {};
  for (const [path, text] of Object.entries(project.other)) {
    const next = path.endsWith('.md') ? stripBlocks(text, BEGIN_MD(feature), END_MD) : text;
    if (next !== text) bundle.otherOriginals[path] = text;
    other[path] = next;
  }

  const nextCode: Record<string, string> = {};
  for (const [path, text] of Object.entries(code)) {
    if (FILE_CODE(feature).test(text.split('\n')[0] ?? '')) {
      bundle.code[path] = text;
      continue;
    }
    const stripped = stripBlocks(text, BEGIN_CODE(feature), END_CODE);
    if (stripped !== text) bundle.codeOriginals[path] = text;
    nextCode[path] = stripped;
  }

  return {
    project: { ...project, canvas: { ...project.canvas, nodes, edges }, docs, other },
    code: nextCode,
    bundle,
  };
}
