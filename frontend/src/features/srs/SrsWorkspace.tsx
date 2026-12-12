import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { User } from 'firebase/auth';
import { Copy, Printer } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Brief } from '../../api/briefs';
import type { Project } from '../../api/projects';
import { srsApi } from '../../api/srs';
import type { SrsDocument } from '../../api/srs';
import { Button } from '../../components/Button';
import { firebaseAuth } from '../auth/firebase';
import { useCopy } from '../specification/copy';

function sourceLabel(id: string, project: Project) {
  if (id === 'request') return 'Original client request';
  if (id.startsWith('document-')) return project.documents[Number(id.slice(9)) - 1]?.name ?? 'Supporting document';
  if (id.startsWith('update-')) return 'Client update';
  if (id.startsWith('clarification-')) return 'Client clarification';
  return 'Client response';
}

function emptySection(id: string) {
  return id === 'unresolved' ? 'No open decisions in this analysis.' : 'No confirmed information.';
}

function plainText(document: SrsDocument, project: Project) {
  return [
    'Software Requirements Specification',
    `${document.title} · Approved Project Brief version ${document.brief_version}`,
    ...document.sections.flatMap((section, index) => [
      `${index + 1}. ${section.title}`,
      ...(section.entries.length ? section.entries.map((entry) => [
        `${entry.id} · ${entry.title}`, entry.text,
        entry.reference_ids.length ? `References: ${entry.reference_ids.join(', ')}` : '',
        entry.evidence ? `“${entry.evidence.quote}” · ${sourceLabel(entry.evidence.source_id, project)}` : '',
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
      if (firebaseAuth?.currentUser?.uid !== user.uid) return;
      if (matching(saved)) cache.setQueryData(key, saved);
      else refresh();
    },
  });

  if (document.isPending) return <p role="status">Loading SRS…</p>;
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
        <Button variant="primary" disabled={generate.isPending} onClick={() => generate.mutate()}>
          {generate.isPending ? 'Generating…' : 'Generate SRS'}
        </Button>
        <Link className="button button--quiet" to="?view=brief">View approved brief</Link>
      </div>
    </section>;
  }
  return <SrsViewer current={document.data} project={project} />;
}

export function SrsViewer({ current, project }: { current: SrsDocument; project: Project }) {
  const { copy, message } = useCopy();
  return <section className="brief-layout srs-layout">
    <article className="surface brief-document srs-document" aria-labelledby="srs-title">
      <header className="brief-doc-header">
        <span className="brief-brand" translate="no">briefready.</span>
        <div role="group" aria-label="SRS document actions" className="spec-actions brief-screen-only">
          <Button onClick={() => copy(plainText(current, project), 'SRS')}><Copy size={16} aria-hidden="true" />Copy SRS</Button>
          <Button onClick={() => window.print()}><Printer size={16} aria-hidden="true" />Print / Save as PDF</Button>
        </div>
      </header>
      <div className="brief-document-heading">
        <h2 id="srs-title">Software Requirements Specification</h2>
        <p>{current.title} · Approved Project Brief version {current.brief_version}</p>
        <p className="spec-copy-feedback brief-screen-only" role="status">{message}</p>
      </div>
      <div className="brief-content">
        {current.sections.map((section, index) => <section className="srs-section" key={section.id} aria-labelledby={`srs-${section.id}`}>
          <h3 id={`srs-${section.id}`}>{index + 1}. {section.title}</h3>
          {section.entries.length ? section.entries.map((entry) => <div className="srs-entry" key={entry.id}>
            <h4>{entry.title}</h4>
            {entry.text && <p>{entry.text}</p>}
            <p className="srs-reference"><code translate="no">{entry.id}</code>
              {entry.reference_ids.filter((id) => id !== entry.id).map((id) => <code key={id} translate="no">{id}</code>)}
            </p>
            {entry.evidence && <figure className="requirement-quote">
              <blockquote>{entry.evidence.quote}</blockquote>
              <figcaption>{sourceLabel(entry.evidence.source_id, project)}</figcaption>
            </figure>}
          </div>) : <p>{emptySection(section.id)}</p>}
        </section>)}
      </div>
    </article>
    <nav className="surface spec-panel srs-contents brief-screen-only" aria-label="SRS contents">
      <h3>Contents</h3>
      <ol>{current.sections.map((section) => <li key={section.id}><a href={`#srs-${section.id}`}>{section.title}</a></li>)}</ol>
    </nav>
  </section>;
}
