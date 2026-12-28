import { WorkspaceLoading } from '../../components/WorkspaceLoading';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownUp, ArrowRight, CalendarDays, ChevronDown, FolderOpen, MoreHorizontal, Plus, Search, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { projectApi, publicProjects } from '../../api/projects';
import { Button } from '../../components/Button';
import { SourcePreview } from '../intake/SourcePreview';
import { useAuth } from '../auth/AuthProvider';
import './saved-projects.css';

const ProjectAnalysis = lazy(() => import('../analysis/ProjectAnalysis').then(({ ProjectAnalysis }) => ({ default: ProjectAnalysis })));

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const titleOrder = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export function Projects() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const view = params.get('view');
  const destination = view === 'dependencies' ? 'Dependency Graph' : view === 'srs' ? 'SRS' : null;
  const queryClient = useQueryClient();
  const [action, setAction] = useState<{ id: string; kind: 'rename' | 'delete' | 'publish' } | null>(null);
  const [title, setTitle] = useState('');
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState('');
  const [sort, setSort] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLOListElement>(null);
  const actionForm = useRef<HTMLFormElement>(null);
  const mutation = useMutation({
    mutationFn: (edit: { id: string; kind: 'rename' | 'delete' | 'publish' }) => edit.kind === 'rename'
      ? projectApi.rename(user!, edit.id, title.trim())
      : edit.kind === 'publish' ? projectApi.publish(user!, edit.id) : projectApi.remove(user!, edit.id),
    onSuccess: async () => {
      setAction(null);
      await queryClient.invalidateQueries({ queryKey: ['projects', user?.uid] });
    },
  });
  useEffect(() => {
    function dismissOutside(event: MouseEvent) {
      if (!(event.target instanceof Node)) return;
      const menu = resultsRef.current?.querySelector<HTMLDetailsElement>('.project-menu[open]');
      if (menu && !menu.contains(event.target)) menu.open = false;
      if (!mutation.isPending && actionForm.current && !actionForm.current.contains(event.target)) setAction(null);
    }

    document.addEventListener('click', dismissOutside, true);
    return () => document.removeEventListener('click', dismissOutside, true);
  }, [mutation.isPending]);

  const list = useInfiniteQuery({
    queryKey: ['projects', user?.uid, 'list'],
    queryFn: ({ pageParam, signal }) => projectApi.list(user!, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor,
    enabled: Boolean(user),
  });
  const projects = list.data?.pages.flatMap((page) => page.items) ?? [];
  const query = search.trim().toLocaleLowerCase();
  const isFiltering = Boolean(query || period);
  const needsAllPages = isFiltering || Boolean(sort);
  const { fetchNextPage, hasNextPage, isFetching, isFetchNextPageError } = list;

  useEffect(() => {
    if (needsAllPages && hasNextPage && !isFetching && !isFetchNextPageError) void fetchNextPage();
  }, [needsAllPages, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage]);

  const cutoff = new Date();
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - Number(period) + 1);
  const visible = projects.filter((project) =>
    project.title.toLocaleLowerCase().includes(query) && (!period || Date.parse(project.created_at) >= cutoff.getTime()));
  if (sort === 'name') visible.sort((a, b) => titleOrder.compare(a.title, b.title));
  if (sort === 'newest') visible.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  if (sort === 'oldest') visible.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const searching = needsAllPages && hasNextPage && !isFetchNextPageError;
  const projectCount = visible.length === 1 ? '1 project' : `${visible.length} projects`;

  function resetFilters() {
    setSearch('');
    setPeriod('');
    searchInput.current?.focus();
  }

  return (
    <div className="saved-projects">
      <header className="page-intro saved-projects-heading">
        <div>
          <h1>Saved projects</h1>
          <p>{destination ? `Choose a project to open its ${destination}.` : 'Find and manage projects in your workspace.'}</p>
        </div>
        <Link className="button button--primary" to="/"><Plus size={17} aria-hidden="true" />New project</Link>
      </header>
      {list.isPending && <WorkspaceLoading label="Loading saved projects…" />}
      {list.isError && !list.data && <div className="surface p-5">
        <p className="field-error" role="alert">{list.error.message}</p>
        <Button className="mt-3" onClick={() => void list.refetch()}>Try again</Button>
      </div>}
      {list.isSuccess && projects.length === 0 && <div className="surface project-empty">
        <FolderOpen size={20} aria-hidden="true" />
        <div><h2>No saved projects yet</h2><p className="text-muted">Save a request from the review screen to find it here.</p></div>
      </div>}
      {projects.length > 0 && (
        <section className="surface saved-projects-library" aria-label="Project library">
          <div className="saved-projects-toolbar">
            <div className="saved-projects-search" role="search" aria-label="Saved projects">
              <Search size={18} aria-hidden="true" />
              <input ref={searchInput} type="search" aria-label="Search project names" placeholder="Search project names…"
                value={search} onChange={(event) => setSearch(event.target.value)} />
              {search && <Button variant="quiet" aria-label="Clear search" onClick={() => {
                setSearch('');
                searchInput.current?.focus();
              }}><X size={17} aria-hidden="true" /></Button>}
            </div>
            <label className="saved-projects-select">
              <CalendarDays size={16} aria-hidden="true" />
              <span className="sr-only">Creation date</span>
              <select value={period} onChange={(event) => setPeriod(event.target.value)}>
                <option value="">Any date</option>
                <option value="7">Last 7 days</option>
                <option value="30">Last 30 days</option>
                <option value="90">Last 90 days</option>
              </select>
              <ChevronDown className="saved-projects-select-chevron" size={15} aria-hidden="true" />
            </label>
            <label className="saved-projects-select">
              <ArrowDownUp size={16} aria-hidden="true" />
              <span className="sr-only">Sort projects</span>
              <select value={sort} onChange={(event) => setSort(event.target.value)}>
                <option value="">Workspace order</option>
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="name">Name A–Z</option>
              </select>
              <ChevronDown className="saved-projects-select-chevron" size={15} aria-hidden="true" />
            </label>
          </div>
          <div className="saved-projects-summary">
            <p role="status">{searching ? 'Checking more projects…' : isFiltering ? `${projectCount} found`
              : hasNextPage ? `${projectCount} loaded` : projectCount}</p>
            {isFiltering && <Button variant="quiet" onClick={resetFilters}>Clear filters</Button>}
          </div>
          {visible.length > 0 ? <ol ref={resultsRef} className="projects-list" data-project-reveal>
          {visible.map((project, index) => (
            <li key={project.id} className="project-list-item">
              <div className="project-row">
                <span className="project-number">{index + 1}.</span>
              <Link to={`/projects/${project.id}${destination ? `?view=${view}` : ''}`}>
                <span className="saved-projects-name">
                  <span className="saved-projects-icon"><FolderOpen size={18} aria-hidden="true" /></span>
                  <span>
                    <strong>{project.title}</strong>
                    <time className="saved-projects-date-mobile" dateTime={project.created_at}>{dateFormat.format(new Date(project.created_at))}</time>
                  </span>
                </span>
                <time className="saved-projects-date-desktop" dateTime={project.created_at}>{dateFormat.format(new Date(project.created_at))}</time>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
                {project.editable !== false && <details className="project-menu" name="saved-project-actions" onKeyDown={(event) => {
                  if (event.key === 'Escape' && event.currentTarget.open) {
                    event.preventDefault();
                    event.currentTarget.open = false;
                    event.currentTarget.querySelector('summary')?.focus();
                  }
                }}>
                  <summary id={`project-actions-${project.id}`} className="button button--quiet" aria-label={`Actions for ${project.title}`}><MoreHorizontal size={20} aria-hidden="true" /></summary>
                  <div className="surface project-menu-actions">
                    {(['rename', ...(project.can_delete !== false ? ['delete' as const] : []), ...(publicProjects && !project.shared ? ['publish' as const] : [])] as const).map((kind) => <Button key={kind} variant="quiet" disabled={mutation.isPending}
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
              {action?.id === project.id && <form ref={actionForm} className={action.kind === 'delete' ? 'surface project-delete-popover' : 'project-edit'}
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
          </ol> : !searching && !hasNextPage && <div className="saved-projects-no-results">
            <Search size={22} aria-hidden="true" />
            <h2>No matching projects</h2>
            <p>Try a different name or choose a wider date range.</p>
          </div>}
        </section>
      )}
      {list.isFetchNextPageError && <p className="field-error" role="alert">{list.error.message}</p>}
      {list.hasNextPage && (!needsAllPages || isFetchNextPageError) && (
        <Button className="mt-4" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          {list.isFetchingNextPage ? 'Loading projects…' : 'Load more projects'}
        </Button>
      )}
    </div>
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
      {validId && project.isPending && <WorkspaceLoading label="Loading project…" />}
      {(!validId || project.isError) && (
        <p role="alert" className="surface p-5">{project.error?.message ?? 'This project could not be found.'}</p>
      )}
      {project.data?.editable === false && <SourcePreview request={project.data.request} documents={project.data.documents} />}
      {project.data && project.data.editable !== false && user && (
        <Suspense fallback={<WorkspaceLoading label="Checking analysis…" />}>
          <ProjectAnalysis key={`${user.uid}:${project.data.id}`} project={project.data} user={user} />
        </Suspense>
      )}
    </>
  );
}
