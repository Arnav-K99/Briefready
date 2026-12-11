import { createBrowserRouter, Link } from 'react-router-dom';
import { WorkspaceLayout } from './WorkspaceLayout';
import { Intake } from '../features/intake/Intake';
import { RequestReview } from '../features/intake/RequestReview';
import { AuthPage, RequireAuth } from '../features/auth/AuthPage';
import { Projects, SavedProject } from '../features/projects/Projects';

export const router = createBrowserRouter([
  {
    element: <WorkspaceLayout />,
    children: [
      { index: true, element: <Intake />, handle: { title: 'New project' } },
      { path: 'review', element: <RequestReview />, handle: { title: 'Request review' } },
      { path: 'sign-in', element: <AuthPage key="sign-in" mode="sign-in" />, handle: { title: 'Sign in' } },
      { path: 'sign-up', element: <AuthPage key="sign-up" mode="sign-up" />, handle: { title: 'Create an account' } },
      {
        element: <RequireAuth />,
        children: [
          { path: 'projects', element: <Projects />, handle: { title: 'Saved projects' } },
          { path: 'projects/:projectId', element: <SavedProject />, handle: { title: 'Saved project' } },
        ],
      },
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
