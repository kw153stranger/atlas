// 떠 있는 엣지(floating edge): 노드 테두리끼리 잇는다. 수준(L0~L3)마다 선 굵기·라벨 크기가 다르다.
import { memo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  Position,
  useInternalNode,
  type EdgeProps,
  type InternalNode,
} from '@xyflow/react';
import type { FlowEdge, FlowNode } from './flow';
import { selectEdge } from '../state/store';

const SW = [24, 10, 4, 1.6]; // 선 굵기(월드 단위)

function center(n: InternalNode<FlowNode>) {
  const w = n.measured.width ?? n.width ?? 0;
  const h = n.measured.height ?? n.height ?? 0;
  const p = n.internals.positionAbsolute;
  return { x: p.x + w / 2, y: p.y + h / 2, w, h, px: p.x, py: p.y };
}

function intersection(a: ReturnType<typeof center>, b: ReturnType<typeof center>) {
  const w2 = a.w / 2;
  const h2 = a.h / 2;
  const xx1 = (b.x - a.x) / (2 * w2) - (b.y - a.y) / (2 * h2);
  const yy1 = (b.x - a.x) / (2 * w2) + (b.y - a.y) / (2 * h2);
  const k = 1 / (Math.abs(xx1) + Math.abs(yy1) || 1);
  const xx3 = k * xx1;
  const yy3 = k * yy1;
  return { x: w2 * (xx3 + yy3) + a.x, y: h2 * (-xx3 + yy3) + a.y };
}

function side(c: ReturnType<typeof center>, p: { x: number; y: number }): Position {
  const eps = 1.5;
  if (p.x <= c.px + eps) return Position.Left;
  if (p.x >= c.px + c.w - eps) return Position.Right;
  if (p.y <= c.py + eps) return Position.Top;
  return Position.Bottom;
}

function dash(kind: string, sw: number) {
  if (kind === 'event') return `${sw * 5} ${sw * 3}`;
  if (kind === 'data') return `${sw * 1.2} ${sw * 2.2}`;
  if (kind === 'depends') return `${sw * 3} ${sw * 3}`;
  return undefined;
}

export const AtlasEdge = memo(function AtlasEdge({ id, source, target, data, markerEnd, selected }: EdgeProps<FlowEdge>) {
  const s = useInternalNode<FlowNode>(source);
  const t = useInternalNode<FlowNode>(target);
  if (!s || !t || !data) return null;
  const a = center(s);
  const b = center(t);
  const p1 = intersection(a, b);
  const p2 = intersection(b, a);
  const [path, lx, ly] = getBezierPath({
    sourceX: p1.x,
    sourceY: p1.y,
    sourcePosition: side(a, p1),
    targetX: p2.x,
    targetY: p2.y,
    targetPosition: side(b, p2),
    curvature: 0.18,
  });
  const lvl = data.view.level;
  const sw = SW[lvl] * (selected ? 2 : data.hl ? 1.6 : 1);
  const style = {
    stroke: data.color,
    strokeWidth: sw,
    strokeDasharray: data.ghost ? `${sw * 4} ${sw * 2.5}` : dash(data.view.kind, sw),
  };
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} interactionWidth={[160, 60, 22, 8][lvl]} />
      {data.view.label && data.showLabel && (
        <EdgeLabelRenderer>
          <div
            className={`elabel nodrag nopan e-l${lvl} ek-${data.view.kind}${selected ? ' sel' : ''}${data.ghost ? ' ghost' : ''}${data.dim ? ' dim' : ''}${data.hl ? ' hl' : ''}`}
            style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}
            onClick={() => selectEdge(id)}
          >
            {data.view.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

export const edgeTypes = { atlas: AtlasEdge };
