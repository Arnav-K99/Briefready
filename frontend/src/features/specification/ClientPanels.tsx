import { useEffect, useState } from 'react';
import { Link, useBlocker, useLocation } from 'react-router-dom';
import type { Change, QuestionEntry } from '../../api/specification';
import { Button } from '../../components/Button';
import type { Copy } from './copy';
import { formatQuestion } from './copy';
import { Label } from './SpecificationPanel';

export function ClientQuestions({ entries, copy }: { entries: QuestionEntry[]; copy: Copy }) {
  const active = entries.filter((entry) => entry.current);
  const archived = entries.filter((entry) => !entry.current);
  return (
    <>
      <div className="spec-heading">
        <div><h2>Client questions</h2><p>Copy these questions to share with your client.</p></div>
        {active.length > 0 && <Button onClick={() => copy(active.map(formatQuestion).join('\n\n'), 'Client questions')}>Copy all questions</Button>}
      </div>
      {active.length === 0 && <p className="surface spec-panel">There are no open questions in this analysis.</p>}
      <div className="client-list">
        {[...active, ...archived].map((entry) => {
          const { question, current, answer } = entry;
          return <article className="surface question-card" key={question.id}>
            <div className="question-meta">
              <code>{question.id}</code><Label value={question.priority} dimension="priority" />
              <span>{current ? answer ? 'Answer saved' : 'Awaiting answer' : 'Previous question'}</span>
            </div>
            <h3>{question.question}</h3>
            <p>{question.reason}</p>
            <p className="question-reference">{question.related_requirement_ids.length > 0
              ? `Related requirements: ${question.related_requirement_ids.join(', ')}` : 'Project decision'}</p>
            <div className="spec-actions">
              <Button variant="quiet" onClick={() => copy(question.question, 'Question')}>Copy question</Button>
              <Link className="button button--quiet" to={`?view=responses#${question.id}`}>{answer ? 'Edit response' : 'Record response'}</Link>
            </div>
          </article>;
        })}
      </div>
    </>
  );
}

type Edits = Extract<Change, { kind: 'responses' }>['responses'];

export function ClientResponses({ entries, busy, canRerunWithoutAnswers, onSave, onRerun }: {
  entries: QuestionEntry[]; busy: boolean; canRerunWithoutAnswers: boolean;
  onSave: (edits: Edits) => Promise<void>; onRerun: (edits: Edits) => Promise<void>;
}) {
  const [edits, setEdits] = useState<Record<string, string>>({});
  const changed = entries.flatMap(({ question, answer }) => {
    const edited = edits[question.id];
    if (edited === undefined || edited === (answer ?? '')) return [];
    return [{ question_id: question.id, answer: edited.trim() ? edited : null }];
  });
  const dirty = changed.length > 0;
  const blocker = useBlocker(dirty && !busy);
  const { hash } = useLocation();

  useEffect(() => {
    if (hash) document.getElementById(`answer-${hash.slice(1)}`)?.focus();
  }, [hash]);

  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('Leave without saving your client responses?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const hasResponses = entries.some((entry) => entry.answer);
  const canReanalyze = canRerunWithoutAnswers || hasResponses || changed.some((item) => item.answer !== null);
  return (
    <>
      <div className="spec-heading"><div><h2>Client responses</h2><p>Record what the client said, then re-analyse to check which decisions their answers establish.</p></div></div>
      {entries.length === 0 && <p className="surface spec-panel">There are no questions to answer.</p>}
      <div className="client-list">
        {entries.map(({ question, answer, current }) => (
          <section className="surface question-card" key={question.id} id={question.id}>
            <div className="question-meta"><code>{question.id}</code><Label value={question.priority} dimension="priority" /><span>{current ? answer ? 'Answer saved' : 'Awaiting answer' : 'Previous question'}</span></div>
            <h3><label htmlFor={`answer-${question.id}`}>{question.question}</label></h3>
            <textarea id={`answer-${question.id}`} name={`answer-${question.id}`} autoComplete="off" maxLength={4000}
              value={edits[question.id] ?? answer ?? ''} onChange={(event) => setEdits({ ...edits, [question.id]: event.target.value })}
              disabled={busy} rows={3} placeholder="Enter the client’s answer…" />
            {(edits[question.id] ?? answer) && <Button variant="quiet" disabled={busy}
              onClick={() => setEdits({ ...edits, [question.id]: '' })}>Remove response</Button>}
          </section>
        ))}
      </div>
      {(entries.length > 0 || canReanalyze) && (
        <div className="surface spec-panel response-actions">
          <Button disabled={busy || !dirty} onClick={() => {
            void onSave(changed).then(() => setEdits({})).catch(() => {});
          }}>{busy ? 'Saving…' : 'Save responses'}</Button>
          <form onSubmit={(event) => {
            event.preventDefault();
            void onRerun(changed).then(() => setEdits({})).catch(() => {});
          }}>
            <label className="analysis-consent">
              <input type="checkbox" name="allowExternalProcessing" required disabled={busy || !canReanalyze} />
              <span>Send the request and saved client responses to NVIDIA for re-analysis.</span>
            </label>
            <Button type="submit" variant="primary" disabled={busy || !canReanalyze}>{busy ? 'Submitting…' : 'Re-analyse responses'}</Button>
          </form>
        </div>
      )}
    </>
  );
}
