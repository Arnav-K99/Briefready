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

function emptySection(id: string) {
  return id === 'unresolved' ? 'No open decisions in this analysis.' : 'No confirmed information.';
}

function plainText(document: SrsDocument) {
  return [
    'Software Requirements Specification',
    `${document.title} · Approved Project Brief version ${document.brief_version}`,
    ...document.sections.flatMap((section, index) => [
      `${index + 1}. ${section.title}`,
      ...(section.entries.length ? section.entries.map((entry) => [
        `${entry.id} · ${entry.title}`, entry.text,
      ].filter(Boolean).join('\n')) : [emptySection(section.id)]),
    ]),
  ].join('\n\n');
}

export default function SrsWorkspace({ project, user, brief, refresh }: {
  project: Project; user: User; brief: Brief; refresh: () => void;
}) {
  const cache = useQueryClient();
  const key = ['projects', user.uid, project.id, 'srs', brief.version, brief.run_id] as const;
  const document = useQuery({ queryKey: key, queryFn: ({ signal }) => srsApi.get(user, project.id, signal) });
  const matching = (item: SrsDocument) => item.brief_version === brief.version && item.run_id === brief.run_id;
  const generate = useMutation({
    mutationFn: () => srsApi.generate(user, project.id),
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
  return <SrsViewer current={document.data} showDependencies />;
}

export function SrsViewer({ current, showDependencies = false }: { current: SrsDocument; showDependencies?: boolean }) {
  const { copy, message } = useCopy();
  return <section className="brief-layout srs-layout">
    <article className="surface brief-document srs-document action-motion-output" aria-labelledby="srs-title">
      <header className="brief-doc-header">
        <span className="brief-brand" translate="no">briefready.</span>
        <div role="group" aria-label="SRS document actions" className="spec-actions srs-document-actions brief-screen-only">
          <CopyButton variant="secondary" iconSize={16} aria-label="Copy SRS" title="Copy SRS" onCopy={() => copy(plainText(current), 'SRS')} />
          <Button variant="secondary" aria-label="Print / Save as PDF" title="Print / Save as PDF" onClick={() => window.print()}><Printer size={16} aria-hidden="true" /></Button>
        </div>
      </header>
      <div className="brief-document-heading">
        <h2 id="srs-title">Software Requirements Specification</h2>
        <p>{current.title} · Approved Project Brief version {current.brief_version}</p>
        <p className="spec-copy-feedback brief-screen-only" role="status">{message}</p>
      </div>
      <div className="brief-content" data-project-reveal>
        {current.sections.map((section, index) => <section className="srs-section" key={section.id} aria-labelledby={`srs-${section.id}`}>
          <h3 id={`srs-${section.id}`}>{index + 1}. {section.title}</h3>
          {section.entries.length ? section.entries.map((entry) => <div className="srs-entry" key={entry.id}>
            <h4>{entry.title}</h4>
            {entry.text && <p>{entry.text}</p>}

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
