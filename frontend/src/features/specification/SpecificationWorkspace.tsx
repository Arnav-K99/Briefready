import { ShareClientLink } from '../client/ClientLink';
import { clientLinksEnabled, sharedWorkspace } from '../../api/workspace';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorkspaceUser as User } from '../../api/workspace';
import { useRef } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { AnalysisRun } from '../../api/analysis';
import type { Project } from '../../api/projects';
import { specificationApi } from '../../api/specification';
import type { Change, Specification } from '../../api/specification';
import { Button } from '../../components/Button';
import { isCurrentWorkspace } from '../auth/firebase';
import { SourcePreview } from '../intake/SourcePreview';
import { ClientQuestions, ClientResponses } from './ClientPanels';
import { useCopy } from './copy';
import { SpecificationPanel } from './SpecificationPanel';

export default function SpecificationWorkspace({ project, user, run, refresh }: {
  project: Project; user: User; run: AnalysisRun; refresh: () => void;
}) {
  const [search] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const view = search.get('view');
  const queryClient = useQueryClient();
  const key = ['projects', user.uid, project.id, 'specification', run.id] as const;
  const { copy, message } = useCopy();
  const submission = useRef<{ revision: number; key: string }>(null);
  const spec = useQuery({
    queryKey: key, queryFn: ({ signal }) => specificationApi.get(user, project.id, signal),
    refetchInterval: sharedWorkspace ? 5000 : false,
  });

  async function updateCache(next: Specification) {
    await queryClient.cancelQueries({ queryKey: key, exact: true }, { revert: false });
    if (isCurrentWorkspace(user.uid)) queryClient.setQueryData(key, next);
  }

  const mutation = useMutation({
    mutationFn: async ({ spec: source, change, rerun = false }: { spec: Specification; change?: Change; rerun?: boolean }) => {
      const next = change ? await specificationApi.write(user, project.id, source, change) : source;
      if (change) await updateCache(next);
      if (rerun) {
        if (submission.current?.revision !== next.revision) {
          submission.current = { revision: next.revision, key: crypto.randomUUID().replaceAll('-', '') };
        }
        const fresh = await specificationApi.rerun(user, project.id, next, submission.current.key);
        const runKey = ['projects', user.uid, project.id, 'analysis'];
        await queryClient.cancelQueries({ queryKey: runKey, exact: true });
        if (!isCurrentWorkspace(user.uid)) return;
        queryClient.setQueryData(['analysis-inputs', user.uid, project.id, fresh.id], {
          previous: { ...next.analysis, contradictions: [], gaps: next.questions.filter((entry) => entry.current)
            .map(({ question }) => ({ id: question.id, decision: question.decision })) },
          answers: next.questions.flatMap(({ answer }) => answer?.trim() ? [answer] : []),
        });
        queryClient.setQueryData(runKey, fresh);
        if (window.location.pathname === pathname && new URLSearchParams(window.location.search).get('view') === 'responses') {
          void navigate(pathname, { replace: true });
          window.scrollTo(0, 0);
        }
      }
    },
  });

  if (spec.isPending) return <p role="status">Loading specification…</p>;
  if (spec.isError || spec.data.run_id !== run.id) return (
    <section className="surface spec-panel">
      <p role="alert">{spec.error?.message ?? 'A newer project analysis is available.'}</p>
      <Button className="mt-3" onClick={() => { refresh(); void spec.refetch(); }}>Refresh analysis</Button>
    </section>
  );
  const data = spec.data;
  async function editResponses(responses: Extract<Change, { kind: 'responses' }>['responses'], rerun: boolean) {
    await mutation.mutateAsync({ spec: data, change: responses.length ? { kind: 'responses', responses } : undefined, rerun });
  }

  return (
    <section className="spec-workspace">
      {mutation.isError && <div className="surface spec-panel spec-mutation-error">
        <p className="field-error" role="alert">{mutation.error.message}</p>
        <Button onClick={() => { refresh(); void spec.refetch(); }}>Refresh specification</Button>
      </div>}
      <p className="spec-copy-feedback" role="status">{message}</p>
      {view === 'questions' ? <>{clientLinksEnabled && <ShareClientLink user={user} projectId={project.id} />}<ClientQuestions entries={data.questions} copy={copy} /></>
        : view === 'responses' ? <ClientResponses entries={data.questions} busy={mutation.isPending}
          canRerunWithoutAnswers={data.applied_response_count > 0}
          onSave={(edits) => editResponses(edits, false)} onRerun={(edits) => editResponses(edits, true)} />
        : <>
          <SpecificationPanel spec={data} project={project} busy={mutation.isPending} copy={copy}
            onEdit={(change) => mutation.mutate({ spec: data, change })}
            onRerun={() => mutation.mutate({ spec: data, rerun: true })} />
          <details className="surface spec-source">
            <summary>Original client material</summary>
            <SourcePreview request={project.request} documents={project.documents} />
          </details>
        </>}
    </section>
  );
}
