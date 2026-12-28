import { ChevronDown, Check, Link2, Clock, ChevronLeft, ChevronRight, CalendarDays, Lightbulb } from 'lucide-react';
import { RecommendationDetails, type RecommendationContent } from '../specification/RecommendationCard';
import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { api } from '../../api/projects';
import type { WorkspaceUser } from '../../api/workspace';
import { ActionButton, Button } from '../../components/Button';
import { AcceptButton } from '../../components/AcceptButton';
import { CopyButton } from '../../components/CopyButton';
import { analysisProviderName, groqZdr, zdrNotice } from '../../api/analysis';

const calendarDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });
const calendarMonth = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const dayMilliseconds = 86_400_000;

function calendarDay(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / dayMilliseconds;
}

export function ShareClientLink({ user, projectId }: { user: WorkspaceUser; projectId: string }) {
  const today = new Date();
  const todayDay = calendarDay(today);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [monthOffset, setMonthOffset] = useState(0);
  const [endDate, setEndDate] = useState<Date>();
  const [confirmed, setConfirmed] = useState(false);
  const days = endDate ? calendarDay(endDate) - todayDay : 0;
  const validEndDate = !!endDate && days >= 0;
  const month = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
  const monthLength = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const [copied, setCopied] = useState(false);
  const create = useMutation({
    mutationFn: (expiresAt: string) => api<{token: string; expires_at: string}>(user, `/client-links/project/${projectId}`, {
      method: 'POST', body: JSON.stringify({ expires_at: expiresAt }),
    }),
  });
  const clientOrigin = import.meta.env.VITE_CLIENT_LINK_ORIGIN || window.location.origin;
  const link = create.data ? new URL(`/client#${create.data.token}`, clientOrigin).href : '';
  return <section className="surface spec-panel client-share">
    <header className="client-share-header">
      <span className="client-share-icon"><Link2 size={20} aria-hidden="true" /></span>
      <div>
        <h3>Create a private link</h3>
        <p>Anyone with the link can answer this project’s current questions until it expires.</p>
      </div>
    </header>
    <div className="client-share-layout">
      <div className="client-share-controls">
        <div className="client-share-action-row">
          <div className="client-calendar-picker" onKeyDown={(event) => {
            if (event.key === 'Escape' && calendarOpen) {
              setCalendarOpen(false);
              document.getElementById('client-end-date-trigger')?.focus();
            }
          }}>
            <span id="client-end-date-label">End date of link</span>
            <Button id="client-end-date-trigger" variant="secondary" aria-expanded={calendarOpen}
              aria-controls={calendarOpen ? 'client-end-date-calendar' : undefined}
              aria-describedby="client-end-date-label" disabled={create.isPending}
              onClick={() => setCalendarOpen(!calendarOpen)}>
              <CalendarDays size={17} aria-hidden="true" />
              {endDate ? calendarDate.format(endDate) : 'Choose end date'}
            </Button>
            {calendarOpen && <fieldset id="client-end-date-calendar" className="client-link-calendar">
            <legend className="sr-only">Choose end date</legend>
            <div className="client-calendar-header">
              <Button variant="quiet" aria-label="Previous month" disabled={monthOffset === 0}
                onClick={() => setMonthOffset((offset) => offset - 1)}><ChevronLeft size={18} aria-hidden="true" /></Button>
              <strong aria-live="polite">{calendarMonth.format(month)}</strong>
              <Button variant="quiet" aria-label="Next month"
                onClick={() => setMonthOffset((offset) => offset + 1)}><ChevronRight size={18} aria-hidden="true" /></Button>
            </div>
            <div className="client-calendar-days">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) =>
                <span key={day} aria-hidden="true">{day}</span>)}
              {Array.from({ length: month.getDay() }, (_, index) => <span key={index} />)}
              {Array.from({ length: monthLength }, (_, index) => {
                const date = new Date(month.getFullYear(), month.getMonth(), index + 1);
                const offset = calendarDay(date) - todayDay;
                const selected = validEndDate && offset === days;
                const inRange = validEndDate && offset >= 0 && offset <= days;
                return <button key={index} type="button" aria-label={calendarDate.format(date)}
                  aria-current={offset === 0 ? 'date' : undefined} aria-pressed={selected}
                  data-in-range={inRange} data-range-start={inRange && offset === 0}
                  disabled={offset < 0}
                  onClick={() => { setEndDate(date); setConfirmed(false); }}>{index + 1}</button>;
              })}
            </div>
            <Button variant="secondary" disabled={!validEndDate} onClick={() => {
              setConfirmed(true);
              setCalendarOpen(false);
              document.getElementById('client-end-date-trigger')?.focus();
            }}>Done</Button>
            </fieldset>}
          </div>
          <Button variant="primary" disabled={!validEndDate || !confirmed || create.isPending}
            onClick={() => {
              if (!endDate) return;
              const expiry = new Date(endDate);
              expiry.setHours(23, 59, 59, 999);
              setCopied(false);
              create.mutate(expiry.toISOString());
            }}>
            {create.isPending ? <>Creating link <span className="client-calendar-loading" aria-hidden="true">...</span></> : 'Create link'}
          </Button>
        </div>
        <p className="client-calendar-note" role="status">
          {validEndDate && endDate
            ? `${confirmed ? 'Confirmed' : 'Selected'} · ${calendarDate.format(endDate)}`
            : 'The link expires at the end of the selected day.'}
        </p>
        {create.isError && <p role="alert">{create.error.message}</p>}
      </div>
      {create.data && <div key={create.data.token} className="form-field client-share-result">
        <label htmlFor="client-share-url">Private client link</label>
        <div className="client-link-copy">
          <input id="client-share-url" value={link} readOnly onFocus={(event) => event.currentTarget.select()} />
          <CopyButton aria-label="Copy private link" title="Copy private link" onCopy={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
              return true;
            } catch {
              setCopied(false);
              document.getElementById('client-share-url')?.focus();
              return false;
            }
          }} />
        </div>
        <div className="client-share-meta">
          <p><Clock size={15} aria-hidden="true" /> Expires {new Date(create.data.expires_at).toLocaleString()}.</p>
          <span role="status">{copied ? 'Link copied' : ''}</span>
        </div>
      </div>}
    </div>
    <span className="sr-only" role="status">{create.isPending ? 'Creating link.' : create.data ? 'Private client link ready.' : ''}</span>
  </section>;
}

type Item = { id: string; prompt: string; answer: string; suggestion?: RecommendationContent; statements?: string[] };
type Receipt = { answers: Item[]; analysis_queued: boolean };
type ClientReview = { title: string; run_id: string; revision: number; questions: Item[]; conflicts: Item[]; receipt?: Receipt };

export function ClientLink() {
  const { hash } = useLocation();
  const token = hash.slice(1);
  const headers = { Authorization: `Bearer ${token}` };
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [rejected, setRejected] = useState<Record<string, boolean>>({});
  const [selectedId, setSelectedId] = useState('');
  const [copiedSuggestion, setCopiedSuggestion] = useState('');

  const key = ['client-review', token];
  const valid = /^[A-Za-z0-9_-]{43}$/.test(token);
  const review = useQuery({
    queryKey: key, enabled: valid,
    queryFn: ({ signal }) => api<ClientReview>(null, '/client-links/answers', { headers, signal }),
  });
  const data = review.data;
  const conflicts = data?.conflicts ?? [];
  const items = conflicts.length ? conflicts : data?.questions ?? [];
  const selectedIndex = Math.max(0, items.findIndex((item) => item.id === selectedId));
  const item = items[selectedIndex];
  const answered = items.filter((entry) => (edits[entry.id] ?? entry.answer).trim()).length;
  const changed = items.filter((item) => item.id in edits && edits[item.id].trim() !== item.answer);
  const [submitted, setSubmitted] = useState<Receipt>();
  const [showAnswers, setShowAnswers] = useState(false);
  const save = useMutation({
    mutationFn: () => api<Receipt>(null, '/client-links/answers', {
      method: 'POST', headers, body: JSON.stringify({
        run_id: data?.run_id, revision: data?.revision, allow_external_processing: true,
        responses: conflicts.length ? [] : changed.map(({ id }) => ({ question_id: id, answer: edits[id].trim() || null })),
        clarifications: conflicts.length ? changed.filter(({ id }) => edits[id].trim())
          .map(({ id }) => ({ conflict_id: id, answer: edits[id].trim() })) : [],
      }),
    }),
  });
  useEffect(() => {
    if (!save.data) return;
    const result = save.data;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setSubmitted(result);
      return;
    }
    const timeout = window.setTimeout(() => setSubmitted(result), 650);
    return () => window.clearTimeout(timeout);
  }, [save.data]);
  const receipt = submitted ?? (save.isSuccess ? undefined : data?.receipt);
  const submitting = save.isPending || save.isSuccess;

  function applySuggestion(edit: boolean) {
    if (!item?.suggestion || save.isPending) return;
    const { id, suggestion } = item;
    setEdits((previous) => ({ ...previous, [id]: suggestion.explanation }));
    if (edit) {
      document.getElementById(`client-answer-${id}`)?.focus();
    } else if (items[selectedIndex + 1]) {
      const next = items[selectedIndex + 1];
      setSelectedId(next.id);
      requestAnimationFrame(() => document.getElementById(`client-answer-${next.id}`)?.focus());
    }
  }

  return <main className="page client-review-page">
    <section className="spec-workspace">
      <header className="client-review-header">
        <span className="brief-brand">briefready.</span>
        <h1>{data?.title ?? 'Client review'}</h1>
        <span className="client-review-header-label">Client review</span>
      </header>
      {receipt ? <section className="surface spec-panel client-submission action-motion-output" aria-labelledby="client-submission-title">
        <span className="client-share-icon"><Check className="action-motion-check" size={22} aria-hidden="true" /></span>
        <h2 id="client-submission-title" tabIndex={-1} ref={(element) => element?.focus()}>Answers submitted</h2>
        <p>{receipt.analysis_queued ? 'Your answers were saved and re-analysis was queued.' : 'Your answers were saved. The project owner can start re-analysis from the specification.'}</p>
        <Button variant="secondary" aria-expanded={showAnswers} aria-controls="client-submitted-answers"
          onClick={() => setShowAnswers(!showAnswers)}>{showAnswers ? 'Hide answers' : 'View answers'}</Button>
        <dl id="client-submitted-answers" className="client-list" data-project-reveal hidden={!showAnswers}>
          {receipt.answers.map((entry, index) => <div key={entry.id}><dt>{index + 1}. {entry.prompt}</dt><dd>{entry.answer}</dd></div>)}
        </dl>
      </section> : !valid || review.isError ? <p role="alert">{review.error?.message ?? 'This client link is invalid.'}</p>
        : review.isPending ? <p role="status">Loading questions…</p>
        : !item ? <p>There are no questions available right now.</p>
        : <form className="client-review-form" onSubmit={(e) => {
          e.preventDefault();
          if (!submitting) save.mutate();
        }}>
          <div className="client-review-grid">
            <nav className="surface spec-panel client-question-nav" aria-label="Questions">
              <div className="client-progress">
                <h2>Questions</h2>
                <p>{answered} of {items.length} answered</p>
                <progress aria-label="Questions answered" value={answered} max={items.length} />
              </div>
              <ol>
                {items.map((entry, index) => <li key={entry.id}>
                  <Button variant="quiet" aria-current={entry.id === item.id ? 'step' : undefined}
                    onClick={() => setSelectedId(entry.id)}>
                    <span className="client-question-number">{index + 1}</span>
                    <span className="client-question-title">{entry.prompt}</span>
                    {(edits[entry.id] ?? entry.answer).trim() && <Check size={16} aria-label="Answered" />}
                  </Button>
                </li>)}
              </ol>
            </nav>
            <section className="client-review-card" data-project-reveal aria-label="Question and answer list">
              {items.map((entry, index) => {
                const open = entry.id === item.id;
                const answerId = `client-answer-${entry.id}`;
                const panelId = `client-panel-${entry.id}`;
                return <section className="surface client-accordion-item" key={entry.id} data-open={open}>
                  <h3>
                    <button type="button" className="client-accordion-trigger" id={`client-question-${entry.id}`}
                      aria-expanded={open} aria-controls={panelId} onClick={() => setSelectedId(entry.id)}>
                      <span className="client-question-number">{index + 1}</span>
                      <span>{entry.prompt}</span>
                      <ChevronDown size={16} aria-hidden="true" />
                    </button>
                  </h3>
                  <div id={panelId} hidden={!open}>
                    {open && <div className="client-accordion-answer">
                      {entry.statements && <div className="conflict-evidence">
                        <blockquote>{entry.statements[0]}</blockquote>
                        <blockquote>{entry.statements[1]}</blockquote>
                      </div>}
                      <textarea id={answerId} aria-labelledby={`client-question-${entry.id}`}
                        rows={6} maxLength={4000} disabled={save.isPending}
                        placeholder="Enter your answer…" value={edits[entry.id] ?? entry.answer}
                        onChange={(e) => setEdits((old) => ({ ...old, [entry.id]: e.target.value }))} />
                    </div>}
                  </div>
                </section>;
              })}
            </section>
            <aside className="client-review-suggestion" aria-label="Suggestion for this question">
              {!item.suggestion ? <div className="surface spec-panel"><p>No suggestion for this question.</p></div>
                : rejected[item.id] ? <div className="surface spec-panel">
                  <p>Suggestion rejected.</p>
                  <Button variant="quiet" onClick={() => setRejected((old) => ({ ...old, [item.id]: false }))}>Undo reject</Button>
                </div> :
                <details className="client-suggestion-enter" key={item.id} open>
                  <summary className="button button--quiet client-suggestion-trigger">
                    <Lightbulb size={16} aria-hidden="true" /> Suggestion <ChevronDown size={16} aria-hidden="true" />
                  </summary>
                  <div className="spec-recommendation">
                    <RecommendationDetails item={item.suggestion} />
                    <div className="spec-actions">
                      <AcceptButton disabled={submitting} onAccept={() => applySuggestion(false)} />
                      <Button variant="quiet" disabled={save.isPending} onClick={() => applySuggestion(true)}>Modify</Button>
                      <Button variant="quiet" onClick={() => setRejected((old) => ({ ...old, [item.id]: true }))}>Reject</Button>
                      <Button variant="quiet" onClick={() => {
                        const suggestion = item.suggestion;
                        if (suggestion) void navigator.clipboard.writeText(`${suggestion.title}\n${suggestion.explanation}`)
                          .then(() => setCopiedSuggestion(item.id), () => setCopiedSuggestion('failed'));
                      }}>Copy suggestion</Button>
                    </div>
                    {copiedSuggestion === item.id && <span role="status">Suggestion copied.</span>}
                    {copiedSuggestion === 'failed' && <span role="status">Could not copy the suggestion.</span>}
                  </div>
                </details>}
            </aside>
          </div>
          {<>
            <p id="client-submit-processing" className="text-muted">Submitting sends your responses to {analysisProviderName} for re-analysis.</p>
            {groqZdr && <p>{zdrNotice}</p>}
          </>}
          {save.isError && <p role="alert">{save.error.message}</p>}
          <div className="client-review-footer">
            <ActionButton pending={save.isPending} pendingLabel="Sending answers…" motion="rocket" completed={save.isSuccess} type="submit" variant="primary" aria-describedby="client-submit-processing" disabled={!changed.length || save.isPending}>
              Send answers
            </ActionButton>
            <span role="status">{save.isPending ? 'Saving responses' : changed.length ? 'Unsaved changes' :
              save.isSuccess || answered ? 'All changes saved' : ''}</span>
          </div>
        </form>}
    </section>
  </main>;
}
