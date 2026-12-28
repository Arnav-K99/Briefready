import { sharedWorkspace } from '../api/workspace';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useLocation, useMatches, useNavigationType } from 'react-router-dom';
import { ClipboardList, FileText, FolderOpen, GitFork, MessagesSquare, Moon, Plus, Reply, Sun } from 'lucide-react';
import type { Project } from '../api/projects';
import { useAuth } from '../features/auth/AuthProvider';
import { showRound3Features } from './roundFeatures';
import { demoLink, demoPath, demoStages } from '../features/demo/market';
import { useDraft } from '../features/intake/draft';
import { HowItWorks } from '../features/walkthrough/HowItWorks';
import { useBrief } from '../features/brief/useBrief';

const projectStages = [
  { title: 'Specification', view: 'specification', Icon: ClipboardList },
  { title: 'Client questions', view: 'questions', Icon: MessagesSquare },
  { title: 'Client responses', view: 'responses', Icon: Reply },
  { title: 'Project brief', view: 'brief', Icon: FileText },
];

export function WorkspaceLayout() {
  const [dark, setDark] = useState(() => localStorage.getItem('briefready.theme') === 'dark');
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('briefready.theme', dark ? 'dark' : 'light');
  }, [dark]);
  const { pathname, search, hash } = useLocation();
  const navigationType = useNavigationType();
  const savedProjectId = /^\/projects\/([a-f0-9]{32})$/.exec(pathname)?.[1];
  const stage = new URLSearchParams(search).get('view') ?? 'specification';
  const inDemo = pathname === demoPath;
  const demoStage = demoStages.find(({ id }) => id === stage && search) ?? demoStages[0];
  const pageKey = inDemo ? demoLink(demoStage.id) : savedProjectId ? `${pathname}:${stage}` : pathname;
  const { user } = useAuth();
  const brief = useBrief(user, showRound3Features ? savedProjectId : undefined);
  const { data: savedProject } = useQuery<Project>({
    queryKey: ['projects', user?.uid, savedProjectId],
    enabled: false,
  });
  const routeTitle = (useMatches().at(-1)?.handle as { title?: string } | undefined)?.title ?? 'Workspace';
  const hasRequest = useDraft((state) => Boolean(state.request.trim()));
  const hasDraft = useDraft((state) => Boolean(state.request || state.documents.length));
  const sample = useDraft((state) => state.sample);
  const projectTitle = inDemo ? 'Neighbourhood Market'
    : savedProjectId ? savedProject?.title ?? 'Project'
    : sample?.name;
  const pageTitle = projectTitle ?? routeTitle;
  const mainRef = useRef<HTMLElement>(null);
  const previousPath = useRef(pageKey);

  useEffect(() => {
    document.title = `${pageTitle} | BriefReady`;
    if (previousPath.current !== pageKey) {
      previousPath.current = pageKey;
      if (!hash && navigationType !== 'POP') {
        mainRef.current?.focus({ preventScroll: true });
        window.scrollTo(0, 0);
      }
    }
  }, [pageTitle, pageKey, hash, navigationType]);

  useEffect(() => {
    if (!hasDraft) return;
    function warnAboutDraft(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warnAboutDraft);
    return () => window.removeEventListener('beforeunload', warnAboutDraft);
  }, [hasDraft]);

  return (
    <div className="workspace">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <aside className="sidebar">
        <Link to="/" className="wordmark" aria-label="BriefReady home" translate="no">
          <span className="wordmark-icon" aria-hidden="true">b.</span>
          briefready
        </Link>
        <div className="workspace-card" key={savedProjectId ?? 'draft'} data-project-open={Boolean(savedProjectId)}>
          <FolderOpen aria-hidden="true" size={17} />
          <div className="min-w-0">
            <div className="workspace-label">Current project</div>
            <div className="font-semibold [overflow-wrap:anywhere]">{projectTitle ?? (hasDraft ? 'Untitled project' : 'New project')}</div>
          </div>
        </div>
        <nav aria-label="Project workflow" className="workflow">
          <NavLink to="/" end className="nav-item"><Plus aria-hidden="true" />New project</NavLink>
          {!inDemo && hasRequest && <NavLink to="/review" className="nav-item"><FolderOpen aria-hidden="true" />Request review</NavLink>}
          <NavLink to="/projects" end className="nav-item"><FileText aria-hidden="true" />Saved projects</NavLink>
          {inDemo && demoStages.map(({ id, title }) => (
            <Link key={id} to={demoLink(id)} aria-current={demoStage.id === id ? 'page' : undefined} className="nav-item">
              <FileText aria-hidden="true" />{title}
            </Link>
          ))}
          {savedProjectId && <div key={savedProjectId} className="project-navigation" data-project-reveal>
            {projectStages.map(({ title, view, Icon }) => (
              <Link key={view} to={view === 'specification' ? pathname : `${pathname}?view=${view}`}
                aria-current={stage === view ? 'page' : undefined} className="nav-item">
                <Icon aria-hidden="true" />{title}
              </Link>
            ))}
            {showRound3Features && brief.data?.status === 'approved' && <>
              <Link to={`${pathname}?view=dependencies`} aria-current={stage === 'dependencies' ? 'page' : undefined} className="nav-item">
                <GitFork aria-hidden="true" />Dependency Graph
              </Link>
              <Link to={`${pathname}?view=srs`} aria-current={stage === 'srs' ? 'page' : undefined} className="nav-item">
                <ClipboardList aria-hidden="true" />SRS
              </Link>
            </>}
          </div>}
        </nav>
        <div className="sidebar-footer">
          <HowItWorks />
          <button type="button" className="nav-item sidebar-theme-toggle" aria-label="Dark mode" aria-pressed={dark}
            title={dark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => setDark(!dark)}>
            {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          </button>
          <p className="sidebar-note">{inDemo ? 'This walkthrough uses prepared sample results.' : sharedWorkspace ? 'Projects are shared in this workspace.' : 'Saved projects are available in this browser.'}</p>
        </div>
      </aside>
      <div className="min-w-0">
        {!savedProjectId && <header className="topbar">
          <span className="topbar-title">{pageTitle}</span>
          <div className="account-controls">
            {(inDemo || sample) && <span className="mode">Demo Data</span>}
          </div>
        </header>}
        <main id="main-content" className="page" ref={mainRef} tabIndex={-1}
          aria-label={savedProjectId ? pageTitle : undefined}><Outlet /></main>
      </div>
    </div>
  );
}
