import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { User } from 'firebase/auth';
import { CircleAlert, LoaderCircle } from 'lucide-react';
import type { FormEvent } from 'react';
import { lazy, Suspense, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { analysisApi, running } from '../../api/analysis';
import type { AnalysisAction } from '../../api/analysis';
import type { Project } from '../../api/projects';
import { Button } from '../../components/Button';
import { firebaseAuth } from '../auth/firebase';
import { SourcePreview } from '../intake/SourcePreview';
import { ConflictCard } from './ConflictCard';

const BriefWorkspace = lazy(() => import('../brief/BriefWorkspace'));
const SpecificationWorkspace = lazy(() => import('../specification/SpecificationWorkspace'));

const stageLabel = {
  extractor: 'Extracting requirements',
  skeptic: 'Checking source evidence and contradictions',
  gap_finder: 'Finding open decisions',
  recommendation: 'Preparing recommendations',
};

export function ProjectAnalysis({ project, user }: { project: Project; user: User }) {
  const queryClient = useQueryClient();
  const [search] = useSearchParams();
  const key = ['projects', user.uid, project.id, 'analysis'] as const;
  const lastSubmit = useRef<{ fingerprint: string; key: string }>(null);
  const latest = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => analysisApi.latest(user, project.id, signal),
    refetchInterval: (query) => running(query.state.data) ? 1400 : false,
  });
  const submit = useMutation({
    mutationFn: (action: AnalysisAction) => {
      const fingerprint = JSON.stringify(action);
      if (lastSubmit.current?.fingerprint !== fingerprint) {
        lastSubmit.current = { fingerprint, key: crypto.randomUUID().replaceAll('-', '') };
      }
      return analysisApi.submit(user, project.id, action, lastSubmit.current.key);
    },
    onSuccess: async (run) => {
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      if (firebaseAuth?.currentUser?.uid === user.uid) queryClient.setQueryData(key, run);
    },
  });

  if (latest.isPending) return <p role="status">Checking analysis…</p>;
  if (latest.isError) {
    return (
      <div className="surface p-5">
        <p className="field-error" role="alert">{latest.error.message}</p>
        <Button className="mt-3" onClick={() => void latest.refetch()}>Check again</Button>
      </div>
    );
  }
  const run = latest.data;
  if (search.get('view') === 'brief') {
    return <Suspense fallback={<p role="status">Loading project brief…</p>}>
      <BriefWorkspace key={project.id} project={project} user={user} run={run} />
    </Suspense>;
  }
  if (run && running(run)) {
    return (
      <div className="surface analysis-notice" role="status">
        <LoaderCircle className="analysis-spinner" size={22} aria-hidden="true" />
        <div>
          <h2>{run.parent_run_id ? 'Re-analysing the request' : 'Analysing the request'}</h2>
          <p>{run.stage ? stageLabel[run.stage] : 'Waiting for analysis to begin'}…</p>
        </div>
      </div>
    );
  }

  if (run?.status === 'contradiction_detected') {
    return (
      <section className="conflict-workspace" aria-labelledby="conflict-workspace-title">
        <div className="analysis-notice conflict-notice">
          <CircleAlert size={23} aria-hidden="true" />
          <div>
            <h2 id="conflict-workspace-title">{run.clarification_count ? 'Contradictions still need clarification' : 'Clarification required'}</h2>
            <p>The specification is paused. Ask the client which statement to follow, then enter their answer below.</p>
          </div>
        </div>
        {run.result?.contradictions.map((conflict) => {
          const lastAction = submit.variables;
          const thisCard = lastAction?.kind === 'clarify' && lastAction.conflictId === conflict.id;
          return (
            <ConflictCard key={`${run.id}:${conflict.id}`} conflict={conflict} project={project}
              pending={thisCard && submit.isPending} disabled={submit.isPending}
              error={thisCard && submit.isError ? submit.error.message : null}
              onSubmit={(answer) => submit.mutate({ kind: 'clarify', runId: run.id, conflictId: conflict.id, answer })}
            />
          );
        })}
        {submit.isError && <Button onClick={() => void latest.refetch()}>Check latest analysis</Button>}
      </section>
    );
  }

  if (run?.status === 'analysis_completed') {
    return (
      <Suspense fallback={<p role="status">Loading specification…</p>}>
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
        {run?.message && <p className="field-error" role="alert">{run.message}</p>}
        <label className="analysis-consent">
          <input type="checkbox" name="allowExternalProcessing" required />
          <span>Send the client’s request, supporting documents and any saved clarifications to NVIDIA for analysis.</span>
        </label>
        {submit.isError && (
          <>
            <p className="field-error" role="alert">{submit.error.message}</p>
            <Button onClick={() => void latest.refetch()}>Check latest analysis</Button>
          </>
        )}
        <Button type="submit" variant="primary" disabled={submit.isPending}>
          {submit.isPending ? 'Submitting…' : run ? 'Retry analysis' : 'Start analysis'}
        </Button>
      </form>
    </>
  );
}
