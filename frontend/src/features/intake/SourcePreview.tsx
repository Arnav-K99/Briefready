import { FileText } from 'lucide-react';
import type { SourceDocument } from './draft';

export function SourcePreview({
  request,
  documents,
}: {
  request: string;
  documents: Pick<SourceDocument, 'name' | 'text'>[];
}) {
  return (
    <div className="intake-grid">
      <section className="surface intake-panel">
        <h2>Client’s project request</h2>
        <p className="source-text">{request}</p>
      </section>
      {documents.length > 0 && (
        <section className="surface intake-panel">
          <h2>Supporting documents</h2>
          <div className="mt-3 grid gap-2">
            {documents.map((document, index) => (
              <details className="source-document" key={index}>
                <summary><FileText size={16} aria-hidden="true" />{document.name}</summary>
                <p className="source-text">{document.text}</p>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
