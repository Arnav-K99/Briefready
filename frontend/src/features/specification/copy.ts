import { useState } from 'react';
import type { QuestionEntry, Recommendation, Requirement, Review, Specification } from '../../api/specification';

export type Copy = (text: string, label: string) => Promise<boolean>;

export function useCopy() {
  const [message, setMessage] = useState('');
  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setMessage(`${label} copied.`);
      return true;
    } catch {
      setMessage(`Could not copy ${label.toLowerCase()}. Check your browser clipboard permissions.`);
      return false;
    }
  }
  return { copy, message };
}

export function formatQuestion({ question, answer, current }: QuestionEntry) {
  return [question.priority, question.question, question.reason,
    !current ? 'Archived question' : answer ? 'Answer saved' : 'Awaiting answer'].join(' | ');
}

export function formatRequirement(item: Requirement) {
  return [
    item.title, `${item.status} · ${item.criticality} criticality`, item.description,
    `Source wording: “${item.evidence.quote}”`,
    ...item.sub_features.map((feature) => `- ${feature.title}: “${feature.evidence.quote}”`),
  ].join('\n');
}

export function formatRecommendation(item: Recommendation, review?: Review) {
  return [
    item.title, item.explanation,
    `Why: ${item.reason}`, `Benefit: ${item.benefit}`, `Trade-offs: ${item.trade_offs}`,
    `Review: ${review?.state ?? 'proposed'}`, review?.modification ?? '',
  ].filter(Boolean).join('\n');
}

export function checklistFeatures(spec: Specification) {
  const features = spec.analysis.requirements
    .filter((item) => item.status === 'confirmed' && (item.kind === 'functional' || item.kind === 'page'))
    .flatMap((item) => {
      const explicit = item.sub_features.map((feature) => feature.title);
      const description = item.description.trim().replace(/^[^:]+:\s*/, '').replace(/\.$/, '');
      const list = description.split(/,\s*(?:and\s+)?/);
      const isList = list.length >= 3 && !/[.!?;:]/.test(description)
        && list.every((part) => part && part.split(/\s+/).length <= 6);
      const names = explicit.length ? explicit : isList ? list : [item.title];
      return names.filter((name) => !/\(optional\)/i.test(name)).map((name, index) => ({
        ...item, id: `${item.id}-feature-${index}`, title: name.charAt(0).toUpperCase() + name.slice(1),
      }));
    });
  return [...new Map(features.map((feature) => [feature.title.toLowerCase(), feature])).values()];
}

export function checklistGroups(features: Requirement[]) {
  return [
    { label: '1. Pages', items: features.filter(item => item.kind === 'page') },
    { label: '2. Features', items: features.filter(item => item.kind === 'functional') },
  ].filter(group => group.items.length);
}

export function formatChecklist(features: Requirement[]) {
  return checklistGroups(features).map(({ label, items }) =>
    [label, ...items.map(item => `- ${item.title}`)].join('\n'),
  ).join('\n\n');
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
    'Deliverables checklist', formatChecklist(checklistFeatures(spec)),
    'Requirement issues', ...spec.analysis.issues.map((issue) => `${issue.requirement_id} · ${issue.issue_type} · ${issue.explanation}`),
    'Recommendations', ...spec.analysis.recommendations.map((item) => formatRecommendation(item, spec.reviews[item.id])),
  ].join('\n\n');
}
