import { clientLinksEnabled } from '../../api/workspace';
import { analysisProviderName, groqZdr, zdrNotice } from '../../api/analysis';
import { useEffect, useState } from 'react';
import { Link, useBlocker, useLocation } from 'react-router-dom';
import type { Change, QuestionEntry } from '../../api/specification';
import { ActionButton, Button } from '../../components/Button';
import type { Copy } from './copy';
import { formatQuestion } from './copy';
import { Label } from './SpecificationPanel';

export function ClientQuestions({ entries, copy }: { entries: QuestionEntry[]; copy: Copy }) {
  const active = entries.filter((entry) => entry.current && !entry.answer?.trim());
  return (
    <>
      <div className="spec-heading">
        <div><h2>Client questions</h2><p>{clientLinksEnabled ? 'Share a private link to collect answers.' : 'Copy these questions to share with your client.'}</p></div>
        {!clientLinksEnabled && active.length > 0 && <Button onClick={() => copy(active.map(formatQuestion).join('\n\n'), 'Client questions')}>Copy all questions</Button>}
      </div>
      {active.length === 0 && <p className="surface spec-panel">There are no open questions in this analysis.</p>}
      <div className="client-list" data-project-reveal>
        {active.map((entry) => {
          const { question } = entry;
          return <article className="surface question-card" key={question.id}>
            <div className="question-meta">
              <Label value={question.priority} dimension="priority" />
              <span>Awaiting answer</span>
            </div>
            <h3>{question.question}</h3>
            <p>{question.reason}</p>
            <div className="spec-actions">
              {!clientLinksEnabled && <Button variant="quiet" onClick={() => copy(question.question, 'Question')}>Copy question</Button>}
              <Link className="button button--quiet" to={`?view=responses#${question.id}`}>Record response</Link>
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
  const active = entries.filter((entry) => entry.current);
  const responseNumbers = new Map(entries.map(({ question }, index) => [question.id, index + 1]));
  const unanswered = active.filter(({ answer }) => !answer?.trim());
  const received = entries.filter(({ answer }) => answer?.trim());
  const hasSavedAnswers = received.length > 0;
  const changed = unanswered.flatMap(({ question, answer }) => {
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

  const hasResponses = hasSavedAnswers || unanswered.some(({ question }) => edits[question.id]?.trim());
  const canReanalyze = canRerunWithoutAnswers || hasResponses;
  return (
    <>
      <div className="spec-heading"><div><h2>Client responses</h2><p>Review submitted answers or record a response.</p></div></div>
      {hasSavedAnswers && <section className="client-list" data-project-reveal aria-label="Received answers">
        <h3>Received answers</h3>
        {received.map(({ question, answer }) => <article className="surface question-card client-received" key={question.id}>
          <h3>{responseNumbers.get(question.id)}. {question.question}</h3>
          <p className="client-received-answer"><strong>Answer</strong><br />{answer}</p>
        </article>)}
      </section>}
      {unanswered.length === 0 && <p className="surface spec-panel">
        {hasSavedAnswers ? 'All current questions have saved answers.' : 'There are no open questions in this analysis.'}
      </p>}
      <div className="client-list" data-project-reveal>
        {unanswered.map(({ question }) => (
          <section className="surface question-card" key={question.id} id={question.id}>
            <div className="question-meta"><Label value={question.priority} dimension="priority" /><span>Awaiting answer</span></div>
            <h3><label htmlFor={`answer-${question.id}`}>{responseNumbers.get(question.id)}. {question.question}</label></h3>
            {question.follow_up && <>
              <div className="conflict-evidence">
                <figure><figcaption>First statement</figcaption><blockquote>{question.follow_up.previous_statement}</blockquote></figure>
                <figure><figcaption>Second statement</figcaption><blockquote>{question.follow_up.answer.quote}</blockquote>
                  <cite>Client response</cite></figure>
              </div>
              <p>{question.reason}</p>
            </>}
            <textarea id={`answer-${question.id}`} name={`answer-${question.id}`} autoComplete="off" maxLength={4000}
              value={edits[question.id] ?? ''} onChange={(event) => setEdits({ ...edits, [question.id]: event.target.value })}
              disabled={busy} rows={3} placeholder="Enter the client’s answer…" />
            {edits[question.id] && <Button variant="quiet" disabled={busy}
              onClick={() => setEdits({ ...edits, [question.id]: '' })}>Remove response</Button>}
          </section>
        ))}
      </div>
      {active.length > 0 && (
        <div className="surface spec-panel response-actions">
          <ActionButton pending={busy} pendingLabel="Saving…" motion="send" disabled={busy || !dirty} onClick={() => {
            void onSave(changed).then(() => setEdits({})).catch(() => {});
          }}>Save responses</ActionButton>
          {!canReanalyze && <p>Enter a client response to enable re-analysis.</p>}
          <form onSubmit={(event) => {
            event.preventDefault();
            void onRerun(changed).then(() => setEdits({})).catch(() => {});
          }}>
            <p id="response-processing-note">Re-analysis sends the request and saved client responses to {analysisProviderName}.</p>
            {groqZdr && <p className="text-muted">{zdrNotice}</p>}
            <ActionButton pending={busy} pendingLabel="Submitting…" motion="send" type="submit" variant="primary" aria-describedby="response-processing-note" disabled={busy || !canReanalyze}>
              Re-analyse responses
            </ActionButton>
          </form>
        </div>
      )}
    </>
  );
}
