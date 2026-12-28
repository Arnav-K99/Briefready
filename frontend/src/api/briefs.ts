import type { WorkspaceUser as User } from './workspace';
import type { JSONContent } from '@tiptap/react';
import type { AnalysisRun } from './analysis';
import { api } from './projects';

export interface BriefVersionSummary {
  version: number;
  run_id: string;
  title: string;
  summary: string;
  created_at: string;
  restored_from?: number | null;
  last_approved_at?: string | null;
}

export interface BriefVersion extends BriefVersionSummary {
  content: JSONContent;
}

export interface Brief extends BriefVersion {
  id: string;
  status: 'draft' | 'approved' | 'returned' | 'outdated';
  active_run_id?: string | null;
  approved_at?: string | null;
}

export function isBriefApproved(brief: Brief | null | undefined) {
  return brief?.status === 'approved' || (brief?.status === 'outdated' && Boolean(brief.approved_at));
}

export type BriefAction =
  | { kind: 'generate' }
  | { kind: 'edit'; version: number; content: JSONContent }
  | { kind: 'approve' | 'return'; version: number }
  | { kind: 'restore'; version: number; restore: number };

const base = (id: string) => `/brief/${encodeURIComponent(id)}`;

export const briefApi = {
  get(user: User, id: string, signal: AbortSignal) {
    return api<Brief | null>(user, base(id), { signal });
  },
  history(user: User, id: string, before: number | undefined, signal: AbortSignal) {
    return api<{ items: BriefVersionSummary[]; next_before: number | null }>(
      user, `${base(id)}/versions${before ? `?before=${before}` : ''}`, { signal },
    );
  },
  version(user: User, id: string, version: number, signal: AbortSignal) {
    return api<BriefVersion>(user, `${base(id)}/versions/${version}`, { signal });
  },
  change(user: User, id: string, action: BriefAction) {
    if (action.kind === 'generate') {
      return api<Brief>(user, '/brief/generate', { method: 'POST', body: JSON.stringify({ project_id: id }) });
    }
    let path = base(id);
    let body: object = { expected_version: action.version };
    if (action.kind === 'edit') body = { ...body, content: action.content };
    if (action.kind === 'approve' || action.kind === 'return') path += `/${action.kind}`;
    if (action.kind === 'restore') {
      path += '/versions/restore';
      body = { ...body, version: action.restore };
    }
    return api<Brief>(user, path, { method: action.kind === 'edit' ? 'PATCH' : 'POST', body: JSON.stringify(body) });
  },
  refine(user: User, brief: Brief, runId: string, update: string, key: string) {
    return api<AnalysisRun>(user, `${base(brief.id)}/refine`, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({
        expected_version: brief.version, run_id: runId, update, allow_external_processing: true,
      }),
    });
  },
};
