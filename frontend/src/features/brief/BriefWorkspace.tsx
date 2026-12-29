import { WorkspaceLoading } from '../../components/WorkspaceLoading';
import { specificationApi } from '../../api/specification';
import { checklistFeatures } from '../specification/copy';
import { analysisProviderName } from '../../api/analysis';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorkspaceUser as User } from '../../api/workspace';
import { PencilLine, Printer } from 'lucide-react';
import { lazy, Suspense, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { AnalysisRun } from '../../api/analysis';
import { briefApi, isBriefApproved } from '../../api/briefs';
import type { BriefAction } from '../../api/briefs';
import type { Project } from '../../api/projects';
import { ActionButton, Button } from '../../components/Button';
import { CopyButton } from '../../components/CopyButton';
import { showRound3Features } from '../../app/roundFeatures';
import { isCurrentWorkspace } from '../auth/firebase';
import { DocumentContent, documentText, projectBriefContent } from './BriefDocument';
import { BriefHistory } from './BriefHistory';
import { briefKey, useBrief } from './useBrief';

const BriefEditor = lazy(() => import('./BriefEditor'));
const labels = { draft: 'Draft', approved: 'Approved', returned: 'Returned for clarification', outdated: 'Previous analysis' };

export default function BriefWorkspace({ project, user, run }: { project: Project; user: User; run: AnalysisRun | null }) {
  const queryClient = useQueryClient();
  const [, setSearch] = useSearchParams();
  const key = briefKey(user.uid, project.id);
  const brief = useBrief(user, project.id);
  const specification = useQuery({
    queryKey: ['projects', user.uid, project.id, 'specification', run?.id],
    queryFn: ({ signal }) => specificationApi.get(user, project.id, signal),
    enabled: run?.status === 'analysis_completed' && brief.data?.run_id === run.id,
  });
  const [editing, setEditing] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [refining, setRefining] = useState(false);
  const [update, setUpdate] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const submitKey = useRef<{ input: string; key: string } | null>(null);
  const change = useMutation({
    mutationFn: (action: BriefAction) => briefApi.change(user, project.id, action),
    onSuccess: async (saved, action) => {
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      if (!isCurrentWorkspace(user.uid)) return;
      queryClient.setQueryData(key, saved);
      if (action.kind === 'edit') setEditing(false);
      if (action.kind === 'restore') setHistoryOpen(false);
    },
  });
  const refine = useMutation({
    mutationFn: async (text: string) => {
      const current = brief.data!;
      const input = JSON.stringify([current.version, run!.id, text]);
      if (submitKey.current?.input !== input) {
        submitKey.current = { input, key: crypto.randomUUID().replaceAll('-', '') };
      }
      return briefApi.refine(user, current, run!.id, text, submitKey.current.key);
    },
    onSuccess: async (queued) => {
      const runKey = ['projects', user.uid, project.id, 'analysis'];
      await queryClient.cancelQueries({ queryKey: runKey, exact: true });
      if (!isCurrentWorkspace(user.uid)) return;
      queryClient.setQueryData(runKey, queued);
      setRefining(false);
      setUpdate('');
      setSearch({});
    },
  });

  if (brief.isPending) return <WorkspaceLoading label="Loading project brief…" />;
  if (brief.isError) return <div className="surface spec-panel" role="alert">{brief.error.message} <Button onClick={() => void brief.refetch()}>Try again</Button></div>;
  const current = brief.data;
  const ready = run?.status === 'analysis_completed';
  const currentRun = ready && current?.run_id === run?.id;
  const approved = isBriefApproved(current);
  const busy = change.isPending || refine.isPending;

  if (!current) {
    return <section className="surface spec-panel brief-screen-only">
      <h2>Project brief</h2>
      {ready ? <>
        <p className="text-muted">Create a draft from the confirmed requirements.</p>
        <ActionButton pending={busy} pendingLabel="Generating…" motion="generate" variant="primary" className="mt-3" disabled={busy} onClick={() => change.mutate({ kind: 'generate' })}>
          Generate project brief
        </ActionButton>
      </> : <p className="text-muted">Complete the project analysis before generating a brief. <Link to="?view=specification">Open analysis</Link></p>}
      {change.isError && <p className="field-error" role="alert">{change.error.message}</p>}
    </section>;
  }

  const features = specification.data?.run_id === current.run_id ? checklistFeatures(specification.data) : [];
  const visibleContent = projectBriefContent(current.content, features);

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${current!.title}\n\n${documentText(visibleContent)}`);
      setCopyStatus('Project brief copied.');
      return true;
    } catch {
      setCopyStatus('Could not copy the brief. Check your browser clipboard permissions.');
      return false;
    }
  }

  return (
    <section className="brief-layout" aria-label="Project brief workspace">
      <article className="brief-document surface action-motion-output">
        <header className="brief-doc-header">
          <span className="brief-brand" translate="no">briefready.</span>
          <div className="brief-doc-tools brief-screen-only" role="group" aria-label="Document actions">
            <Button aria-label="Print project brief" title="Print or save as PDF" disabled={editing} onClick={() => window.print()}><Printer size={17} aria-hidden="true" /></Button>
            <CopyButton aria-label="Copy project brief" title="Copy project brief" disabled={editing} onCopy={copy} />
            <Button aria-label="Edit project brief" title="Edit project brief" disabled={!currentRun || editing || busy || refining}
              onClick={() => { change.reset(); setEditing(true); }}><PencilLine size={17} aria-hidden="true" /></Button>
          </div>
        </header>
        <div className="brief-document-heading">
          <h2>{current.title}</h2>
          <p>Project Brief · {showRound3Features && `Version ${current.version} · `}{approved && current.status === 'outdated' ? 'Approved · Previous analysis' : labels[current.status]}</p>
          <p className="brief-message brief-screen-only" role="status">{copyStatus}</p>
          {change.isError && !historyOpen && <p className="field-error brief-screen-only" role="alert">{change.error.message}</p>}
        </div>
        {editing ? <Suspense fallback={<p role="status">Loading editor…</p>}>
          <BriefEditor key={current.version} content={visibleContent} busy={change.isPending}
            onCancel={() => { change.reset(); setEditing(false); }}
            onSave={(content) => change.mutate({ kind: 'edit', version: current.version, content })} />
        </Suspense> : <div className="brief-content" data-project-reveal><DocumentContent node={visibleContent} /></div>}
      </article>
      <aside className="brief-aside brief-screen-only" data-project-reveal>
        {showRound3Features && <section className="surface spec-panel">
          <h3>Brief versions</h3>
          <p className="text-muted">Version {current.version} · {current.summary}</p>
          <Button className="mt-3" disabled={editing || busy} onClick={() => { change.reset(); setHistoryOpen(true); }}>Previous versions</Button>
        </section>}
        <section className="surface spec-panel">
          <h3>{approved ? 'Brief approved' : current.status === 'outdated' ? 'Brief needs updating' : 'Review and approve'}</h3>
          {approved ? <p className="text-muted">{current.status === 'outdated'
            ? 'This version is still approved. Generate a new draft to review the latest analysis.'
            : showRound3Features ? 'This version is the approved baseline for the Dependency Graph and SRS.' : 'This brief is approved.'}</p>
            : <p className="text-muted">{current.status === 'outdated'
              ? 'A newer analysis is available. Generate an updated brief and approve it to unlock SRS and Dependency Graph.'
              : 'Approve this version as the working project baseline.'}</p>}
          {!currentRun ? <div className="brief-approval-actions">
            {ready ? <ActionButton pending={busy} pendingLabel="Generating…" motion="generate" onClick={() => change.mutate({ kind: 'generate' })}>Generate from latest analysis</ActionButton>
              : <Link className="button button--secondary" to="?view=specification">Open latest analysis</Link>}
          </div> : <div className="brief-approval-actions">
            {current.status !== 'approved' && <Button variant="primary" disabled={busy || editing || refining || current.status === 'returned'}
              onClick={() => change.mutate({ kind: 'approve', version: current.version })}>Approve project brief</Button>}
            {!refining && <Button disabled={busy || editing}
              onClick={() => { refine.reset(); setRefining(true); }}>
              {current.status === 'returned' ? 'Provide clarification' : 'Return for clarification'}
            </Button>}
          </div>}
          {currentRun && refining && (
            <form className="brief-refine" onSubmit={(event) => {
              event.preventDefault();
              if (update.trim()) refine.mutate(update);
            }}>
              <label htmlFor="brief-client-update">New information from the client</label>
              <textarea id="brief-client-update" name="clientUpdate" autoComplete="off" required maxLength={8000}
                value={update} onChange={(event) => setUpdate(event.target.value)} disabled={busy} />
              <label className="analysis-consent"><input type="checkbox" name="allowExternalProcessing" required />
                <span>Send the request and client update to {analysisProviderName} for re-analysis.</span></label>
              {refine.isError && <p className="field-error" role="alert">{refine.error.message}</p>}
              <div className="spec-actions"><ActionButton pending={busy} pendingLabel="Submitting…" motion="send" type="submit" variant="primary" disabled={busy}>Submit client update</ActionButton>
                <Button disabled={busy} onClick={() => { refine.reset(); setRefining(false); setUpdate(''); }}>Cancel update</Button></div>
            </form>
          )}
        </section>
        {showRound3Features && approved && <div className="spec-actions">
          <Link className="button button--primary" to="?view=srs" state={{ generate: 'srs' }}>Generate SRS</Link>
        </div>}
      </aside>
      {showRound3Features && historyOpen && <BriefHistory brief={current} user={user} onClose={() => setHistoryOpen(false)}
        onRestore={(version) => change.mutate({ kind: 'restore', version: current.version, restore: version })}
        busy={change.isPending} error={change.isError ? change.error.message : null} />}
    </section>
  );
}
