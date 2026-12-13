import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { signOut } from 'firebase/auth';
import { Link, NavLink, Outlet, useLocation, useMatches, useNavigationType } from 'react-router-dom';
import { ClipboardList, FileText, FolderOpen, GitFork, MessagesSquare, Plus, Reply } from 'lucide-react';
import { Button } from '../components/Button';
import type { Project } from '../api/projects';
import { useAuth } from '../features/auth/AuthProvider';
import { firebaseAuth } from '../features/auth/firebase';
import { useBrief } from '../features/brief/useBrief';
import { demoLink, demoPath, demoStages } from '../features/demo/market';
import { useDraft } from '../features/intake/draft';

const savedDateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

const projectStages = [
  { title: 'Specification', view: 'specification', Icon: ClipboardList },
  { title: 'Client questions', view: 'questions', Icon: MessagesSquare },
  { title: 'Client responses', view: 'responses', Icon: Reply },
  { title: 'Project brief', view: 'brief', Icon: FileText },
];

export function WorkspaceLayout() {
  const { pathname, search, hash } = useLocation();
  const navigationType = useNavigationType();
  const savedProjectId = /^\/projects\/([a-f0-9]{32})$/.exec(pathname)?.[1];
  const stage = new URLSearchParams(search).get('view') ?? 'specification';
  const inDemo = pathname === demoPath;
  const demoStage = demoStages.find(({ id }) => id === stage && search) ?? demoStages[0];
  const pageKey = inDemo ? demoLink(demoStage.id) : savedProjectId ? `${pathname}:${stage}` : pathname;
  const { user, ready } = useAuth();
  const brief = useBrief(user, savedProjectId);
  const { data: savedProject } = useQuery<Project>({
    queryKey: ['projects', user?.uid, savedProjectId],
    enabled: false,
  });
  const [leaving, setLeaving] = useState(false);
  const [signOutError, setSignOutError] = useState('');

  async function leaveAccount() {
    if (!firebaseAuth || leaving) return;
    if (hasDraft && !sample && !window.confirm('Sign out and discard your unsaved draft?')) return;
    setLeaving(true);
    setSignOutError('');
    try {
      await signOut(firebaseAuth);
    } catch {
      setSignOutError('Could not sign out. Try again.');
    } finally {
      setLeaving(false);
    }
  }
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
        <div className="workspace-card">
          <FolderOpen aria-hidden="true" size={17} />
          <div className="min-w-0">
            <div className="workspace-label">Current project</div>
            <div className="font-semibold [overflow-wrap:anywhere]">{projectTitle ?? (hasDraft ? 'Untitled project' : 'New project')}</div>
          </div>
        </div>
        <nav aria-label="Project workflow" className="workflow">
          <NavLink to="/" end className="nav-item"><Plus aria-hidden="true" />New project</NavLink>
          {!inDemo && hasRequest && <NavLink to="/review" className="nav-item"><FolderOpen aria-hidden="true" />Request review</NavLink>}
          {user && <NavLink to="/projects" end className="nav-item"><FileText aria-hidden="true" />Saved projects</NavLink>}
          {inDemo && demoStages.map(({ id, title }) => (
            <Link key={id} to={demoLink(id)} aria-current={demoStage.id === id ? 'page' : undefined} className="nav-item">
              <FileText aria-hidden="true" />{title}
            </Link>
          ))}
          {savedProjectId && projectStages.map(({ title, view, Icon }) => (
            <Link key={view} to={view === "specification" ? pathname : `${pathname}?view=${view}`}
              aria-current={stage === view ? 'page' : undefined} className="nav-item">
              <Icon aria-hidden="true" />{title}
            </Link>
          ))}
          {savedProjectId && brief.data?.status === 'approved' && (<>
            <Link to={`${pathname}?view=dependencies`} aria-current={stage === 'dependencies' ? 'page' : undefined} className="nav-item">
              <GitFork aria-hidden="true" />Dependency Graph
            </Link>
            <Link to={`${pathname}?view=srs`} aria-current={stage === 'srs' ? 'page' : undefined} className="nav-item">
              <ClipboardList aria-hidden="true" />SRS
            </Link>
          </>)}
        </nav>
        <p className="sidebar-note">{inDemo ? 'This walkthrough uses prepared sample results.' : 'Drafts reset when you refresh or close this tab.'}</p>
      </aside>
      <div className="min-w-0">
        <header className="topbar">
          {savedProjectId ? (
            <div className="topbar-project">
              <h1 className="topbar-title" id="project-title">{pageTitle}</h1>
              {savedProject && (
                <time className="topbar-date" dateTime={savedProject.created_at}>
                  Saved {savedDateFormat.format(new Date(savedProject.created_at))}
                </time>
              )}
            </div>
          ) : <span className="topbar-title">{pageTitle}</span>}
          <div className="account-controls">
            {(inDemo || sample || !user) && <span className="mode">{inDemo || sample ? 'Demo Data' : 'Local workspace'}</span>}
            {ready && (user ? (
              <Button variant="quiet" onClick={() => void leaveAccount()} disabled={leaving}>
                {leaving ? 'Signing out…' : 'Sign out'}
              </Button>
            ) : <Link to="/sign-in" className="button button--quiet">Sign in</Link>)}
          </div>
          {signOutError && <p className="field-error" role="alert">{signOutError}</p>}
        </header>
        <main id="main-content" className="page" ref={mainRef} tabIndex={-1}
          aria-labelledby={savedProjectId ? 'project-title' : undefined}><Outlet /></main>
      </div>
    </div>
  );
}
