import { WorkspaceLoading } from '../../components/WorkspaceLoading';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorkspaceUser as User } from '../../api/workspace';
import { GitFork, Printer } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Brief } from '../../api/briefs';
import type { Project } from '../../api/projects';
import { srsApi } from '../../api/srs';
import type { SrsDocument } from '../../api/srs';
import { ActionButton, Button } from '../../components/Button';
import { CopyButton } from '../../components/CopyButton';
import { isCurrentWorkspace } from '../auth/firebase';
import { useGenerationIntent } from '../brief/useGenerationIntent';
import { useCopy } from '../specification/copy';
import './srs-document.css';

function emptySection(id: string) {
  return id === 'unresolved' ? 'No open decisions in this analysis.' : 'No confirmed information.';
}

const proseFormat = 5;

function paragraphs(text: string) {
  return text.split(/\n\s*\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>);
}

const sectionTitle = (title: string, index: number) => `${index + 1}. ${title}`;
const entryTitle = (title: string, sectionIndex: number, index: number) => `${sectionIndex + 1}.${index + 1} ${title}`;

// Keep stored IDs intact while using the same short references in the viewer and exports.
function readableReferences(document: SrsDocument): SrsDocument {
  const entries = document.sections.flatMap(section => section.entries);
  const index = entries.find(entry => entry.id === 'trace-index');
  const labels = new Map<string, string>();
  for (const item of index?.blocks?.flatMap(block => block.items) ?? []) {
    const id = item.split(' · ', 1)[0];
    if (id !== item && !labels.has(id)) labels.set(id, String(labels.size + 1));
  }
  for (const entry of entries) {
    for (const id of entry.reference_ids) {
      if (!labels.has(id) && /^RQ-[a-f0-9]{16}$/i.test(id)) {
        labels.set(id, String(labels.size + 1));
      }
    }
  }
  const label = (id: string) => labels.get(id) ?? id;
  return {
    ...document,
    sections: document.sections.map(section => ({
      ...section,
      entries: section.entries.map(entry => ({
        ...entry,
        reference_ids: entry.reference_ids.map(label),
        blocks: entry.blocks?.map(block => entry.id === 'trace-index' ? {
          ...block,
          label: 'Requirement and reference',
          items: block.items.map(item => item.replace(/^([^·]+) · /, (_, id) => `${label(id)}. `)),
        } : block),
      })),
    })),
  };
}

function plainText(document: SrsDocument) {
  return [
    'Software Requirements Specification',
    `${document.title} · Approved Project Brief version ${document.brief_version}`,
    'Table of Contents',
    ...document.sections.map((section, index) => sectionTitle(section.title, index)),
    'Revision History',
    `Approved Project Brief version ${document.brief_version} · ${document.generated_at.slice(0, 10)}`,
    ...document.sections.flatMap((section, sectionIndex) => [
      sectionTitle(section.title, sectionIndex),
      section.summary,
      ...(section.entries.length ? section.entries.map((entry, index) => [
        entryTitle(entry.title, sectionIndex, index),
        entry.text,
        ...((entry.blocks ?? []).flatMap((block) => [
          block.label, block.text, ...block.items.map((item, itemIndex) => `${block.ordered ? `${itemIndex + 1}.` : '–'} ${item}`),
        ])),
        entry.reference_ids.length ? `References: ${entry.reference_ids.join(', ')}` : null,
      ].filter(Boolean).join('\n\n')) : [emptySection(section.id)]),
    ]),
  ].filter(Boolean).join('\n\n');
}

export default function SrsWorkspace({ project, user, brief, refresh }: {
  project: Project; user: User; brief: Brief; refresh: () => void;
}) {
  const cache = useQueryClient();
  const key = ['projects', user.uid, project.id, 'srs', brief.version, brief.run_id] as const;
  const document = useQuery({ queryKey: key, queryFn: ({ signal }) => srsApi.get(user, project.id, signal) });
  const matching = (item: SrsDocument) => item.brief_version === brief.version && item.run_id === brief.run_id;
  const generate = useMutation({
    mutationFn: async () => {
      const saved = await srsApi.generate(user, project.id);
      if ((saved.format_version ?? 2) < proseFormat) {
        throw new Error('This server still generates the older SRS format. Use the preview connected to the updated backend.');
      }
      return saved;
    },
    onSuccess: async (saved) => {
      await cache.cancelQueries({ queryKey: key, exact: true });
      if (!isCurrentWorkspace(user.uid)) return;
      if (matching(saved)) cache.setQueryData(key, saved);
      else refresh();
    },
  });

  useGenerationIntent('srs', document.isSuccess, Boolean(document.data), generate.mutate);

  if (document.isPending) return <WorkspaceLoading label="Loading SRS…" />;
  if (document.isError || (document.data && !matching(document.data))) {
    return <section className="surface spec-panel">
      <h2>Software Requirements Specification</h2>
      <p role="alert">{document.error?.message ?? 'The approved brief has changed.'}</p>
      <Button className="mt-3" onClick={() => { refresh(); void document.refetch(); }}>Refresh approval</Button>
    </section>;
  }
  if (!document.data) {
    return <section className="surface spec-panel">
      <h2>Software Requirements Specification</h2>
      <p>Generate a document from approved Project Brief version {brief.version} and its source analysis.</p>
      {generate.isError && <p role="alert" className="field-error">{generate.error.message}</p>}
      <div className="spec-actions mt-3">
        <ActionButton pending={generate.isPending} pendingLabel="Generating…" motion="generate" variant="primary" disabled={generate.isPending} onClick={() => generate.mutate()}>
          Generate SRS
        </ActionButton>
        <Link className="button button--quiet" to="?view=brief">View approved brief</Link>
      </div>
    </section>;
  }
  return <SrsViewer current={document.data} showDependencies
    onUpgrade={() => generate.mutate()} upgrading={generate.isPending} upgradeError={generate.error?.message} />;
}

export function SrsViewer({ current: source, showDependencies = false, onUpgrade, upgrading = false, upgradeError }: {
  current: SrsDocument; showDependencies?: boolean; onUpgrade?: () => void; upgrading?: boolean; upgradeError?: string;
}) {
  const { copy, message } = useCopy();
  const current = readableReferences(source);
  const format = current.format_version ?? 2;
  const expanded = format >= 3;
  return <section className="brief-layout srs-layout">
    <article className="surface brief-document srs-document action-motion-output" aria-labelledby="srs-title" data-expanded={expanded}>
      <header className="brief-doc-header">
        <span className="brief-brand" translate="no">briefready.</span>
        <div role="group" aria-label="SRS document actions" className="spec-actions srs-document-actions brief-screen-only">
          <CopyButton variant="secondary" iconSize={16} aria-label="Copy SRS" title="Copy SRS" onCopy={() => copy(plainText(current), 'SRS')} />
          <Button variant="secondary" aria-label="Print / Save as PDF" title="Print / Save as PDF" onClick={() => window.print()}><Printer size={16} aria-hidden="true" /></Button>
        </div>
      </header>
      <div className={`brief-document-heading ${expanded ? 'srs-cover' : ''}`}>
        <h2 id="srs-title">Software Requirements Specification</h2>
        <p className="srs-project-title">{current.title}</p>
        <p>Approved Project Brief version {current.brief_version} · {current.generated_at.slice(0, 10)}</p>
        <p className="spec-copy-feedback brief-screen-only" role="status">{message}</p>
        {format < proseFormat && onUpgrade && <div className="brief-screen-only">
          <ActionButton pending={upgrading} pendingLabel="Updating…" motion="generate" variant="secondary" onClick={onUpgrade}>
            {expanded ? 'Update SRS with expanded prose' : 'Update to detailed SRS'}
          </ActionButton>
          {upgradeError && <p role="alert" className="field-error">{upgradeError}</p>}
        </div>}
      </div>
      <div className="brief-content">
        {expanded && <>
          <section className="srs-front-matter srs-sheet" id="srs-contents-main">
            <h3>Table of Contents</h3>
            <ol className="srs-toc">
              {current.sections.map((section, index) => <li key={section.id}>
                <a href={`#srs-${section.id}`}>{sectionTitle(section.title, index)}</a>
                {section.id === 'functional' && section.entries.length > 1 && <ol>
                  {section.entries.map((entry, entryIndex) => <li key={entry.id}>
                    <a href={`#srs-entry-${entry.id}`}>{entryTitle(entry.title, index, entryIndex)}</a>
                  </li>)}
                </ol>}
              </li>)}
            </ol>
          </section>
          <section className="srs-front-matter srs-sheet">
            <h3>Revision History</h3>
            <p>This edition documents the approved baseline shown below. Later scope decisions belong to a separate approved brief version.</p>
            <table className="srs-revision">
              <thead><tr><th scope="col">Baseline</th><th scope="col">Generated</th><th scope="col">Document</th></tr></thead>
              <tbody><tr><td>Project Brief version {current.brief_version}</td><td>{current.generated_at.slice(0, 10)}</td><td>Detailed SRS</td></tr></tbody>
            </table>
          </section>
        </>}
        {current.sections.map((section, sectionIndex) => <section className="srs-section srs-sheet" key={section.id} aria-labelledby={`srs-${section.id}`}>
          <h3 id={`srs-${section.id}`}>{sectionTitle(section.title, sectionIndex)}</h3>
          {section.summary && <p className="srs-section-intro">{section.summary}</p>}
          {section.entries.length ? section.entries.map((entry, index) => <div className="srs-entry" key={entry.id}>
            <h4 id={`srs-entry-${entry.id}`}>{expanded ? entryTitle(entry.title, sectionIndex, index) : entry.title}</h4>
            {entry.text && paragraphs(entry.text)}
            {entry.blocks?.map((block, blockIndex) => {
              const List = block.ordered ? 'ol' : 'ul';
              return <div className={entry.id === 'analysis-model' ? 'srs-model-block' : 'srs-entry-block'} key={block.label + blockIndex}>
                <h5>{block.label}</h5>
                {block.text && paragraphs(block.text)}
                {block.items.length > 0 && <List>{block.items.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}</List>}
              </div>;
            })}
            {expanded && entry.reference_ids.length > 0 && <p className="srs-reference">References · {entry.reference_ids.join(', ')}</p>}
          </div>) : <p>{emptySection(section.id)}</p>}
        </section>)}
      </div>
    </article>
    <aside className="brief-aside brief-screen-only">
      <nav className="surface spec-panel srs-contents" aria-label="SRS contents">
        <h3>Contents</h3>
        <ol>{current.sections.map((section) => <li key={section.id}><a href={`#srs-${section.id}`}>{section.title}</a></li>)}</ol>
      </nav>
      {showDependencies && <Link className="button button--primary srs-dependency-link" to="?view=dependencies" state={{ generate: 'dependencies' }}>
        <GitFork size={16} aria-hidden="true" />Dependency Graph
      </Link>}
    </aside>
  </section>;
}
