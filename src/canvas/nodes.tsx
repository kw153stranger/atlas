// 캔버스 노드: 컨테이너(시스템·서비스·컴포넌트), 클래스, 외부 시스템.
// 글자 크기는 월드 좌표 기준이고, 줌에 따른 상세도(LOD)는 CSS가 캔버스의 data-* 속성을 보고 정한다.
import { Fragment, memo, type MouseEvent } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { FlowNode, NodeData } from './flow';
import { KIND_NAMES, TASK_STATUS_NAMES } from '../atlas/types';
import { openCode } from '../state/store';
import { emit } from '../lib/bus';

const MARK_LABEL: Record<string, string> = {
  added: '추가 예정',
  modified: '수정 예정',
  deleted: '삭제 예정',
  impact: '영향 받음',
  changed: '방금 변경됨',
};

function Handles() {
  return (
    <>
      <Handle type="target" position={Position.Top} className="hc" isConnectable={false} />
      <Handle type="source" position={Position.Bottom} className="hc" isConnectable={false} />
      <Handle type="source" id="connect" position={Position.Right} className="h-connect" />
    </>
  );
}

function Badges({ d }: { d: NodeData }) {
  const c = d.counts;
  const items: [string, string][] = [];
  if (c.wiki) items.push(['b-wiki', '위키']);
  if (c.sources) items.push(['b-src', `자료 ${c.sources}`]);
  if (c.decisions) items.push(['b-dec', `결정 ${c.decisions}`]);
  if (c.tasks) items.push([`b-task ts-${d.taskStatus ?? 'none'}`, `일감 ${c.openTasks}/${c.tasks}`]);
  if (c.sessions) items.push(['b-ai', `AI ${c.sessions}`]);
  if (c.code) items.push(['b-code', `코드 ${c.code}`]);
  if (c.drift) items.push(['b-drift', `드리프트 ${c.drift}`]);
  if (items.length === 0) return null;
  return (
    <div className="badges">
      {items.map(([k, label]) => (
        <span key={k} className={`badge ${k}`}>
          {label}
        </span>
      ))}
    </div>
  );
}

function MarkTag({ d }: { d: NodeData }) {
  if (!d.mark) return null;
  return <span className={`mtag mt-${d.mark}`}>{MARK_LABEL[d.mark]}</span>;
}

/** 카멜 표기 이름을 대문자 앞에서 줄바꿈 가능하게 */
export function wbr(name: string) {
  const parts = name.split(/(?=[A-Z][a-z])/);
  return parts.map((p, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {p}
    </Fragment>
  ));
}

export const ContainerNode = memo(function ContainerNode({ data }: NodeProps<FlowNode>) {
  const v = data.view;
  return (
    <div className={`box k-${v.kind}`}>
      <div className="hdr">
        <div className="kicker">
          {KIND_NAMES[v.kind]}
          {data.step ? <span className="step">{data.step}</span> : null}
          <MarkTag d={data} />
        </div>
        <div className="title">{v.label}</div>
        {v.summary && <div className="sum">{v.summary}</div>}
        <Badges d={data} />
      </div>
      <Handles />
    </div>
  );
});

export const ExternalNode = memo(function ExternalNode({ data }: NodeProps<FlowNode>) {
  const v = data.view;
  return (
    <div className="box k-external">
      <div className="hdr">
        <div className="kicker">
          외부 시스템{data.step ? <span className="step">{data.step}</span> : null}
        </div>
        <div className="title">{v.label}</div>
        {v.summary && <div className="sum">{v.summary}</div>}
      </div>
      <Handles />
    </div>
  );
});

export const ClassNode = memo(function ClassNode({ id, data }: NodeProps<FlowNode>) {
  const v = data.view;
  const mm = data.memberMarks ?? {};
  const onMember = (e: MouseEvent, name: string) => {
    e.stopPropagation();
    emit('member-click', { nodeId: id, name });
    openCode(id, name);
  };
  const code =
    v.codeStatus === 'linked' ? '코드 연결됨' : v.codeStatus === 'stub' ? '코드 (예제 밖)' : '설계만 (코드 없음)';
  return (
    <div className={`cls cs-${v.codeStatus}`}>
      <div className="st">
        «{v.stereotype ?? 'class'}»{data.step ? <span className="step">{data.step}</span> : null}
        <MarkTag d={data} />
      </div>
      <div className="title">{wbr(v.label)}</div>
      <ul className="mem">
        {v.members.map((m) => (
          <li key={m.sig} className={mm[m.name] ? `mm-${mm[m.name]}` : undefined} onClick={(e) => onMember(e, m.name)} title="클릭하면 코드가 열립니다">
            {m.sig}
          </li>
        ))}
        {(data.ghostMembers ?? []).map((sig) => (
          <li key={'g' + sig} className="mm-added">
            + {sig}
          </li>
        ))}
      </ul>
      <div className="foot">
        <span className={`cstat cs-${v.codeStatus}`}>{code}</span>
        {data.counts.tasks > 0 && (
          <span className={`badge b-task ts-${data.taskStatus ?? 'none'}`}>
            일감 {data.counts.openTasks}/{data.counts.tasks}
            {data.taskStatus === 'blocked' ? ` · ${TASK_STATUS_NAMES.blocked}` : ''}
          </span>
        )}
        {data.counts.sessions > 0 && <span className="badge b-ai">AI {data.counts.sessions}</span>}
        {v.drift && <span className="badge b-drift">드리프트</span>}
      </div>
      <Handles />
    </div>
  );
});

export const nodeTypes = { container: ContainerNode, cls: ClassNode, external: ExternalNode };
