import type { Workspace } from './workspace';
import { api } from './projects';
import type { Evidence } from './specification';

export type SrsEntry = {
  id: string;
  title: string;
  text: string | null;
  reference_ids: string[];
  evidence: Evidence | null;
};

export type SrsDocument = {
  project_id: string;
  title: string;
  brief_version: number;
  run_id: string;
  generated_at: string;
  sections: { id: string; title: string; entries: SrsEntry[] }[];
};

export const srsApi = {
  get(user: Workspace, projectId: string, signal: AbortSignal) {
    return api<SrsDocument | null>(user, `/srs/${encodeURIComponent(projectId)}`, { signal });
  },
  generate(user: Workspace, projectId: string) {
    return api<SrsDocument>(user, '/srs/generate', {
      method: 'POST', body: JSON.stringify({ project_id: projectId }),
    });
  },
};
