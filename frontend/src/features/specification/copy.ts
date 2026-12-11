import { useState } from 'react';
import type { QuestionEntry, Recommendation, Requirement, Review, Specification } from '../../api/specification';

export type Copy = (text: string, label: string) => void;

export function useCopy() {
  const [message, setMessage] = useState('');
  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setMessage(`${label} copied.`);
    } catch {
      setMessage(`Could not copy ${label.toLowerCase()}. Check your browser clipboard permissions.`);
    }
  }
  return { copy, message };
}

export function formatQuestion({ question, answer, current }: QuestionEntry) {
  return [question.id, question.priority, question.question, question.reason,
    question.related_requirement_ids.join(', ') || 'Project decision',
    !current ? 'Archived question' : answer ? 'Answer saved' : 'Awaiting answer'].join(' | ');
}

export function formatRequirement(item: Requirement) {
  return [
    `${item.id} · ${item.title}`, `${item.status} · ${item.criticality} criticality`, item.description,
    `Client wording (${item.evidence.source_id}): “${item.evidence.quote}”`,
    ...item.sub_features.map((feature) => `- ${feature.title}: “${feature.evidence.quote}”`),
  ].join('\n');
}

export function formatRecommendation(item: Recommendation, review?: Review) {
  return [
    item.title, `Related requirement: ${item.requirement_id}`, item.explanation,
    `Why: ${item.reason}`, `Benefit: ${item.benefit}`, `Trade-offs: ${item.trade_offs}`,
    `Review: ${review?.state ?? 'proposed'}`, review?.modification ?? '',
  ].filter(Boolean).join('\n');
}

export function formatChecklist(spec: Specification) {
  return spec.analysis.deliverables.map((item) =>
    `[${spec.completed[item.requirement_id] ? 'x' : ' '}] ${item.name} · ${item.requirement_id} · ${item.status === 'confirmed' ? 'Confirmed' : 'To be confirmed'}${item.source ? ` · “${item.source.quote}”` : ''}`,
  ).join('\n');
}

export function formatRequirements(spec: Specification) {
  return [
    ...spec.analysis.requirements.map(formatRequirement),
    ...spec.questions.filter((item) => item.current).map((item) => formatQuestion(item)),
  ].join('\n\n');
}

export function formatSpecification(spec: Specification) {
  return [
    'User requirements', formatRequirements(spec),
    'Deliverables checklist', formatChecklist(spec),
    'Requirement issues', ...spec.analysis.issues.map((issue) => `${issue.requirement_id} · ${issue.issue_type} · ${issue.explanation}`),
    'Recommendations', ...spec.analysis.recommendations.map((item) => formatRecommendation(item, spec.reviews[item.id])),
  ].join('\n\n');
}
