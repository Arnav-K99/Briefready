import { FirebaseError } from 'firebase/app';
import type { WorkspaceUser as User } from './workspace';
import type { SourceDocument } from '../features/intake/draft';

export interface ProjectSummary {
  id: string;
  title: string;
  created_at: string;
  editable?: boolean;
  shared?: boolean;
}

export interface Project extends ProjectSummary {
  request: string;
  documents: Omit<SourceDocument, 'id'>[];
}

export type ProjectDraft = Pick<Project, 'title' | 'request' | 'documents'>;

interface ProjectPage {
  items: ProjectSummary[];
  next_cursor: string | null;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const baseUrl = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

export function warmProjectService() {
  if (!baseUrl) return;
  // Start the hosting instance while the visitor is writing their request.
  void fetch(`${baseUrl}/health`, {
    mode: 'no-cors',
    cache: 'no-store',
    signal: AbortSignal.timeout(75_000),
  }).catch(() => {});
}

export async function api<T>(user: User | null, path: string, options: RequestInit = {}): Promise<T> {
  if (!baseUrl) throw new ApiError(503, 'The saved projects service is not configured.');
  let token: string;
  try {
    token = user ? await user.getIdToken() : '';
  } catch (error) {
    if (error instanceof FirebaseError && [
      'auth/invalid-refresh-token', 'auth/user-token-expired', 'auth/user-disabled', 'auth/user-not-found',
    ].includes(error.code)) {
      throw new ApiError(401, 'Your sign-in session expired. Copy any unsaved work, then sign out and sign in again.');
    }
    if (error instanceof FirebaseError && error.code === 'auth/network-request-failed') {
      throw new ApiError(503, 'Could not reach the sign-in service. Your draft is still in this tab.');
    }
    throw error;
  }
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/v1${path}`, {
      ...options,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch (error) {
    if (options.signal?.reason?.name === 'TimeoutError') {
      throw new ApiError(504, 'Saving took too long. Your draft is still here. Try saving again.');
    }
    if (options.signal?.aborted) throw error;
    throw new ApiError(503, 'Could not reach saved projects. Check your connection and try again.');
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const message = body?.detail?.message;
    throw new ApiError(response.status, typeof message === 'string' ? message : 'Saved projects are temporarily unavailable.');
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export const publicProjects = import.meta.env.VITE_PUBLIC_PROJECTS === 'true';

export const projectApi = {
  list(user: User, after: string | null, signal?: AbortSignal, includeShared = publicProjects) {
    const params = new URLSearchParams();
    if (after) params.set('after', after);
    if (includeShared) params.set('shared', 'true');
    return api<ProjectPage>(user, `/projects?${params}`, { signal });
  },
  get(user: User, id: string, signal: AbortSignal) {
    return api<Project>(user, `/projects/${encodeURIComponent(id)}${publicProjects ? '?shared=true' : ''}`, { signal });
  },
  publish(user: User, id: string) {
    return api<ProjectSummary>(user, `/projects/${encodeURIComponent(id)}/publish`, { method: 'POST' });
  },
  rename(user: User, id: string, title: string) {
    return api<ProjectSummary>(user, `/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH', body: JSON.stringify({ title }),
    });
  },
  remove(user: User, id: string) {
    return api<ProjectSummary>(user, `/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  create(user: User, draft: ProjectDraft, idempotencyKey: string) {
    return api<Project>(user, '/projects', {
      method: 'POST',
      body: JSON.stringify(publicProjects ? { ...draft, shared: true } : draft),
      headers: { 'Idempotency-Key': idempotencyKey },
      signal: AbortSignal.timeout(75_000),
    });
  },
};
