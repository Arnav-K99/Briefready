import type { WorkspaceUser as User } from './workspace';
import { api } from './projects';

export type SrsBlock = {
  label: string;
  text: string | null;
  items: string[];
  ordered: boolean;
};

export type SrsEntry = {
  id: string;
  title: string;
  text: string | null;
  reference_ids: string[];
  blocks?: SrsBlock[];
};

export type SrsDocument = {
  project_id: string;
  title: string;
  brief_version: number;
  run_id: string;
  generated_at: string;
  format_version?: number;
  sections: { id: string; title: string; summary?: string | null; entries: SrsEntry[] }[];
};

export const srsApi = {
  get(user: User, projectId: string, signal: AbortSignal) {
    return api<SrsDocument | null>(user, `/srs/${encodeURIComponent(projectId)}`, { signal });
  },
  generate(user: User, projectId: string) {
    return api<SrsDocument>(user, '/srs/generate', {
      method: 'POST', body: JSON.stringify({ project_id: projectId }),
    });
  },
};
