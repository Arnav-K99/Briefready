import type { FormEvent } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import type { Category, Contradiction } from '../../api/analysis';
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

export function ConflictCard({
  conflict, project, pending, disabled, error, onSubmit,
}: {
  conflict: Contradiction;
  project: Project;
  pending: boolean;
  disabled: boolean;
  error: string | null;
  onSubmit: (answer: string) => void;
}) {
  const id = useId();
  const [answer, setAnswer] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const hasDraft = Boolean(answer);

  useEffect(() => {
    if (!hasDraft) return;
    function guard(event: BeforeUnloadEvent) { event.preventDefault(); }
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [hasDraft]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!answer.trim()) {
      field.current?.setCustomValidity('Enter the client’s clarification.');
      field.current?.reportValidity();
      return;
    }
    onSubmit(answer);
  }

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
      <p className="conflict-explanation">{conflict.explanation}</p>
      {conflict.requirement_ids.length > 0 && (
        <dl className="conflict-affected">
          <dt>Affected requirements</dt>
          <dd>{conflict.requirement_ids.map((ref) => {
            const title = conflict.affected_requirements.find((item) => item.id === ref)?.title;
            return title ? `${title} (${ref})` : ref;
          }).join(', ')}</dd>
        </dl>
      )}
      <form className="clarification-form" onSubmit={submit}>
        <p className="clarification-question" id={`${id}-question`}>{conflict.question}</p>
        <label htmlFor={`${id}-answer`}>Client’s clarification</label>
        <textarea
          ref={field}
          id={`${id}-answer`}
          name="answer"
          autoComplete="off"
          required
          maxLength={4000}
          rows={3}
          aria-describedby={`${id}-question ${id}-submit-help`}
          value={answer}
          onChange={(event) => {
            event.currentTarget.setCustomValidity('');
            setAnswer(event.target.value);
          }}
        />
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="clarification-actions">
          <p id={`${id}-submit-help`}>Submitting sends the request and clarification to NVIDIA for re-analysis.</p>
          <Button type="submit" variant="primary" disabled={disabled}>
            {pending ? 'Submitting clarification…' : 'Submit clarification'}
          </Button>
        </div>
      </form>
    </article>
  );
}
