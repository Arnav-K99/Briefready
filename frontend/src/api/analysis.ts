import type { WorkspaceUser as User } from './workspace';
import { api } from './projects';

export type Stage = 'extractor' | 'skeptic' | 'gap_finder' | 'recommendation';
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
  follow_up?: { reason: string; question: string } | null;
}

export type AnalysisResult = {
  contradictions: Contradiction[];
  requirements?: { id: string; title: string; status: 'confirmed' | 'unclear' }[];
  gaps?: { id: string; decision: string }[];
};

export interface AnalysisRun {
  id: string;
  project_id: string;
  parent_run_id: string | null;
  clarification_count: number;
  saved_clarifications?: Record<string, string>;
  status: 'queued' | 'analysis_running' | 'contradiction_detected' | 'analysis_completed'
    | 'invalid_agent_output' | 'model_unavailable' | 'analysis_failed';
  stage: Stage | null;
  result: AnalysisResult | null;
  message: string | null;
}

export type ClarificationAnswer = { conflict_id: string; answer: string };

export type AnalysisAction =
  | { kind: 'start' }
  | { kind: 'clarify'; runId: string; clarifications: ClarificationAnswer[] }
  | { kind: 'retry'; runId: string };

export function running(run: AnalysisRun | null | undefined) {
  return run?.status === 'queued' || run?.status === 'analysis_running';
}

export const analysisApi = {
  latest(user: User, projectId: string, signal: AbortSignal) {
    return api<AnalysisRun | null>(user, `/analysis-runs/latest/${encodeURIComponent(projectId)}`, { signal });
  },
  get(user: User, runId: string, signal: AbortSignal) {
    return api<AnalysisRun>(user, `/analysis-runs/${encodeURIComponent(runId)}`, { signal });
  },
  submit(user: User, projectId: string, action: AnalysisAction, key: string) {
    const consent = { allow_external_processing: true } as const;
    let path = '/analyze';
    let body: object = { ...consent, project_id: projectId };
    if (action.kind === 'clarify') {
      path = '/contradictions/recheck';
      body = { ...body, run_id: action.runId, clarifications: action.clarifications };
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

const groqFallback = import.meta.env.VITE_GROQ_FALLBACK;
export const scriptedPreview = import.meta.env.DEV && import.meta.env.VITE_SCRIPTED_ANALYSIS === 'true';
export const groqZdr = import.meta.env.VITE_ANALYSIS_PROVIDER === 'groq-zdr';
export const zdrNotice = 'AI provider zero data retention: Groq does not retain prompts or outputs under its ZDR setting. BriefReady stores your project and analysis in Firestore so you can reopen them.';
export const analysisProviderName = scriptedPreview ? 'the local test model' : groqZdr ? 'Groq' : import.meta.env.VITE_ANALYSIS_PROVIDER === 'groq'
  ? groqFallback === 'none' ? 'Groq' : `Groq or its ${groqFallback === 'nvidia' ? 'NVIDIA' : 'Gemini'} fallback`
  : 'NVIDIA';
