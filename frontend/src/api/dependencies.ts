import type { WorkspaceUser as User } from './workspace';
import { api } from './projects';

export interface GraphEvidence {
  source_id: string;
  quote: string;
}

export interface GraphNode {
  id: string;
  requirement_id: string;
  title: string;
  kind: 'requirement' | 'sub_feature';
  evidence: GraphEvidence;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: 'contains' | 'prerequisite';
  evidence: GraphEvidence;
}

export interface DependencyGraph {
  project_id: string;
  title: string;
  brief_version: number;
  run_id: string;
  generated_at: string;
  format_version?: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export const dependencyApi = {
  get(user: User, projectId: string, signal: AbortSignal) {
    return api<DependencyGraph | null>(user, `/dependency-graph/${encodeURIComponent(projectId)}`, { signal });
  },
  generate(user: User, projectId: string) {
    return api<DependencyGraph>(user, '/dependency-graph/generate', {
      method: 'POST', body: JSON.stringify({ project_id: projectId }),
    });
  },
};
