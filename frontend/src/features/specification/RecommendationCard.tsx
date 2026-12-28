import { Info, Lightbulb } from 'lucide-react';
import { useId, useState } from 'react';
import type { Recommendation, Review } from '../../api/specification';
import { Button } from '../../components/Button';
import { AcceptButton } from '../../components/AcceptButton';

export type RecommendationContent = Pick<Recommendation, 'title' | 'explanation' | 'reason' | 'benefit' | 'trade_offs'>;

export function RecommendationDetails({ item, headingId }: { item: RecommendationContent; headingId?: string }) {
  return <>
      <strong className="spec-recommendation-label"><Lightbulb size={15} aria-hidden="true" />Suggestion:</strong>
      <h5 id={headingId}>{item.title}</h5>
      <p>{item.explanation}</p>
      <details className="spec-recommendation-details">
        <summary className="button button--quiet spec-recommendation-info" aria-label="Recommendation details">
          <Info size={16} aria-hidden="true" />
        </summary>
        <dl>
          <dt>Why</dt><dd>{item.reason}</dd>
          <dt>Benefit</dt><dd>{item.benefit}</dd>
          <dt>Trade-offs</dt><dd>{item.trade_offs}</dd>
        </dl>
      </details>
  </>;
}

export function RecommendationCard({ item, review, busy, onReview, onUseAsResponse, onCopy }: {
  item: Recommendation; review?: Review; busy: boolean; onReview: (review: Review) => void;
  onUseAsResponse?: (answer: string) => void; onCopy: () => void;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(review?.modification ?? '');
  return (
    <section className="spec-recommendation" aria-labelledby={id}>
      <RecommendationDetails item={item} headingId={id} />
      {review?.modification && <p><strong>Proposed modification</strong> {review.modification}</p>}
      {editing ? (
        <form className="spec-modification" onSubmit={(event) => {
          event.preventDefault();
          if (!note.trim()) return;
          onReview({ state: 'modified', modification: note });
          setEditing(false);
        }}>
          <label htmlFor={`${id}-note`}>Proposed change</label>
          <textarea id={`${id}-note`} name="modification" autoComplete="off" maxLength={1200} required value={note} onChange={(event) => setNote(event.target.value)} />
          <div className="spec-actions"><Button type="submit" variant="primary" disabled={busy}>Save modification</Button><Button variant="quiet" onClick={() => setEditing(false)}>Cancel</Button></div>
        </form>
      ) : (
        <div className="spec-actions">
          <AcceptButton disabled={busy} accepted={review?.state === 'considered'}
            onAccept={() => onReview({ state: 'considered', modification: null })} />
          <Button variant="quiet" disabled={busy} onClick={() => setEditing(true)}>Modify</Button>
          <Button variant="quiet" disabled={busy} onClick={() => onReview({ state: 'rejected', modification: null })}>Reject</Button>
          <Button variant="quiet" onClick={onCopy} aria-label="Copy recommendation">Copy</Button>
          {onUseAsResponse && review?.state === 'modified' && (
            <Button variant="secondary" disabled={busy}
              onClick={() => onUseAsResponse(review.modification ?? item.explanation)}>
              Save as client-approved answer
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
