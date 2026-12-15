// 과제 모드 화면: 진행자가 과제를 읽어 주고 '시작'을 누르면, 성공을 자동 감지하고 시간·조작 수·쉬움 점수를 남긴다.
import { useEffect, useState } from 'react';
import { endTask, rateTask, resetStudy, startTask, STUDY_TASKS, studyJson, useStudy } from '../scenario/study';
import { copyText } from './common';

const fmtTime = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const OUTCOME: Record<string, string> = { auto: '성공 (자동 감지)', self: '완료 (참가자 판단)', 'gave-up': '포기' };

export function StudyPanel() {
  const s = useStudy();
  const [now, setNow] = useState(performance.now());
  const [seq, setSeq] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState<null | boolean>(null);
  const [min, setMin] = useState(false);
  useEffect(() => {
    if (!s.running) return;
    setNow(performance.now());
    const t = window.setInterval(() => setNow(performance.now()), 250);
    return () => window.clearInterval(t);
  }, [s.running]);
  useEffect(() => {
    setSeq(null);
    setNote('');
  }, [s.pendingRating]);
  if (!s.open) return null;

  const task = STUDY_TASKS[s.current];
  const allDone = s.current >= STUDY_TASKS.length && !s.pendingRating;
  const resultOf = (id: string) => s.results.find((r) => r.id === id);

  return (
    <div className={`study float-card${min ? ' min' : ''}`} role="region" aria-label="과제 모드">
      <header>
        <span className="kicker">과제 모드 · 사용성 검증</span>
        <span className="grow" />
        <label className="pid">
          참가자
          <input value={s.participant} onChange={(e) => useStudy.setState({ participant: e.target.value.slice(0, 12) })} aria-label="참가자 번호" />
        </label>
        <button className="link" onClick={() => setMin(!min)}>
          {min ? '펼치기' : '접기'}
        </button>
        <button className="icon" onClick={() => useStudy.setState({ open: false })} aria-label="과제 모드 닫기">
          ×
        </button>
      </header>
      {!min && (
        <>
          {s.results.length === 0 && !s.running && s.current === 0 && (
            <p className="hint">
              진행자: 참가자에게 과제를 하나씩 읽어 주고 '시작'을 누른 뒤 지켜봅니다. 성공은 앱이 자동으로 감지합니다. 참가자가 끝났다고 하면 '완료', 막히면 '포기'. 결과는 이 브라우저에만 저장되니 끝나면 JSON으로 복사해 모으세요.
            </p>
          )}
          <ol className="study-list">
            {STUDY_TASKS.map((t, i) => {
              const r = resultOf(t.id);
              const cur = i === s.current && !allDone;
              return (
                <li key={t.id} className={`${cur ? 'cur' : ''}${r ? ` r-${r.outcome}` : ''}`}>
                  <button disabled={s.running} onClick={() => useStudy.setState({ current: i, pendingRating: null })} title={t.prompt}>
                    <span className="n">{i + 1}</span>
                    <span className="t">{t.title}</span>
                    {r && (
                      <span className="r">
                        {r.outcome === 'gave-up' ? '포기' : '✓'} {fmtTime(r.ms)}
                        {r.seq ? ` · ${r.seq}점` : ''}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>

          {task && !allDone && (
            <div className="task-card">
              <div className="kicker">
                과제 {s.current + 1}/{STUDY_TASKS.length} · {task.title}
              </div>
              <p className="prompt">{task.prompt}</p>
              <p className="obs">관찰할 것: {task.checks}</p>
              {s.pendingRating ? (
                <div className="rate">
                  <p>
                    <b>{OUTCOME[s.pendingRating.outcome]}</b> · {fmtTime(s.pendingRating.ms)} · 클릭 {s.pendingRating.clicks} · 휠 {s.pendingRating.wheels} · 키 {s.pendingRating.keys}
                    {s.pendingRating.searches ? ` · 검색 ${s.pendingRating.searches}` : ''}
                  </p>
                  <p className="q">참가자에게: "이 과제는 얼마나 쉬웠나요?" (1 매우 어려움 ~ 7 매우 쉬움)</p>
                  <div className="seq" role="radiogroup" aria-label="쉬움 점수">
                    {[1, 2, 3, 4, 5, 6, 7].map((v) => (
                      <button key={v} role="radio" aria-checked={seq === v} className={seq === v ? 'on' : ''} onClick={() => setSeq(v)}>
                        {v}
                      </button>
                    ))}
                  </div>
                  <input placeholder="메모 (헤맨 곳, 한 말)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="메모" />
                  <button className="primary-ink" disabled={seq === null} onClick={() => seq !== null && rateTask(seq, note)}>
                    저장하고 다음
                  </button>
                </div>
              ) : s.running ? (
                <div className="running">
                  <span className="timer">{fmtTime(Math.max(0, now - s.t0))}</span>
                  <span className="counts">
                    클릭 {s.counts.clicks} · 휠 {s.counts.wheels} · 키 {s.counts.keys}
                  </span>
                  <span className="grow" />
                  <button onClick={() => endTask('self')}>완료</button>
                  <button onClick={() => endTask('gave-up')}>포기</button>
                </div>
              ) : (
                <button className="primary-ink" onClick={() => startTask(s.current)}>
                  시작
                </button>
              )}
            </div>
          )}

          {allDone && (
            <div className="task-card">
              <div className="kicker">모든 과제 끝</div>
              <p>
                성공 {s.results.filter((r) => r.outcome !== 'gave-up').length}/{STUDY_TASKS.length} · 평균 쉬움 점수{' '}
                {s.results.length ? (s.results.reduce((a, r) => a + (r.seq ?? 0), 0) / s.results.length).toFixed(1) : '-'}
              </p>
              <textarea
                placeholder="마지막 질문: 줌·레이어·인스펙터 중 헷갈린 것, 실제로 쓰고 싶은 순간"
                value={s.comment}
                onChange={(e) => useStudy.setState({ comment: e.target.value })}
                rows={3}
                aria-label="마지막 의견"
              />
            </div>
          )}

          <footer>
            <button onClick={async () => setCopied(await copyText(studyJson()))}>{copied ? '복사했습니다' : '결과 JSON 복사'}</button>
            <button
              className="link"
              onClick={() => {
                resetStudy();
                setCopied(null);
              }}
            >
              처음부터
            </button>
          </footer>
          {copied === false && (
            <textarea className="copybox" readOnly value={studyJson()} rows={6} onFocus={(e) => e.currentTarget.select()} aria-label="결과 JSON (직접 복사)" />
          )}
        </>
      )}
    </div>
  );
}
