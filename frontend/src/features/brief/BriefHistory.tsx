import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { User } from 'firebase/auth';
import { useEffect, useRef, useState } from 'react';
import { briefApi } from '../../api/briefs';
import type { Brief } from '../../api/briefs';
import { Button } from '../../components/Button';
import { DocumentContent, documentText } from './BriefDocument';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function BriefHistory({ user, brief, onClose, onRestore, busy, error }: {
  user: User; brief: Brief; onClose: () => void; onRestore: (version: number) => void;
  busy: boolean; error: string | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [comparing, setComparing] = useState(false);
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
  const previous = entries.filter((version) => version.version !== brief.version);
  const version = selected ?? previous[0]?.version;
  const snapshot = useQuery({
    queryKey: ['projects', user.uid, brief.id, 'brief-snapshot', version],
    queryFn: ({ signal }) => briefApi.version(user, brief.id, version!, signal),
    enabled: version !== undefined,
  });
  return (
    <dialog ref={dialog} className="brief-dialog brief-screen-only" aria-labelledby="brief-versions-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <div className="brief-dialog-header"><h2 id="brief-versions-title">Previous versions</h2>
        <Button type="button" onClick={onClose} disabled={busy}>Close</Button></div>
      {history.isPending && <p role="status">Loading versions…</p>}
      {history.isError && <p className="field-error" role="alert">{history.error.message}</p>}
      {!history.isPending && !history.isError && previous.length === 0 && <p>Previous versions will appear after you save a change.</p>}
      {previous.length > 0 && <div className="brief-version-grid">
        <div className="brief-version-list">
          {previous.map((item) => <button type="button" key={item.version}
            aria-pressed={item.version === version} onClick={() => { setSelected(item.version); setComparing(false); }}>
            <strong>Version {item.version}</strong><span>{item.summary}</span>
            <time dateTime={item.created_at}>{dateFormat.format(new Date(item.created_at))}</time>
          </button>)}
          {history.hasNextPage && <Button onClick={() => void history.fetchNextPage()} disabled={history.isFetchingNextPage}>Load earlier versions</Button>}
        </div>
        <section className="brief-version-preview" aria-label="Version preview">
          {snapshot.isPending && <p role="status">Loading preview…</p>}
          {snapshot.isError && <p className="field-error" role="alert">{snapshot.error.message}</p>}
          {snapshot.data && <>
            <div className="brief-preview-heading"><h3>Version {snapshot.data.version}</h3>
              <Button variant="quiet" aria-pressed={comparing} onClick={() => setComparing(!comparing)}>
                {comparing ? 'Show preview' : 'Compare with current'}
              </Button></div>
            {comparing ? <div className="brief-compare">
              <div><h4>Version {snapshot.data.version}</h4><pre>{documentText(snapshot.data.content)}</pre></div>
              <div><h4>Current version {brief.version}</h4><pre>{documentText(brief.content)}</pre></div>
            </div> : <div className="brief-content"><DocumentContent node={snapshot.data.content} /></div>}
            {error && <p className="field-error" role="alert">{error}</p>}
            <Button variant="primary" className="mt-3" disabled={busy} onClick={() => onRestore(snapshot.data.version)}>
              {busy ? 'Restoring…' : 'Restore as new version'}
            </Button>
          </>}
        </section>
      </div>}
    </dialog>
  );
}
