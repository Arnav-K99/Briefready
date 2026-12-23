import type { Workspace } from './workspace';
import type { AnalysisRun } from './analysis';
import { api } from './projects';

export type Priority = 'high' | 'medium' | 'low';
export type Status = 'confirmed' | 'unclear' | 'missing';
export type Evidence = { source_id: string; quote: string };
export type Requirement = {
  id: string; title: string; description: string; status: Exclude<Status, 'missing'>; criticality: Priority;
  kind?: string; evidence: Evidence; sub_features: { title: string; evidence: Evidence }[];
};
export type Question = {
  id: string; decision: string; status: 'unclear' | 'missing'; priority: Priority; question: string;
  reason: string; evidence: Evidence | null; related_requirement_ids: string[];
  follow_up?: { previous_question_id: string; previous_statement: string; answer: Evidence } | null;
};
export type QuestionEntry = { question: Question; answer: string | null; current: boolean };
export type Recommendation = {
  id: string; requirement_id: string; title: string; explanation: string; reason: string;
  benefit: string; trade_offs: string; approval_state: 'proposed';
};
export type Review = { state: 'considered' | 'modified' | 'rejected'; modification: string | null };
export type Deliverable = {
  requirement_id: string; name: string; source: Evidence | null; status: 'confirmed' | 'to_be_confirmed';
};
export type Specification = {
  run_id: string;
  revision: number;
  applied_response_count: number;
  analysis: {
    requirements: Requirement[];
    issues: { requirement_id: string; issue_type: 'ambiguity' | 'unsupported' | 'incomplete'; explanation: string }[];
    recommendations: Recommendation[];
    deliverables: Deliverable[];
    resolutions: { conflict_id: string; explanation: string }[];
  };
  questions: QuestionEntry[];
  completed: Record<string, boolean>;
  reviews: Record<string, Review>;
};

export type Change =
  | { kind: 'responses'; responses: { question_id: string; answer: string | null }[] }
  | { kind: 'deliverable'; deliverable_id: string; completed: boolean }
  | ({ kind: 'recommendation'; recommendation_id: string } & Review);

export const specificationApi = {
  get(user: Workspace, projectId: string, signal: AbortSignal) {
    return api<Specification>(user, `/specification/${encodeURIComponent(projectId)}`, { signal });
  },
  write(user: Workspace, projectId: string, spec: Specification, change: Change) {
    const { kind, ...payload } = change;
    const paths = {
      responses: '/client-responses', deliverable: '/specification/deliverables',
      recommendation: '/specification/recommendations',
    };
    return api<Specification>(user, paths[kind], {
      method: kind === 'responses' ? 'POST' : 'PATCH',
      body: JSON.stringify({ project_id: projectId, run_id: spec.run_id, revision: spec.revision, ...payload }),
    });
  },
  rerun(user: Workspace, projectId: string, spec: Specification, key: string) {
    return api<AnalysisRun>(user, '/client-responses/reanalyze', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({
        project_id: projectId, run_id: spec.run_id, revision: spec.revision, allow_external_processing: true,
      }),
    });
  },
};
