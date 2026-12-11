import { ChevronDown, ClipboardList, Copy as CopyIcon } from 'lucide-react';
import type { Project } from '../../api/projects';
import type { Change, Evidence, Priority, Recommendation, Review, Specification, Status } from '../../api/specification';
import { Button } from '../../components/Button';
import type { Copy } from './copy';
import { formatChecklist, formatRecommendation, formatRequirement, formatRequirements, formatSpecification } from './copy';
import { RecommendationCard } from './RecommendationCard';

const byStatus: Status[] = ['confirmed', 'unclear', 'missing'];
const byPriority: Priority[] = ['high', 'medium', 'low'];
const issueLabels = { ambiguity: 'Ambiguity', unsupported: 'Unsupported interpretation', incomplete: 'Incomplete interpretation' };

export function Label({ value, dimension }: { value: Status | Priority; dimension?: 'priority' | 'criticality' }) {
  return <span className={`spec-label spec-label--${value}`}>{value}{dimension ? ` ${dimension}` : ''}</span>;
}

function EvidenceQuote({ evidence, project }: { evidence: Evidence; project: Project }) {
  const { source_id, quote } = evidence;
  const label = source_id === 'request' ? 'Original client request'
    : source_id.startsWith('document-') ? project.documents[Number(source_id.slice(9)) - 1]?.name ?? 'Supporting document'
    : source_id.startsWith('response-') ? 'Client response'
    : source_id.startsWith('update-') ? 'Client update' : 'Client clarification';
  return <figure className="requirement-quote"><blockquote>{quote}</blockquote><figcaption>{label}</figcaption></figure>;
}

function RecommendationList({ items, reviews, onEdit, busy, copy }: {
  items: Recommendation[]; reviews: Record<string, Review>; onEdit: (change: Change) => void;
  busy: boolean; copy: Copy;
}) {
  return items.map((item) => <RecommendationCard key={item.id} item={item} review={reviews[item.id]}
    onReview={(value) => onEdit({ kind: 'recommendation', recommendation_id: item.id, ...value })}
    busy={busy} onCopy={() => copy(formatRecommendation(item, reviews[item.id]), 'Recommendation')} />);
}

export function SpecificationPanel({ spec, project, busy, onEdit, copy }: {
  spec: Specification; project: Project; busy: boolean; onEdit: (change: Change) => void; copy: Copy;
}) {
  const { requirements, issues, deliverables, resolutions, recommendations } = spec.analysis;
  const ambiguityCount = issues.filter((issue) => issue.issue_type === 'ambiguity').length;
  const questions = spec.questions.filter((item) => item.current);
  const available = requirements.length > 0 || questions.length > 0;
  return (
    <>
      <div className="spec-heading">
        <div><h2>Project specification</h2><p>Review the client’s wording and decisions.</p></div>
        <Button onClick={() => copy(formatSpecification(spec), 'Specification')}><CopyIcon size={16} aria-hidden="true" />Copy specification</Button>
      </div>
      <ul className="spec-legend" aria-label="Requirement status">
        {byStatus.map((status) => <li key={status}><Label value={status} /></li>)}
      </ul>
      <div className="spec-grid">
        <section className="surface spec-panel" aria-labelledby="requirements-title">
          <div className="spec-panel-heading"><h3 id="requirements-title">User requirements</h3>
            {available && <Button variant="quiet" onClick={() => copy(formatRequirements(spec), 'User requirements')}>Copy all requirements</Button>}
          </div>
          {!available && <p className="text-muted">No requirements or open decisions were found.</p>}
          {byStatus.map((status) => {
            const records = requirements.filter((item) => item.status === status);
            const gaps = questions.filter(({ question }) => question.status === status && (
              status === 'missing' || question.related_requirement_ids.length === 0
            ));
            if (!records.length && !gaps.length) return null;
            return (
              <section className="requirement-group" key={status} aria-label={status}>
                <h4>{status}</h4>
                {records.map((item) => {
                  const issue = issues.find((candidate) => candidate.requirement_id === item.id);
                  const related = questions.filter(({ question }) => question.related_requirement_ids.includes(item.id));
                  return (
                    <details className="requirement-card" key={item.id}>
                      <summary>
                        <span className="requirement-summary">
                          <code>{item.id}</code><strong>{item.title}</strong>
                          <span className="requirement-sub-count">{item.sub_features.length} {item.sub_features.length === 1 ? 'sub-feature' : 'sub-features'}</span>
                        </span>
                        <span className="summary-labels"><Label value={item.status} /><Label value={item.criticality} dimension="criticality" /><ChevronDown size={16} aria-hidden="true" /></span>
                      </summary>
                      <div className="requirement-content">
                        <p>{item.description}</p>
                        <EvidenceQuote evidence={item.evidence} project={project} />
                        {issue && <p><strong>{issueLabels[issue.issue_type]}</strong> {issue.explanation}</p>}
                        {item.sub_features.length > 0 && <ul className="spec-subfeatures">{item.sub_features.map((feature) =>
                          <li key={feature.title}><strong>{feature.title}</strong><EvidenceQuote evidence={feature.evidence} project={project} /></li>,
                        )}</ul>}
                        {related.length > 0 && <div><strong>Related client questions</strong><ul className="spec-subfeatures">{related.map(({ question }) => <li key={question.id}>{question.question}</li>)}</ul></div>}
                        <Button variant="quiet" onClick={() => copy(formatRequirement(item), 'Requirement')}>Copy requirement</Button>
                        <RecommendationList items={recommendations.filter((tip) => tip.requirement_id === item.id)}
                          reviews={spec.reviews} onEdit={onEdit} busy={busy} copy={copy} />
                      </div>
                    </details>
                  );
                })}
                {gaps.map(({ question }) => <details className="requirement-card" key={question.id}>
                  <summary><span className="requirement-summary"><code>{question.id}</code><strong>{question.decision}</strong></span>
                    <span className="summary-labels"><Label value={status} /><ChevronDown size={16} aria-hidden="true" /></span></summary>
                  <div className="requirement-content">
                    <p>{question.reason}</p>
                    {question.evidence && <EvidenceQuote evidence={question.evidence} project={project} />}
                    <p><strong>Client question</strong> {question.question}</p>
                    <Button variant="quiet" onClick={() => copy(`${question.id}\n${question.decision}\n${question.reason}\n${question.question}`, 'Requirement')}>Copy requirement</Button>
                  </div>
                </details>)}
              </section>
            );
          })}
        </section>
        <aside className="spec-rail">
          <section className="surface spec-panel" aria-labelledby="deliverables-title">
            <div className="spec-panel-heading"><h3 id="deliverables-title">Deliverables checklist</h3></div>
            {deliverables.length === 0 ? <p className="text-muted">No deliverables identified.</p> : <>
              <Button variant="quiet" onClick={() => copy(formatChecklist(spec), 'Checklist')}><ClipboardList size={16} aria-hidden="true" />Copy checklist</Button>
              {(['confirmed', 'to_be_confirmed'] as const).map((status) => {
                const group = deliverables.filter((item) => item.status === status);
                if (!group.length) return null;
                return <div key={status} className="deliverable-group">
                  <h4>{status === 'confirmed' ? 'Confirmed' : 'To be confirmed'}</h4>
                  {group.map((item) => <div className="deliverable-item" key={item.requirement_id}>
                    <label><input type="checkbox" checked={spec.completed[item.requirement_id] ?? false} disabled={busy}
                      onChange={(event) => onEdit({ kind: 'deliverable', deliverable_id: item.requirement_id, completed: event.target.checked })} />
                      <span>{item.name}</span></label>
                    <small>{item.requirement_id}</small>
                    {item.source && <EvidenceQuote evidence={item.source} project={project} />}
                  </div>)}
                </div>;
              })}
            </>}
          </section>
          <section className="surface spec-panel" aria-labelledby="intelligence-title">
            <div className="spec-panel-heading"><h3 id="intelligence-title">Requirement intelligence</h3></div>
            <h4>Criticality</h4>
            <ul className="spec-legend spec-legend--compact" aria-label="Criticality legend">{byPriority.map((priority) => <li key={priority}><Label value={priority} dimension="criticality" /></li>)}</ul>
            <p>No blocking contradictions.</p>
            {resolutions.length > 0 && <p>{resolutions.length} resolved in this analysis.</p>}
            <p>{ambiguityCount} {ambiguityCount === 1 ? 'ambiguity' : 'ambiguities'} · {issues.length} flagged {issues.length === 1 ? 'issue' : 'issues'}</p>
          </section>
        </aside>
      </div>
    </>
  );
}
