import type { User } from 'firebase/auth';
import { api } from './projects';

type Stage = 'extractor' | 'skeptic' | 'gap_finder' | 'recommendation';
export type Category = 'functional' | 'scope' | 'deadline' | 'responsibility' | 'data_privacy' | 'performance_availability';

interface Evidence {
  source_id: string;
  quote: string;
}

export interface Contradiction {
  id: string;
  category: Category;
  first: Evidence;
  second: Evidence;
  requirement_ids: string[];
  affected_requirements: { id: string; title: string }[];
  explanation: string;
  question: string;
}

export interface AnalysisRun {
  id: string;
  project_id: string;
  parent_run_id: string | null;
  clarification_count: number;
  status: 'queued' | 'analysis_running' | 'contradiction_detected' | 'analysis_completed'
    | 'invalid_agent_output' | 'model_unavailable' | 'analysis_failed';
  stage: Stage | null;
  result: { contradictions: Contradiction[] } | null;
  message: string | null;
}

export type AnalysisAction =
  | { kind: 'start' }
  | { kind: 'clarify'; runId: string; conflictId: string; answer: string }
  | { kind: 'retry'; runId: string };

export function running(run: AnalysisRun | null | undefined) {
  return run?.status === 'queued' || run?.status === 'analysis_running';
}

export const analysisApi = {
  latest(user: User, projectId: string, signal: AbortSignal) {
    return api<AnalysisRun | null>(user, `/analysis-runs/latest/${encodeURIComponent(projectId)}`, { signal });
  },
  submit(user: User, projectId: string, action: AnalysisAction, key: string) {
    const consent = { allow_external_processing: true } as const;
    let path = '/analyze';
    let body: object = { ...consent, project_id: projectId };
    if (action.kind === 'clarify') {
      path = '/contradictions/resolve';
      body = { ...body, run_id: action.runId, conflict_id: action.conflictId, answer: action.answer };
    } else if (action.kind === 'retry') {
      path = `/analysis-runs/${encodeURIComponent(action.runId)}/retry`;
      body = consent;
    }
    return api<AnalysisRun>(user, path, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Idempotency-Key': key },
    });
  },
};
