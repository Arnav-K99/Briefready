import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { WorkspaceUser as User } from '../../api/workspace';
import { useEffect, useRef, useState } from 'react';
import { briefApi } from '../../api/briefs';
import type { Brief } from '../../api/briefs';
import { Button } from '../../components/Button';
import { BriefComparison } from './BriefComparison';
import { DocumentContent } from './BriefDocument';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const stamp = (value: string) => dateFormat.format(new Date(value));

export function BriefHistory({ user, brief, onClose, onRestore, busy, error }: {
  user: User; brief: Brief; onClose: () => void; onRestore: (version: number) => void;
  busy: boolean; error: string | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [comparing, setComparing] = useState(false);
  const [against, setAgainst] = useState(brief.version);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => { if (node?.open) node.close(); };
  }, []);
  const history = useInfiniteQuery({
    queryKey: ['projects', user.uid, brief.id, 'brief-history', brief.version],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam, signal }) => briefApi.history(user, brief.id, pageParam, signal),
    getNextPageParam: ({ next_before }) => next_before ?? undefined,
  });
  const entries = history.data?.pages.flatMap((page) => page.items) ?? [];
  const previous = entries.filter((version) => version.version < brief.version);
  const version = selected ?? previous[0]?.version;
  const snapshot = useQuery({
    queryKey: ['projects', user.uid, brief.id, 'brief-snapshot', version],
    queryFn: ({ signal }) => briefApi.version(user, brief.id, version!, signal),
    enabled: version !== undefined,
  });
  const target = useQuery({
    queryKey: ['projects', user.uid, brief.id, 'brief-snapshot', against],
    queryFn: ({ signal }) => briefApi.version(user, brief.id, against, signal),
    enabled: comparing && against !== brief.version,
  });
  const comparison = against === brief.version ? brief : target.data;

  return (
    <dialog ref={dialog} className="brief-dialog brief-screen-only" aria-labelledby="brief-versions-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <div className="brief-dialog-header"><h2 id="brief-versions-title">Previous versions</h2>
        <Button type="button" onClick={onClose} disabled={busy}>Close</Button></div>
      {history.isPending && <p role="status">Loading versions…</p>}
      {history.isError && !history.data && <p className="field-error" role="alert">{history.error.message}</p>}
      {!history.isPending && !history.isError && previous.length === 0 && <p>Previous versions will appear after you save a change.</p>}
      {previous.length > 0 && <div className="brief-version-grid">
        <div className="brief-version-list" data-project-reveal role="group" aria-label="Saved versions">
          {previous.map((item) => <button type="button" key={item.version}
            aria-pressed={item.version === version} disabled={busy} onClick={() => {
              setSelected(item.version);
              if (against === item.version) setAgainst(brief.version);
            }}>
            <strong>Version {item.version}</strong><span>{item.summary}</span>
            <time dateTime={item.created_at}>{stamp(item.created_at)}</time>
            {item.last_approved_at && <span>Previously approved</span>}
          </button>)}
          {history.isFetchNextPageError && <p className="field-error" role="alert">{history.error.message}</p>}
          {history.hasNextPage && <Button onClick={() => void history.fetchNextPage()} disabled={history.isFetchingNextPage || busy}>
            {history.isFetchingNextPage ? 'Loading versions…' : 'Load earlier versions'}
          </Button>}
        </div>
        <section className="brief-version-preview" aria-label="Version preview">
          {snapshot.isPending && <p role="status">Loading preview…</p>}
          {snapshot.isError && <p className="field-error" role="alert">{snapshot.error.message}</p>}
          {snapshot.data && <>
            <div className="brief-preview-heading"><h3>Version {snapshot.data.version}</h3>
              <Button variant="quiet" disabled={busy} aria-pressed={comparing} onClick={() => {
                if (!comparing) setAgainst(brief.version);
                setComparing(!comparing);
              }}>{comparing ? 'Show preview' : 'Compare with current'}</Button>
            </div>
            <p className="brief-version-metadata">
              {snapshot.data.summary} · {stamp(snapshot.data.created_at)}
              {snapshot.data.last_approved_at && <> · Last approved {stamp(snapshot.data.last_approved_at)}</>}
            </p>
            {comparing ? <>
              <label className="brief-compare-picker">Compare with
                <select value={against} onChange={(event) => setAgainst(Number(event.target.value))} disabled={busy}>
                  <option value={brief.version}>Current version {brief.version}</option>
                  {previous.filter((item) => item.version !== version).map((item) => (
                    <option key={item.version} value={item.version}>Version {item.version}</option>
                  ))}
                </select>
              </label>
              {against !== brief.version && target.isError && <p className="field-error" role="alert">{target.error.message}</p>}
              {comparison ? <BriefComparison key={`${snapshot.data.version}:${comparison.version}`} from={snapshot.data} to={comparison} />
                : target.isPending && <p role="status">Loading comparison…</p>}
            </> : <div className="brief-content" data-project-reveal><DocumentContent node={snapshot.data.content} /></div>}
            {error && <p className="field-error" role="alert">{error}</p>}
            <div className="brief-restore">
              <p>Restoring adds a new draft and keeps every saved version.</p>
              <Button variant="primary" disabled={busy} onClick={() => onRestore(snapshot.data.version)}>
                {busy ? 'Restoring…' : 'Restore as new version'}
              </Button>
            </div>
          </>}
        </section>
      </div>}
    </dialog>
  );
}
