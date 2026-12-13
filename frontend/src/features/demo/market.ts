import { showRound3Features } from '../../app/roundFeatures';
import type { DependencyGraph } from '../../api/dependencies';
import type { Project } from '../../api/projects';
import type { SrsDocument, SrsEntry } from '../../api/srs';
import { samples } from '../intake/draft';

export const demoPath = '/demo/market';
const allDemoStages = [
  { id: 'request', title: 'Original request' },
  { id: 'clarification', title: 'Clarification' },
  { id: 'specification', title: 'Specification' },
  { id: 'questions', title: 'Client questions' },
  { id: 'responses', title: 'Client responses' },
  { id: 'brief', title: 'Project brief' },
  { id: 'dependencies', title: 'Dependency Graph' },
  { id: 'srs', title: 'SRS' },
  { id: 'versions', title: 'Version history' },
] as const;

export type DemoStage = typeof allDemoStages[number]['id'];
export const demoStages = showRound3Features ? allDemoStages : allDemoStages.slice(0, 6);
export const demoLink = (stage: DemoStage) => stage === 'request' ? demoPath : `${demoPath}?view=${stage}`;

export const project: Project = {
  id: 'neighbourhood-market-demo',
  title: samples[0].name,
  request: samples[0].text,
  documents: [],
  created_at: '2026-12-01T00:00:00Z',
};

const requestQuote = (quote: string) => ({ source_id: 'request', quote });
const responseQuote = (quote: string) => ({ source_id: 'response-1', quote });
const dependency = 'Vendor profile depends on Vendor directory.';
const contactDecision = 'Publish each vendor’s approved business email address. Keep personal phone numbers private.';

export const questions = [
  { question: 'How do visitors reach a vendor’s products and contact information?',
    answer: `Each listing in Vendor directory opens a Vendor profile with product names and a contact link. ${dependency}` },
  { question: 'Which contact details may the site publish?', answer: contactDecision },
  { question: 'When does the summer campaign start, and what traffic should the site handle?',
    answer: 'The market team will confirm the campaign date and expected peak traffic before launch.' },
];

export const requirements = [
  { id: 'RQ-01', title: 'Vendor directory', priority: 'High',
    detail: 'List local vendors. Each listing opens its vendor profile.',
    evidence: requestQuote('Visitors should be able to browse local vendors, see their products and get in touch with them.') },
  { id: 'RQ-02', title: 'Vendor profile', priority: 'High',
    detail: 'Show product names and link to the vendor’s approved business email.',
    evidence: responseQuote(questions[0].answer) },
  { id: 'RQ-03', title: 'Mobile browsing', priority: 'High',
    detail: 'Let visitors browse the directory and open profiles on phones.',
    evidence: requestQuote('The site should work well on phones') },
];

const base = { project_id: project.id, title: project.title, brief_version: 2, run_id: 'demo',
  generated_at: project.created_at };

export const graph: DependencyGraph = {
  ...base,
  nodes: [
    ...requirements.map(({ id, title, evidence }) => ({ id, requirement_id: id, title, evidence, kind: 'requirement' as const })),
    { id: 'product-names', requirement_id: 'RQ-02', title: 'Product names', kind: 'sub_feature',
      evidence: responseQuote('Each listing in Vendor directory opens a Vendor profile with product names and a contact link.') },
  ],
  edges: [
    { id: 'directory-before-profile', source: 'RQ-01', target: 'RQ-02', kind: 'prerequisite', evidence: responseQuote(dependency) },
    { id: 'profile-contains-products', source: 'RQ-02', target: 'product-names', kind: 'contains',
      evidence: responseQuote('Each listing in Vendor directory opens a Vendor profile with product names and a contact link.') },
  ],
};

const entry = (id: string, title: string, text: string, reference_ids: string[] = [], evidence: SrsEntry['evidence'] = null): SrsEntry =>
  ({ id, title, text, reference_ids, evidence });

export const srs: SrsDocument = {
  ...base,
  sections: [
    { id: 'purpose', title: 'Purpose', entries: [entry('P-01', 'Market discovery', 'Help neighbours find vendors, browse their products and reach them directly.')] },
    { id: 'scope', title: 'Scope', entries: [entry('SC-01', 'Public website', 'Deliver a mobile-friendly directory and vendor profiles. Keep personal phone numbers private.')] },
    { id: 'users', title: 'Users and Roles', entries: [entry('U-01', 'Market visitors', 'Visitors browse the catalogue. The market team supplies listings and approves public contact details.')] },
    { id: 'functional', title: 'Functional Requirements', entries: requirements.slice(0, 2).map((item, index) =>
      entry(`FR-0${index + 1}`, item.title, item.detail, [item.id], item.evidence)) },
    { id: 'nonfunctional', title: 'Non-Functional Requirements', entries: [
      entry('NFR-01', requirements[2].title, requirements[2].detail, ['RQ-03'], requirements[2].evidence),
      entry('NFR-02', 'Public contact privacy', contactDecision, ['RQ-02'], responseQuote(contactDecision)),
    ] },
    { id: 'data', title: 'Data and Interfaces', entries: [entry('D-01', 'Vendor listing fields', 'Store the vendor name, product names and approved business email.')] },
    { id: 'dependencies', title: 'Dependencies', entries: [entry('DEP-01', 'Directory before profiles', dependency, ['RQ-01', 'RQ-02'], responseQuote(dependency))] },
    { id: 'acceptance', title: 'Acceptance Criteria', entries: [entry('AC-01', 'Browse a listing on mobile', 'Open the directory on a phone, select a vendor, and confirm that the profile lists products and links to its approved business email.', ['RQ-01', 'RQ-02', 'RQ-03'])] },
    { id: 'unresolved', title: 'Unresolved Decisions', entries: [entry('UD-01', 'Launch and availability', questions[2].answer)] },
  ],
};
