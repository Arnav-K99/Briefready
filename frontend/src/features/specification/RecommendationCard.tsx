import { useId, useState } from 'react';
import type { Recommendation, Review } from '../../api/specification';
import { Button } from '../../components/Button';

export function RecommendationCard({ item, review, busy, onReview, onUseAsResponse, onCopy }: {
  item: Recommendation; review?: Review; busy: boolean; onReview: (review: Review) => void;
  onUseAsResponse?: (answer: string) => void; onCopy: () => void;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(review?.modification ?? '');
  return (
    <section className="spec-recommendation" aria-labelledby={id}>
      <p className="spec-recommendation-label">BriefReady recommendation <span>{review?.state === 'considered' ? 'Accepted' : review?.state ?? 'proposed'}</span></p>
      <h5 id={id}>{item.title}</h5>
      <p>{item.explanation}</p>
      <dl>
        <dt>Why</dt><dd>{item.reason}</dd>
        <dt>Benefit</dt><dd>{item.benefit}</dd>
        <dt>Trade-offs</dt><dd>{item.trade_offs}</dd>
        <dt>Requirement</dt><dd>{item.requirement_id}</dd>
      </dl>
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
          {review?.state !== 'considered' && (
            <Button variant="quiet" disabled={busy} onClick={() => onReview({ state: 'considered', modification: null })}>Accept recommendation</Button>
          )}
          <Button variant="quiet" disabled={busy} onClick={() => setEditing(true)}>Modify</Button>
          <Button variant="quiet" disabled={busy} onClick={() => onReview({ state: 'rejected', modification: null })}>Reject</Button>
          <Button variant="quiet" onClick={onCopy}>Copy recommendation</Button>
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
