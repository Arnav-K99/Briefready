import { WorkspaceLoading } from '../../components/WorkspaceLoading';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorkspaceUser as User } from '../../api/workspace';
import { Printer } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { dependencyApi } from '../../api/dependencies';
import type { Brief } from '../../api/briefs';
import type { Project } from '../../api/projects';
import { ActionButton, Button } from '../../components/Button';
import { isCurrentWorkspace } from '../auth/firebase';
import { useGenerationIntent } from '../brief/useGenerationIntent';
import { GraphView } from './GraphView';

const compact = '(max-width: 680px)';
function subscribe(callback: () => void) {
  const query = window.matchMedia(compact);
  query.addEventListener('change', callback);
  return () => query.removeEventListener('change', callback);
}

export default function DependencyWorkspace({ project, user, brief, refresh }: {
  project: Project; user: User; brief: Brief; refresh: () => void;
}) {
  const queryClient = useQueryClient();
  const narrow = useSyncExternalStore(subscribe, () => window.matchMedia(compact).matches);
  const key = ['projects', user.uid, project.id, 'dependency', brief.version, brief.run_id] as const;
  const graph = useQuery({ queryKey: key, queryFn: ({ signal }) => dependencyApi.get(user, project.id, signal) });
  const needsUpdate = graph.data && (graph.data.format_version ?? 1) < 2;
  const generate = useMutation({
    mutationFn: () => dependencyApi.generate(user, project.id),
    onSuccess: async (saved) => {
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      if (!isCurrentWorkspace(user.uid)) return;
      if (saved.brief_version !== brief.version || saved.run_id !== brief.run_id) {
        refresh();
        return;
      }
      queryClient.setQueryData(key, saved);
    },
  });
  useGenerationIntent('dependencies', graph.isSuccess, Boolean(graph.data && !needsUpdate), generate.mutate);

  if (graph.isPending) return <WorkspaceLoading label="Loading dependency graph…" />;
  if (graph.isError || (graph.data && (graph.data.brief_version !== brief.version || graph.data.run_id !== brief.run_id))) {
    return <div className="surface spec-panel"><p role="alert">{graph.error?.message ?? 'The approved brief has changed.'}</p>
      <Button className="mt-3" onClick={() => { refresh(); void graph.refetch(); }}>Refresh approval</Button></div>;
  }
  return (
    <section className="dependency-workspace" aria-labelledby="dependency-title">
      <div className="spec-heading dependency-heading">
        <div><h2 id="dependency-title">Dependency Graph</h2><p>Approved Project Brief · Version {brief.version}</p></div>
        {graph.data && <div className="spec-actions">
          {needsUpdate && <ActionButton pending={generate.isPending} pendingLabel="Updating…" motion="generate"
            onClick={() => generate.mutate()}>Update graph</ActionButton>}
          <Button onClick={() => window.print()}><Printer size={16} aria-hidden="true" />Print graph</Button>
        </div>}
      </div>
      {graph.data && generate.isError && <p role="alert" className="field-error">{generate.error.message}</p>}
      {graph.data ? (
        <GraphView key={`${graph.data.brief_version}:${graph.data.format_version}:${narrow}`} graph={graph.data} project={project} narrow={narrow} />
      ) : (
        <section className="surface spec-panel">
          <p>Map the confirmed requirements, their sub-features and explicit dependencies.</p>
          {generate.isError && <p role="alert" className="field-error">{generate.error.message}</p>}
          <div className="spec-actions mt-3">
            <ActionButton pending={generate.isPending} pendingLabel="Generating…" motion="generate" variant="primary" disabled={generate.isPending} onClick={() => generate.mutate()}>
              Generate dependency graph
            </ActionButton>
            <Link className="button button--quiet" to="?view=brief">View approved brief</Link>
          </div>
        </section>
      )}
    </section>
  );
}
