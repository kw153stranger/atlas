// .atlas/ 폴더의 메모리 모델. 파일 구조를 그대로 따라가서 저장 시 원래 모양이 유지된다.

export type NodeKind = 'system' | 'external' | 'service' | 'component' | 'class';
export type EdgeKind = 'call' | 'event' | 'data' | 'depends';
export type Level = 0 | 1 | 2 | 3;
export type FmValue = string | number | boolean | FmValue[];
export type Frontmatter = Record<string, FmValue>;

export type Member = string | { sig: string; introduced_by?: string };

export interface AtlasNodeExt {
  kind?: NodeKind;
  level?: number;
  parent?: string;
  label?: string;
  summary?: string;
  wiki?: string;
  module?: string;
  stereotype?: string;
  members?: Member[];
  drift?: string;
  introduced_by?: string;
  code_status?: 'stub' | 'design';
  symbol?: string;
  [key: string]: unknown;
}

/** JSON Canvas 1.0 노드 + atlas 확장 필드 */
export interface CanvasNode {
  id: string;
  type: 'text' | 'file' | 'link' | 'group';
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
  text?: string;
  file?: string;
  url?: string;
  color?: string;
  atlas?: AtlasNodeExt;
  [key: string]: unknown;
}

export interface CanvasEdge {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide?: string;
  toSide?: string;
  fromEnd?: string;
  toEnd?: string;
  label?: string;
  color?: string;
  atlas?: { kind?: EdgeKind; level?: number; introduced_by?: string; note?: string; [key: string]: unknown };
  [key: string]: unknown;
}

export interface CanvasFile {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  [key: string]: unknown;
}

export interface MdDoc {
  path: string;
  meta: Frontmatter;
  body: string;
  hasFrontmatter: boolean;
}

export interface AtlasMeta {
  format?: string;
  name?: string;
  description?: string;
  repository?: string;
  stack?: string[];
  canvas?: string;
  agent?: { protocol?: string; name?: string; autonomy?: string };
  lenses?: string[];
  [key: string]: unknown;
}

/** .atlas/ 아래 파일 전체. 경로는 .atlas/ 기준 상대 경로 */
export interface AtlasProject {
  meta: AtlasMeta;
  metaRaw: string;
  canvasPath: string;
  canvas: CanvasFile;
  docs: Record<string, MdDoc>; // wiki/, decisions/, tasks/, sessions/, sources/, features/
  other: Record<string, string>; // log.md, .gitignore 등 그대로 보관
}

// ── 파생 뷰(화면용) ──────────────────────────────────────────────
export interface MemberView {
  sig: string;
  name: string;
  introduced_by?: string;
}

export interface NodeView {
  id: string;
  kind: NodeKind;
  level: Level;
  parent?: string;
  label: string;
  summary: string;
  wiki?: string;
  stereotype?: string;
  members: MemberView[];
  drift?: string;
  codePath?: string;
  codeStatus: 'linked' | 'stub' | 'design' | 'none';
  introduced_by?: string;
  abs: { x: number; y: number; w: number; h: number };
  raw: CanvasNode;
}

export interface EdgeView {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  level: Level;
  label: string;
  note?: string;
  introduced_by?: string;
}

export type TaskStatus = 'todo' | 'doing' | 'done' | 'blocked';

export interface Task {
  id: string;
  title: string;
  status: TaskStatus;
  node?: string;
  feature?: string;
  assignee?: string;
  created?: string;
  blockedBy?: string;
  body: string;
  path: string;
  introduced_by?: string;
}

export interface Decision {
  id: string;
  title: string;
  status: string;
  date?: string;
  nodes: string[];
  guardrails: string[];
  sources: string[];
  body: string;
  path: string;
  introduced_by?: string;
}

export interface Session {
  id: string;
  title: string;
  date?: string;
  agent?: string;
  nodes: string[];
  tasks: string[];
  decisions: string[];
  files: string[];
  autonomy?: string;
  tokensIn?: number;
  tokensOut?: number;
  result?: string;
  body: string;
  path: string;
  introduced_by?: string;
}

export interface Source {
  id: string;
  title: string;
  kind: string;
  location?: string;
  nodes: string[];
  added?: string;
  body: string;
  path: string;
  introduced_by?: string;
}

export interface Feature {
  id: string;
  title: string;
  steps: string[];
  body: string;
  path: string;
  introduced_by?: string;
}

export interface WikiPage {
  path: string;
  title: string;
  nodes: string[];
  body: string;
  introduced_by?: string;
}

export interface AtlasIndex {
  nodes: Map<string, NodeView>;
  order: string[];
  children: Map<string, string[]>;
  edges: EdgeView[];
  edgesByNode: Map<string, EdgeView[]>;
  wiki: Map<string, WikiPage>;
  decisions: Decision[];
  tasks: Task[];
  sessions: Session[];
  sources: Source[];
  features: Feature[];
}

export const LEVEL_NAMES = ['L0 시스템', 'L1 서비스·모듈', 'L2 컴포넌트·기능', 'L3 클래스'] as const;
export const KIND_NAMES: Record<NodeKind, string> = {
  system: '시스템',
  external: '외부 시스템',
  service: '서비스',
  component: '컴포넌트',
  class: '클래스',
};
export const EDGE_KIND_NAMES: Record<EdgeKind, string> = {
  call: '호출',
  event: '이벤트',
  data: '데이터',
  depends: '의존',
};
export const TASK_STATUS_NAMES: Record<TaskStatus, string> = {
  todo: '할 일',
  doing: '진행 중',
  done: '완료',
  blocked: '막힘',
};
