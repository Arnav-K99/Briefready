import { analysisProviderName } from '../../api/analysis';
import { useEffect, useId, useState } from 'react';
import type { AnalysisRun, Category, ClarificationAnswer, Contradiction } from '../../api/analysis';
import type { Project } from '../../api/projects';
import { Button } from '../../components/Button';

const categoryLabel: Record<Category, string> = {
  functional: 'Functionality',
  scope: 'Scope',
  deadline: 'Deadline',
  responsibility: 'Responsibility',
  data_privacy: 'Data and privacy',
  performance_availability: 'Performance and availability',
};

function sourceLabel(id: string, project: Project) {
  if (id === 'request') return 'Original client request';
  if (id.startsWith('document-')) return project.documents[Number(id.slice(9)) - 1]?.name ?? 'Supporting document';
  if (id.startsWith('response-')) return 'Client response';
  if (id.startsWith('update-')) return `Client update ${id.slice(7)}`;
  return id.startsWith('clarification-') ? `Client clarification ${id.slice(14)}` : id;
}

function ConflictCard({
  conflict, project, answer, savedAnswer, disabled, onChange,
}: {
  conflict: Contradiction;
  project: Project;
  answer: string;
  savedAnswer?: string;
  disabled: boolean;
  onChange: (answer: string) => void;
}) {
  const id = useId();
  const reason = conflict.follow_up?.reason ?? conflict.explanation;
  const question = conflict.follow_up?.question ?? conflict.question;

  return (
    <article className="surface conflict-card" aria-labelledby={`${id}-title`}>
      <header className="conflict-heading">
        <h3 id={`${id}-title`}>{categoryLabel[conflict.category]}</h3>
        <code translate="no">{conflict.id}</code>
      </header>
      <div className="conflict-evidence">
        {[conflict.first, conflict.second].map((statement, index) => (
          <figure key={index}>
            <figcaption>{index === 0 ? 'First statement' : 'Second statement'}</figcaption>
            <blockquote>{statement.quote}</blockquote>
            <cite>{sourceLabel(statement.source_id, project)}</cite>
          </figure>
        ))}
      </div>
      <p className="conflict-explanation">{savedAnswer && <><strong>Why it’s still open</strong>{' '}</>}{reason}</p>
      {conflict.requirement_ids.length > 0 && (
        <dl className="conflict-affected">
          <dt>Affected requirements</dt>
          <dd>{conflict.requirement_ids.map((ref) => {
            const title = conflict.affected_requirements.find((item) => item.id === ref)?.title;
            return title ? `${title} (${ref})` : ref;
          }).join(', ')}</dd>
        </dl>
      )}
      <div className="clarification-form">
        <p className="clarification-question" id={`${id}-question`}>{question}</p>
        <label htmlFor={`${id}-answer`}>Client’s clarification</label>
        <textarea
          id={`${id}-answer`}
          name={conflict.id}
          autoComplete="off"
          disabled={disabled}
          maxLength={4000}
          rows={3}
          aria-describedby={`${id}-question`}
          value={answer}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </article>
  );
}

export function ConflictForm({ run, project, busy, error, onSubmit }: {
  run: AnalysisRun; project: Project; busy: boolean; error: string | null;
  onSubmit: (answers: ClarificationAnswer[]) => void;
}) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const helpId = useId();
  const saved = run.saved_clarifications ?? {};
  const conflicts = run.result?.contradictions ?? [];
  const answers = conflicts.flatMap(({ id }) => {
    const answer = draft[id]?.trim();
    return answer && answer !== saved[id]?.trim() ? [{ conflict_id: id, answer }] : [];
  });
  const dirty = answers.length > 0;
  const canRecheck = dirty || run.clarification_count > 0;

  useEffect(() => {
    if (!dirty) return;
    function guard(event: BeforeUnloadEvent) { event.preventDefault(); }
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);

  return (
    <form className="conflict-workspace" onSubmit={(event) => {
      event.preventDefault();
      if (!busy && canRecheck) onSubmit(answers);
    }}>
      {conflicts.map((conflict) => (
        <ConflictCard key={conflict.id} conflict={conflict} project={project} disabled={busy}
          savedAnswer={saved[conflict.id]}
          answer={draft[conflict.id] ?? ''}
          onChange={(answer) => setDraft((previous) => ({ ...previous, [conflict.id]: answer }))} />
      ))}
      <div className="surface p-5">
        <p id={helpId}>Save the entered answers and send them with the request and previous clarifications to {analysisProviderName} for re-analysis.</p>
        <Button type="submit" variant="primary" className="mt-3" disabled={busy || !canRecheck} aria-describedby={helpId}>
          {busy ? 'Saving clarifications…' : 'Recheck saved clarifications'}
        </Button>
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </form>
  );
}
