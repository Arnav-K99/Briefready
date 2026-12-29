import { WorkspaceLoading } from '../../components/WorkspaceLoading';
import { ShareClientLink } from '../client/ClientLink';
import { clientLinksEnabled, sharedWorkspace } from '../../api/workspace';
import { analysisProviderName, groqZdr, scriptedPreview, zdrNotice } from '../../api/analysis';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorkspaceUser as User } from '../../api/workspace';
import { CircleAlert } from 'lucide-react';
import type { FormEvent } from 'react';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { analysisApi, running } from '../../api/analysis';
import type { AnalysisAction, AnalysisResult } from '../../api/analysis';
import type { Project } from '../../api/projects';
import { ActionButton, Button } from '../../components/Button';
import { showRound3Features } from '../../app/roundFeatures';
import { isCurrentWorkspace } from '../auth/firebase';
import { SourcePreview } from '../intake/SourcePreview';
import { ConflictForm } from './ConflictCard';
import { isBriefApproved } from '../../api/briefs';
import { briefKey, useBrief } from '../brief/useBrief';
import { AnalysisHandoffs } from './AnalysisHandoffs';

const SrsWorkspace = lazy(() => import('../srs/SrsWorkspace'));
const DependencyWorkspace = lazy(() => import('../dependencies/DependencyWorkspace'));
const BriefWorkspace = lazy(() => import('../brief/BriefWorkspace'));
const SpecificationWorkspace = lazy(() => import('../specification/SpecificationWorkspace'));

export function ProjectAnalysis({ project, user }: { project: Project; user: User }) {
  const queryClient = useQueryClient();
  const [search] = useSearchParams();
  const view = search.get('view');
  const navigate = useNavigate();
  const observedRun = useRef<{ id: string; view: string | null }>(null);
  const brief = useBrief(user, showRound3Features ? project.id : undefined);
  const key = ['projects', user.uid, project.id, 'analysis'] as const;
  const lastSubmit = useRef<{ fingerprint: string; key: string }>(null);
  const latest = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => analysisApi.latest(user, project.id, signal),
    refetchInterval: (query) => running(query.state.data) ? 1400 : (sharedWorkspace || clientLinksEnabled) ? 5000 : false,
  });
  const runId = latest.data?.id;
  const parentId = latest.data?.parent_run_id;
  const savedInputs = queryClient.getQueryData<{ previous?: AnalysisResult; answers: string[] }>(
    ['analysis-inputs', user.uid, project.id, runId],
  );
  const parentRun = useQuery({
    queryKey: ['projects', user.uid, project.id, 'analysis-parent', parentId],
    queryFn: ({ signal }) => analysisApi.get(user, parentId!, signal),
    enabled: Boolean(parentId && running(latest.data) && !savedInputs?.previous),
  });
  const previousResult = savedInputs?.previous ?? parentRun.data?.result;
  const runStatus = latest.data?.status;
  useEffect(() => {
    const started = observedRun.current;
    if (runId && (runStatus === 'queued' || runStatus === 'analysis_running')) {
      if (started?.id !== runId) observedRun.current = { id: runId, view };
    } else if (runId && started?.id === runId) {
      observedRun.current = null;
      if (runStatus === 'analysis_completed' && started.view === view && (view === 'questions' || view === 'responses')) {
        void navigate({ search: '' }, { replace: true });
      }
    }
  }, [runId, runStatus, view, navigate]);
  useEffect(() => {
    if (runId) void queryClient.invalidateQueries({ queryKey: briefKey(user.uid, project.id), exact: true });
  }, [project.id, queryClient, runId, runStatus, user.uid]);

  const submit = useMutation({
    mutationFn: (action: AnalysisAction) => {
      const fingerprint = JSON.stringify(action);
      if (lastSubmit.current?.fingerprint !== fingerprint) {
        lastSubmit.current = { fingerprint, key: crypto.randomUUID().replaceAll('-', '') };
      }
      return analysisApi.submit(user, project.id, action, lastSubmit.current.key);
    },
    onSuccess: async (run, action) => {
      if (action.kind === 'clarify') queryClient.setQueryData(['analysis-inputs', user.uid, project.id, run.id], {
        previous: latest.data?.result, answers: action.clarifications.map(({ answer }) => answer),
      });
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      if (isCurrentWorkspace(user.uid)) queryClient.setQueryData(key, run);
    },
  });

  if (latest.isPending) return <WorkspaceLoading label="Checking analysis…" />;
  if (latest.isError) {
    return (
      <div className="surface p-5">
        <p className="field-error" role="alert">{latest.error.message}</p>
        <Button className="mt-3" onClick={() => void latest.refetch()}>Check again</Button>
      </div>
    );
  }
  const run = latest.data;
  if (view === 'dependencies' || view === 'srs') {
    if (!showRound3Features) return <Navigate to="?view=brief" replace />;
    const name = view === 'srs' ? 'Software Requirements Specification' : 'Dependency Graph';
    const Workspace = view === 'srs' ? SrsWorkspace : DependencyWorkspace;
    const approved = brief.data;
    if (brief.isPending) return <WorkspaceLoading label="Checking brief approval…" />;
    if (brief.isError) return <div className="surface spec-panel">
      <p role="alert">{brief.error.message}</p>
      <Button onClick={() => void brief.refetch()}>Check approval again</Button>
    </div>;
    if (!approved || !isBriefApproved(approved)) {
      return <div className="surface spec-panel">
        <h2>{name}</h2>
        <p>Approve the current Project Brief to unlock its {view === 'srs' ? 'SRS' : name}.</p>
        <Link className="button button--secondary mt-3" to="?view=brief">Open Project Brief</Link>
      </div>;
    }
    return <Suspense fallback={<WorkspaceLoading label={view === 'srs' ? 'Loading SRS…' : 'Loading dependency graph…'} />}>
      <Workspace key={approved.version} project={project} user={user} brief={approved}
        refresh={() => { void brief.refetch(); void latest.refetch(); }} />
    </Suspense>;
  }
  if (search.get('view') === 'brief') {
    return <Suspense fallback={<WorkspaceLoading label="Loading project brief…" />}>
      <BriefWorkspace key={project.id} project={project} user={user} run={run} />
    </Suspense>;
  }
  if (run && running(run)) {
    return <AnalysisHandoffs key={run.id} run={run} previous={previousResult} answers={savedInputs?.answers} />;
  }

  if (run?.status === 'contradiction_detected') {
    const hasConflicts = Boolean(run.result?.contradictions.length);
    return (
      <section className="conflict-workspace" aria-labelledby="conflict-workspace-title">
        <div className="analysis-notice conflict-notice">
          <CircleAlert size={23} aria-hidden="true" />
          <div>
            <h2 id="conflict-workspace-title">{!hasConflicts ? 'Saved clarifications ready to apply'
              : run.clarification_count ? 'Contradictions still need clarification' : 'Clarification required'}</h2>
            <p>{hasConflicts ? 'Enter the client’s answers below, then recheck them together.'
              : 'Recheck to apply the answers already saved for this project.'}</p>
          </div>
        </div>
        {clientLinksEnabled && <ShareClientLink user={user} projectId={project.id} />}
        <ConflictForm key={run.id} run={run} project={project} busy={submit.isPending}
          error={submit.isError ? submit.error.message : null}
          onSubmit={(clarifications) => submit.mutate({ kind: 'clarify', runId: run.id, clarifications })} />
        {submit.isError && <Button onClick={() => void latest.refetch()}>Check latest analysis</Button>}
      </section>
    );
  }

  if (run?.status === 'analysis_completed') {
    return (
      <Suspense fallback={<WorkspaceLoading label="Loading specification…" />}>
        <SpecificationWorkspace key={run.id} project={project} user={user} run={run} refresh={() => void latest.refetch()} />
      </Suspense>
    );
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit.mutate(run ? { kind: 'retry', runId: run.id } : { kind: 'start' });
  }

  return (
    <>
      <SourcePreview request={project.request} documents={project.documents} />
      <form className="surface analysis-start" onSubmit={start}>
        <h2>{run ? 'Retry analysis' : 'Analyse this request'}</h2>
        {run?.message && <p className="field-error" role="alert">{
          scriptedPreview && run.status === 'invalid_agent_output'
            ? 'The local test model could not analyse this brief. Try the vendor-directory test brief below. Your project is saved.'
            : run.message
        }</p>}
        {scriptedPreview && <p>Scripted analysis preview. For a full test, use “Build a vendor directory. Deliver an accessible vendor listing. Include a contact page.”</p>}
        {run?.parent_run_id && <p>Retrying uses the same saved client responses and updates.</p>}
        <label className="analysis-consent">
          <input type="checkbox" name="allowExternalProcessing" required
            aria-describedby={!run && groqZdr ? 'analysis-zdr-notice' : undefined} />
          <span>Send the client’s request, supporting documents and any saved clarifications to {analysisProviderName} for analysis.</span>
        </label>
        {!run && groqZdr && <p className="text-sm text-muted" id="analysis-zdr-notice">{zdrNotice}</p>}
        {submit.isError && (
          <>
            <p className="field-error" role="alert">{submit.error.message}</p>
            <Button onClick={() => void latest.refetch()}>Check latest analysis</Button>
          </>
        )}
        <ActionButton pending={submit.isPending} pendingLabel="Submitting…" type="submit" variant="primary" disabled={submit.isPending}>
          {run ? 'Retry analysis' : 'Start analysis'}
        </ActionButton>
      </form>
    </>
  );
}
