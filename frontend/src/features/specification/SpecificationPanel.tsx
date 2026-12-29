import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, CircleCheck, CircleHelp, CircleMinus, RefreshCw } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { SourcePreview } from '../intake/SourcePreview';
import type { Project } from '../../api/projects';
import type { Change, Evidence, Priority, Recommendation, Review, Specification, Status } from '../../api/specification';
import { Button } from '../../components/Button';
import { CopyButton } from '../../components/CopyButton';
import type { Copy } from './copy';
import { checklistFeatures, checklistGroups, formatChecklist, formatRecommendation, formatRequirement, formatRequirements, formatSpecification } from './copy';
import { RecommendationCard } from './RecommendationCard';

const byStatus: Status[] = ['confirmed', 'unclear', 'missing'];
const statusDetails = {
  confirmed: { title: 'Confirmed', description: 'Confirmed decisions', Icon: CircleCheck },
  unclear: { title: 'Unclear', description: 'Needs review', Icon: CircleHelp },
  missing: { title: 'Missing', description: 'No answer in the source', Icon: CircleMinus },
};
const byPriority: Priority[] = ['high', 'medium', 'low'];
const issueLabels = { ambiguity: 'Ambiguity', unsupported: 'Unsupported interpretation', incomplete: 'Incomplete interpretation' };

export function Label({ value, dimension }: { value: Status | Priority; dimension?: 'priority' | 'criticality' }) {
  return <span className={`spec-label spec-label--${value}`}>{value}{dimension ? ` ${dimension}` : ''}</span>;
}

function EvidenceQuote({ evidence, project }: { evidence: Evidence; project: Project }) {
  const { source_id, quote } = evidence;
  const label = source_id === 'request' ? 'Original client request'
    : source_id.startsWith('REC-') ? 'Accepted recommendation'
    : source_id.startsWith('document-') ? project.documents[Number(source_id.slice(9)) - 1]?.name ?? 'Supporting document'
    : source_id.startsWith('response-') ? 'Client response'
    : source_id.startsWith('update-') ? 'Client update' : 'Client clarification';
  return <figure className="requirement-quote"><blockquote>{quote}</blockquote><figcaption>{label}</figcaption></figure>;
}

function RecommendationList({ items, reviews, questionId, onEdit, busy, copy }: {
  items: Recommendation[]; reviews: Record<string, Review>; onEdit: (change: Change) => void;
  questionId?: string; busy: boolean; copy: Copy;
}) {
  return items.map((item) => <RecommendationCard key={item.id} item={item} review={reviews[item.id]}
    onReview={(value) => onEdit({ kind: 'recommendation', recommendation_id: item.id, ...value })}
    onUseAsResponse={questionId ? (answer) => onEdit({
      kind: 'responses', responses: [{ question_id: questionId, answer }],
    }) : undefined}
    busy={busy} onCopy={() => copy(formatRecommendation(item, reviews[item.id]), 'Recommendation')} />);
}

export function SpecificationPanel({ spec, project, busy, onEdit, onRerun, copy }: {
  spec: Specification; project: Project; busy: boolean; onEdit: (change: Change) => void;
  onRerun: () => void; copy: Copy;
}) {
  const { requirements, issues, resolutions, recommendations } = spec.analysis;
  const features = checklistFeatures(spec);
  const suggestedTargets = new Set(recommendations.map((item) => item.requirement_id));
  const ambiguityCount = issues.filter((issue) => issue.issue_type === 'ambiguity').length;
  const questions = spec.questions.filter((item) => item.current);
  const replacedQuestions = new Set(questions.map(({ question }) => question.follow_up?.previous_question_id));
  const answered = spec.questions.filter(({ question, answer }) => answer?.trim() && !replacedQuestions.has(question.id));
  const unanswered = questions.filter(({ answer }) => !answer?.trim());
  const followups = unanswered.flatMap(({ question }) => question.follow_up ? [question] : []);
  const [filter, setFilter] = useState<Status | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const revealed = useRef(false);
  const pendingMove = useRef<{ id: string; top: number; previous: Specification } | null>(null);

  function editWithMotion(change: Change) {
    if (change.kind === 'recommendation' && change.state === 'considered') {
      const id = recommendations.find((tip) => tip.id === change.recommendation_id)?.requirement_id;
      const card = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-requirement-id]') ?? [])
        .find((element) => element.dataset.requirementId === id);
      if (id && card) pendingMove.current = { id, top: card.getBoundingClientRect().top, previous: spec };
    }
    onEdit(change);
  }

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cards = Array.from(list.querySelectorAll<HTMLElement>('[data-requirement-id]'));
    const easing = 'cubic-bezier(0.16, 1, 0.3, 1)';
    if (!revealed.current) {
      revealed.current = true;
      const stagger = Math.min(55, 500 / Math.max(cards.length - 1, 1));
      cards.forEach((card, index) => card.animate(
        [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
        { duration: 220, delay: index * stagger, easing, fill: 'backwards' },
      ));
    }
    const move = pendingMove.current;
    if (!move || move.previous === spec) return;
    const confirmed = spec.analysis.requirements.some((item) => item.id === move.id && item.status === 'confirmed');
    if (confirmed && filter && filter !== 'confirmed') {
      setFilter(null);
      return;
    }
    pendingMove.current = null;
    const card = cards.find((element) => element.dataset.requirementId === move.id);
    if (!confirmed || !card) return;
    const offset = move.top - card.getBoundingClientRect().top;
    card.animate(
      [{ transform: `translateY(${offset}px)`, opacity: .7 }, { transform: 'none', opacity: 1 }],
      { duration: 380, easing },
    );
  }, [spec, filter]);
  const groups = byStatus.map((status) => {
    const records = requirements.filter((item) => item.status === status && (
      status !== 'unclear' || !followups.some((question) =>
        question.related_requirement_ids.includes(item.id) || question.follow_up?.answer.source_id === item.evidence.source_id)
    ));
    const gaps = unanswered.filter(({ question }) => question.status === status);
    const linked = new Set(gaps.flatMap(({ question }) => question.related_requirement_ids));
    return { status, records, gaps, count: gaps.length + records.filter((item) => !linked.has(item.id)).length };
  });
  const visibleGroups = filter ? groups.filter(({ status }) => status === filter) : groups;
  const hasVisibleItems = (!filter && answered.length > 0) || visibleGroups.some(({ records, gaps }) => records.length || gaps.length);
  const available = requirements.length > 0 || questions.length > 0;
  return (
    <>
      <div className="spec-heading spec-compact-heading">
        <h2>Specification</h2>
        <div className="flex flex-wrap gap-2">
          <CopyButton iconSize={16} aria-label="Copy specification" onCopy={() => copy(formatSpecification(spec), 'Specification')}>Copy</CopyButton>
          <Button disabled={busy} aria-label="Re-analyse specification" onClick={onRerun}>
            <RefreshCw size={16} aria-hidden="true" />Re-analyse
          </Button>
          <Link className="button button--primary" to="?view=brief">Project Brief<ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
      </div>
      <div className="spec-status-overview spec-compact-filters" role="group" aria-label="Filter requirements by status">
        {groups.map(({ status, count }) => {
          const { title, Icon } = statusDetails[status];
          return <button className="spec-status-filter" type="button" data-status={status} key={status}
            aria-pressed={filter === status} aria-controls="requirements-list"
            onClick={() => setFilter(filter === status ? null : status)}>
            <span className="spec-status-symbol"><Icon size={19} aria-hidden="true" /></span>
            <span className="spec-status-copy"><strong>{title}</strong></span>
            <span className="spec-status-count" aria-label={`${count} items`}>{count}</span>
          </button>;
        })}
      </div>
      <div className="spec-grid">
        <section className="surface spec-panel" aria-labelledby="requirements-title">
          <div className="spec-panel-heading"><h3 id="requirements-title">User requirements</h3>
            {available && <Button variant="quiet" onClick={() => copy(formatRequirements(spec), 'User requirements')}>Copy all requirements</Button>}
          </div>
          {filter && <Button variant="quiet" onClick={() => setFilter(null)}>Show all statuses</Button>}
          <div id="requirements-list" ref={listRef}>
          {!hasVisibleItems && <p className="text-muted mt-3">{filter
            ? `No ${filter} items in this specification.` : 'No requirements or open decisions were found.'}</p>}
          {visibleGroups.map(({ status, records, gaps, count }) => {
            if (!records.length && !gaps.length) return null;
            return (
              <section className="requirement-group" key={status} aria-label={statusDetails[status].title}>
                <h4>{statusDetails[status].title} <span className="requirement-group-count">{count}</span></h4>
                {records.map((item) => {
                  const issue = issues.find((candidate) => candidate.requirement_id === item.id);
                  const related = unanswered.filter(({ question }) => question.related_requirement_ids.includes(item.id));
                  return (
                    <details className="requirement-card" data-status={status} data-requirement-id={item.id} key={item.id}>
                      <summary>
                        <span className="requirement-summary">
                          <strong>{item.title}</strong>
                          {item.sub_features.length > 0 && <span className="requirement-sub-count">{item.sub_features.length} {item.sub_features.length === 1 ? 'sub-feature' : 'sub-features'}</span>}
                          {status === 'unclear' && suggestedTargets.has(item.id) && <span className="requirement-sub-count">View suggestion</span>}
                        </span>
                        <span className="summary-labels"><Label value={item.status} /><Label value={item.criticality} dimension="criticality" /><ChevronDown size={16} aria-hidden="true" /></span>
                      </summary>
                      <div className="requirement-content">
                        <p><strong>Reason:</strong> {status === 'confirmed' ? item.description : issue?.explanation ?? related[0]?.question.reason ?? item.description}</p>
                        <EvidenceQuote evidence={item.evidence} project={project} />
                        {status === 'confirmed' && issue && <p><strong>{issueLabels[issue.issue_type]}</strong> {issue.explanation}</p>}
                        {item.sub_features.length > 0 && <ul className="spec-subfeatures">{item.sub_features.map((feature) =>
                          <li key={feature.title}><strong>{feature.title}</strong><EvidenceQuote evidence={feature.evidence} project={project} /></li>,
                        )}</ul>}
                        {related.length > 0 && <div><strong>Client questions:</strong><ul className="spec-subfeatures">{related.map(({ question }) => <li key={question.id}>{question.question}</li>)}</ul></div>}
                        <CopyButton variant="quiet" aria-label="Copy requirement" title="Copy requirement" onCopy={() => copy(formatRequirement(item), 'Requirement')} />
                        {status !== 'confirmed' && <RecommendationList items={recommendations.filter((tip) => tip.requirement_id === item.id)}
                          questionId={related.length === 1 ? related[0].question.id : undefined}
                          reviews={spec.reviews} onEdit={editWithMotion} busy={busy} copy={copy} />}
                      </div>
                    </details>
                  );
                })}
                {gaps.map(({ question }) => <details className="requirement-card" data-status={status} data-requirement-id={question.id} key={question.id}>
                  <summary><span className="requirement-summary"><strong>{question.decision}</strong>
                    {suggestedTargets.has(question.id) && <span className="requirement-sub-count">View suggestion</span>}
                  </span>
                    <span className="summary-labels"><Label value={status} /><Label value={question.priority} dimension="priority" /><ChevronDown size={16} aria-hidden="true" /></span></summary>
                  <div className="requirement-content">
                    <p><strong>Reason:</strong> {question.reason}</p>
                    {question.follow_up ? <div className="conflict-evidence">
                      <figure><figcaption>First statement</figcaption><blockquote>{question.follow_up.previous_statement}</blockquote></figure>
                      <figure><figcaption>Second statement</figcaption><blockquote>{question.follow_up.answer.quote}</blockquote>
                        <cite>Client response</cite></figure>
                    </div> : question.evidence && <EvidenceQuote evidence={question.evidence} project={project} />}
                    <p><strong>Client question:</strong> {question.question}</p>
                    <div className="spec-actions">
                      <Link className="button button--secondary" to={`?view=responses#${question.id}`}>Record response</Link>
                      <CopyButton variant="quiet" aria-label="Copy requirement" title="Copy requirement" onCopy={() => copy(`${question.decision}\n${question.reason}\n${question.question}`, 'Requirement')} />
                    </div>
                    <RecommendationList items={recommendations.filter((tip) => tip.requirement_id === question.id)}
                      questionId={question.id} reviews={spec.reviews} onEdit={editWithMotion} busy={busy} copy={copy} />
                  </div>
                </details>)}
              </section>
            );
          })}
          {!filter && answered.length > 0 && (
            <section className="requirement-group" aria-label="Answers recorded">
              <h4>Answers recorded <span className="requirement-group-count">{answered.length}</span></h4>
              <p className="text-muted">These answers are saved for review in the Specification.</p>
              {answered.map(({ question, answer }) => (
                <details className="requirement-card" data-requirement-id={question.id} key={question.id}>
                  <summary>
                    <span className="requirement-summary"><strong>{question.decision}</strong></span>
                    <span className="summary-labels"><span className="spec-label">Answer saved</span><ChevronDown size={16} aria-hidden="true" /></span>
                  </summary>
                  <div className="requirement-content">
                    <p>{question.question}</p>
                    <figure className="requirement-quote"><blockquote>{answer}</blockquote><figcaption>Saved client response</figcaption></figure>
                  </div>
                </details>
              ))}
            </section>
          )}
          </div>
        </section>
        <aside className="spec-rail">
          <section className="surface spec-panel" aria-labelledby="deliverables-title">
            <div className="spec-panel-heading">
              <h3 id="deliverables-title">Deliverables checklist</h3>
              {features.length > 0 && <CopyButton variant="quiet" aria-label="Copy checklist" title="Copy checklist"
                onCopy={() => copy(formatChecklist(features), 'Checklist')} />}
            </div>
            <div aria-live="polite">
              {features.length === 0 ? <p className="text-muted">No confirmed functional features yet.</p> :
                checklistGroups(features).map(({ label, items }) => <section key={label} className="mt-3">
                  <h4 className="font-semibold">{label}</h4>
                  <ul className="deliverable-group">
                    {items.map(item => <li className="deliverable-item" key={item.id}>{item.title}</li>)}
                  </ul>
                </section>)}
            </div>
          </section>
          <section className="surface spec-panel" aria-labelledby="intelligence-title">
            <div className="spec-panel-heading"><h3 id="intelligence-title">Requirement intelligence</h3></div>
            <h4>Criticality</h4>
            <ul className="spec-legend spec-legend--compact" aria-label="Criticality legend">{byPriority.map((priority) => <li key={priority}><Label value={priority} dimension="criticality" /></li>)}</ul>
            <p>No blocking contradictions.</p>
            {resolutions.length > 0 && <p>{resolutions.length} resolved in this analysis.</p>}
            <p>{ambiguityCount} {ambiguityCount === 1 ? 'ambiguity' : 'ambiguities'} · {issues.length} flagged {issues.length === 1 ? 'issue' : 'issues'}</p>
          </section>
          <details className="surface spec-source">
            <summary>Original client material</summary>
            <SourcePreview request={project.request} documents={project.documents} />
          </details>
        </aside>
      </div>
    </>
  );
}
