import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, FolderOpen, Plus } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { Link, useParams } from 'react-router-dom';
import { projectApi } from '../../api/projects';
import { Button } from '../../components/Button';
import { useAuth } from '../auth/AuthProvider';

const ProjectAnalysis = lazy(() => import('../analysis/ProjectAnalysis').then(({ ProjectAnalysis }) => ({ default: ProjectAnalysis })));

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function Projects() {
  const { user } = useAuth();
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
        <ul className="surface projects-list">
          {projects.map((project) => (
            <li key={project.id}>
              <Link to={`/projects/${project.id}`}>
                <span>
                  <strong>{project.title}</strong>
                  <time dateTime={project.created_at}>{dateFormat.format(new Date(project.created_at))}</time>
                </span>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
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
      <section className="page-intro">
        <h1 className="break-words">{project.data?.title ?? 'Saved project'}</h1>
        {project.data && <p>Saved {dateFormat.format(new Date(project.data.created_at))}</p>}
      </section>
      {validId && project.isPending && <p role="status">Loading project…</p>}
      {(!validId || project.isError) && (
        <p role="alert" className="surface p-5">{project.error?.message ?? 'This project could not be found.'}</p>
      )}
      {project.data && user && (
        <Suspense fallback={<p role="status">Checking analysis…</p>}>
          <ProjectAnalysis key={`${user.uid}:${project.data.id}`} project={project.data} user={user} />
        </Suspense>
      )}
      <div className="review-footer">
        <Link to="/projects" className="button button--secondary"><ArrowLeft size={17} aria-hidden="true" />Saved projects</Link>
      </div>
    </>
  );
}
