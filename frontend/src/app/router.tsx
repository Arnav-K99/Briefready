import { WorkspaceLoading } from '../components/WorkspaceLoading';
import { ClientLink } from '../features/client/ClientLink';
import { createBrowserRouter, Link, Navigate, Outlet, useRouteError } from 'react-router-dom';
import { Button } from '../components/Button';
import { useDraft } from '../features/intake/draft';
import { WorkspaceLayout } from './WorkspaceLayout';
import { Intake } from '../features/intake/Intake';
import { RequestReview } from '../features/intake/RequestReview';
import { useAuth } from '../features/auth/AuthProvider';
import { Projects, SavedProject } from '../features/projects/Projects';

function WorkspaceError() {
  const error = useRouteError();
  const hasDraft = useDraft((draft) => Boolean(draft.request || draft.documents.length));
  const staleAsset = error instanceof Error && /dynamically imported module|importing a module script|loading chunk/i.test(error.message);
  return (
    <main className="account-page mx-auto p-5">
      <section className="surface spec-panel" aria-labelledby="workspace-error-title">
        <h1 id="workspace-error-title">{staleAsset ? 'This page could not load' : 'Something went wrong'}</h1>
        <p>{staleAsset
          ? 'The app may have been updated while this tab was open. Reload to get the latest version.'
          : 'Reload to try opening the page again.'}</p>
        {hasDraft && <p>Your unsaved request is still in this tab. Return to intake to copy it before reloading.</p>}
        <div className="review-footer">
          <Button variant="primary" onClick={() => window.location.reload()}>Reload page</Button>
          <Link to="/" className="button button--secondary">Back to project intake</Link>
        </div>
      </section>
    </main>
  );
}

function ProjectSession() {
  const { user, ready } = useAuth();
  if (!ready) return <WorkspaceLoading label="Opening your workspace…" />;
  return user ? <Outlet /> : <div className="surface p-5">
    <p role="alert">Could not open your workspace. Check your connection and try again.</p>
    <Button className="mt-3" onClick={() => window.location.reload()}>Try again</Button>
  </div>;
}

export const router = createBrowserRouter([
  { path: '/client', element: <ClientLink /> },
  {
    element: <WorkspaceLayout />,
    errorElement: <WorkspaceError />,
    children: [
      {
        index: true,
        element: <Intake />,
        handle: { title: 'New project' },
      },
      { path: 'demo/market', lazy: async () => ({
        Component: (await import('../features/demo/MarketDemo')).MarketDemo,
      }), handle: { title: 'Neighbourhood Market demo' } },
      { path: 'review', element: <RequestReview />, handle: { title: 'Request review' } },
      { path: 'sign-in', element: <Navigate to="/" replace /> },
      { path: 'sign-up', element: <Navigate to="/" replace /> },
      { element: <ProjectSession />, children: [
        { path: 'projects', element: <Projects />, handle: { title: 'Saved projects' } },
        { path: 'projects/:projectId', element: <SavedProject />, handle: { title: 'Saved project' } },
      ] },
      {
        path: '*',
        handle: { title: 'Page unavailable' },
        element: (
          <section className="surface p-6">
            <h1>Page unavailable</h1>
            <p className="text-muted">Open a new project to return to your workspace.</p>
            <Link to="/" className="button button--secondary mt-4">Back to new project</Link>
          </section>
        ),
      },
    ],
  },
]);
