import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, FolderOpen, MoreHorizontal, Plus } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { projectApi, publicProjects } from '../../api/projects';
import { Button } from '../../components/Button';
import { SourcePreview } from '../intake/SourcePreview';
import { useAuth } from '../auth/AuthProvider';

const ProjectAnalysis = lazy(() => import('../analysis/ProjectAnalysis').then(({ ProjectAnalysis }) => ({ default: ProjectAnalysis })));

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function Projects() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [action, setAction] = useState<{ id: string; kind: 'rename' | 'delete' | 'publish' } | null>(null);
  const [title, setTitle] = useState('');
  const mutation = useMutation({
    mutationFn: (edit: { id: string; kind: 'rename' | 'delete' | 'publish' }) => edit.kind === 'rename'
      ? projectApi.rename(user!, edit.id, title.trim())
      : edit.kind === 'publish' ? projectApi.publish(user!, edit.id) : projectApi.remove(user!, edit.id),
    onSuccess: async () => {
      setAction(null);
      await queryClient.invalidateQueries({ queryKey: ['projects', user?.uid] });
    },
  });
  const shareExisting = useMutation({
    mutationFn: async () => {
      if (!user) return 0;
      let cursor: string | null = null;
      let count = 0;
      do {
        const page = await projectApi.list(user, cursor, undefined, false);
        for (const project of page.items) {
          if (project.shared) continue;
          await projectApi.publish(user, project.id);
          count++;
        }
        cursor = page.next_cursor;
      } while (cursor);
      return count;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['projects', user?.uid] }),
  });
  const list = useInfiniteQuery({
    queryKey: ['projects', user?.uid, 'list'],
    queryFn: ({ pageParam, signal }) => projectApi.list(user!, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor,
    enabled: Boolean(user),
  });
  const projects = list.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <section className="page-intro">
        <h1>Saved projects</h1>
        <p>Open a project to review its original request and supporting documents.</p>
        {publicProjects && user && <div className="mt-3">
          <Button variant="secondary" disabled={shareExisting.isPending || mutation.isPending} onClick={() => {
            if (window.confirm('Share all your existing projects, including their requests and supporting documents, with anyone who opens the shared workspace?')) {
              shareExisting.mutate();
            }
          }}>{shareExisting.isPending ? 'Sharing projects…' : 'Share all my projects'}</Button>
          {shareExisting.isSuccess && <p role="status">{shareExisting.data
            ? `${shareExisting.data} project(s) shared.` : 'All your projects are already shared.'}</p>}
          {shareExisting.isError && <p role="alert" className="field-error">{shareExisting.error.message} You can retry to share the remaining projects.</p>}
        </div>}
      </section>
      {list.isPending && <p role="status">Loading saved projects…</p>}
      {list.isError && !list.data && <div className="surface p-5">
        <p className="field-error" role="alert">{list.error.message}</p>
        <Button className="mt-3" onClick={() => void list.refetch()}>Try again</Button>
      </div>}
      {list.isSuccess && projects.length === 0 && <div className="surface project-empty">
        <FolderOpen size={20} aria-hidden="true" />
        <div><h2>No saved projects yet</h2><p className="text-muted">Save a request from the review screen to find it here.</p></div>
        <Link className="button button--primary" to="/"><Plus size={17} aria-hidden="true" />New project</Link>
      </div>}
      {projects.length > 0 && (
        <ol className="surface projects-list">
          {projects.map((project, index) => (
            <li key={project.id} className="project-list-item">
              <div className="project-row">
                <span className="project-number">{index + 1}.</span>
              <Link to={`/projects/${project.id}`}>
                <span>
                  <strong>{project.title}</strong>
                  <time dateTime={project.created_at}>{dateFormat.format(new Date(project.created_at))}</time>
                </span>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
                {project.editable !== false && <details className="project-menu">
                  <summary id={`project-actions-${project.id}`} className="button button--quiet" aria-label={`Actions for ${project.title}`}><MoreHorizontal size={20} aria-hidden="true" /></summary>
                  <div className="surface project-menu-actions">
                    {(['rename', 'delete', ...(publicProjects && !project.shared ? ['publish' as const] : [])] as const).map((kind) => <Button key={kind} variant="quiet" disabled={mutation.isPending}
                      onClick={(event) => {
                        const menu = event.currentTarget.closest('details');
                        if (menu) menu.open = false;
                        mutation.reset();
                        setTitle(project.title);
                        setAction({ id: project.id, kind });
                      }}>{kind === 'rename' ? 'Rename' : kind === 'publish' ? 'Share in workspace' : 'Delete'}</Button>)}
                  </div>
                </details>}
              </div>
              {action?.id === project.id && <form className={action.kind === 'delete' ? 'surface project-delete-popover' : 'project-edit'}
                role={action.kind === 'delete' ? 'dialog' : undefined}
                aria-label={action.kind === 'delete' ? `Delete ${project.title}` : undefined}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !mutation.isPending) {
                    setAction(null);
                    document.getElementById(`project-actions-${project.id}`)?.focus();
                  }
                }} onSubmit={(event) => {
                event.preventDefault();
                if (action.kind !== 'rename' || title.trim()) mutation.mutate(action);
              }}>
                {action.kind === 'rename' ? <label>Project name
                  <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required disabled={mutation.isPending} />
                </label> : action.kind === 'publish'
                  ? <p>Share the request and supporting documents for “{project.title}” with anyone who opens the shared workspace?</p>
                  : <p>Delete “{project.title}” from saved projects?</p>}
                <div className="spec-actions">
                  <Button type="submit" variant="primary" disabled={mutation.isPending}>{action.kind === 'rename' ? 'Save name' : action.kind === 'publish' ? 'Share project' : 'Confirm delete'}</Button>
                  <Button variant="quiet" autoFocus={action.kind === 'delete'} disabled={mutation.isPending} onClick={() => {
                    setAction(null);
                    document.getElementById(`project-actions-${project.id}`)?.focus();
                  }}>Cancel</Button>
                </div>
                {mutation.isError && <p className="field-error" role="alert">{mutation.error.message}</p>}
              </form>}
            </li>
          ))}
        </ol>
      )}
      {list.isFetchNextPageError && <p className="field-error" role="alert">{list.error.message}</p>}
      {list.hasNextPage && (
        <Button className="mt-4" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          {list.isFetchingNextPage ? 'Loading projects…' : 'Load more projects'}
        </Button>
      )}
    </>
  );
}

export function SavedProject() {
  const { user } = useAuth();
  const { projectId = '' } = useParams();
  const validId = /^[a-f0-9]{32}$/.test(projectId);
  const project = useQuery({
    queryKey: ['projects', user?.uid, projectId],
    queryFn: ({ signal }) => projectApi.get(user!, projectId, signal),
    enabled: Boolean(user) && validId,
  });
  return (
    <>
      {validId && project.isPending && <p role="status">Loading project…</p>}
      {(!validId || project.isError) && (
        <p role="alert" className="surface p-5">{project.error?.message ?? 'This project could not be found.'}</p>
      )}
      {project.data?.editable === false && <SourcePreview request={project.data.request} documents={project.data.documents} />}
      {project.data && project.data.editable !== false && user && (
        <Suspense fallback={<p role="status">Checking analysis…</p>}>
          <ProjectAnalysis key={`${user.uid}:${project.data.id}`} project={project.data} user={user} />
        </Suspense>
      )}
    </>
  );
}
