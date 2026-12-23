import type { Workspace } from './workspace';
import type { SourceDocument } from '../features/intake/draft';

export interface ProjectSummary {
  id: string;
  title: string;
  created_at: string;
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

export async function api<T>(user: Workspace, path: string, options: RequestInit = {}): Promise<T> {
  if (!baseUrl) throw new ApiError(503, 'The saved projects service is not configured.');
  let token: string;
  try {
    token = user.getToken();
  } catch {
    throw new ApiError(503, 'Allow browser site storage to access your saved projects.');
  }
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/v1${path}`, {
      ...options,
      headers: {
        ...options.headers,
        Authorization: `Bearer workspace.${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(503, 'Could not reach saved projects. Check your connection and try again.');
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const message = body?.detail?.message;
    throw new ApiError(response.status, typeof message === 'string' ? message : 'Saved projects are temporarily unavailable.');
  }
  return response.json() as Promise<T>;
}

export const projectApi = {
  list(user: Workspace, after: string | null, signal: AbortSignal) {
    const params = after ? `?after=${encodeURIComponent(after)}` : '';
    return api<ProjectPage>(user, `/projects${params}`, { signal });
  },
  get(user: Workspace, id: string, signal: AbortSignal) {
    return api<Project>(user, `/projects/${encodeURIComponent(id)}`, { signal });
  },
  rename(user: Workspace, id: string, title: string) {
    return api<ProjectSummary>(user, `/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH', body: JSON.stringify({ title }),
    });
  },
  remove(user: Workspace, id: string) {
    return api<ProjectSummary>(user, `/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  create(user: Workspace, draft: ProjectDraft, idempotencyKey: string) {
    return api<Project>(user, '/projects', {
      method: 'POST',
      body: JSON.stringify(draft),
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  },
};
