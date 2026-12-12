import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, FileText, PencilLine, Upload, X } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { demoPath } from '../demo/market';
import { documentLimit, readDocuments, requestLimit, samples, useDraft } from './draft';
import type { Sample } from './draft';

const formatNumber = new Intl.NumberFormat();

export function Intake() {
  const draft = useDraft();
  const navigate = useNavigate();
  const requestRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const activeImport = useRef<AbortController | null>(null);
  const [requestError, setRequestError] = useState('');
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState('');
  const hasDraft = Boolean(draft.request || draft.documents.length);

  useEffect(() => () => activeImport.current?.abort(), []);

  async function importFiles(files: File[]) {
    if (!files.length || activeImport.current) return;
    const controller = new AbortController();
    activeImport.current = controller;
    setImporting(true);
    setFileErrors([]);
    setMessage('');
    const result = await readDocuments(files, draft.documents);
    if (controller.signal.aborted) return;
    draft.addDocuments(result.documents);
    setFileErrors(result.errors);
    if (result.documents.length) {
      const count = result.documents.length;
      setMessage(`${count} ${count === 1 ? 'document' : 'documents'} added.`);
    }
    activeImport.current = null;
    setImporting(false);
  }

  function loadSample(sample: Sample) {
    if (hasDraft && !window.confirm('Replace your current request and documents with this sample?')) return;
    draft.loadSample(sample);
    setRequestError('');
    setFileErrors([]);
    setMessage(`Loaded ${sample.name} as Demo Data.`);
    requestRef.current?.focus();
  }

  function clearDraft() {
    if (!window.confirm('Clear your request and supporting documents?')) return;
    draft.clear();
    setRequestError('');
    setFileErrors([]);
    setMessage('Draft cleared.');
    requestRef.current?.focus();
  }

  function reviewRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (activeImport.current) return;
    if (!draft.request.trim()) {
      setRequestError('Enter the client’s request before reviewing it.');
      requestRef.current?.focus();
      return;
    }
    navigate('/review');
  }

  return (
    <>
      <section className="page-intro" aria-labelledby="intake-title">
        <h1 id="intake-title">Understand the request<br className="desktop-break" /> before work begins.</h1>
        <p>Bring the client’s original request and any supporting notes into one workspace.</p>
      </section>

      <form noValidate onSubmit={reviewRequest}>
        <div className="intake-grid">
          <section className="surface intake-panel" aria-labelledby="request-label">
            <div className="panel-heading">
              <span className="panel-icon"><PencilLine size={19} aria-hidden="true" /></span>
              <div>
                <h2><label id="request-label" htmlFor="client-request">Client’s project request</label></h2>
                <p>Required</p>
              </div>
            </div>
            <textarea
              ref={requestRef}
              id="client-request"
              name="clientRequest"
              required
              autoComplete="off"
              maxLength={requestLimit}
              value={draft.request}
              aria-invalid={Boolean(requestError)}
              aria-describedby={requestError ? 'request-help request-error' : 'request-help'}
              placeholder="Example: I want a website for our neighbourhood market where visitors can browse vendors and get in touch…"
              onChange={(event) => {
                draft.setRequest(event.target.value);
                if (requestError && event.target.value.trim()) setRequestError('');
              }}
            />
            {requestError && <p className="field-error" id="request-error" role="alert">{requestError}</p>}
            <div className="request-meta">
              <p id="request-help">Paste the client’s wording as they sent it.</p>
              <span aria-label={`${formatNumber.format(draft.request.length)} of ${formatNumber.format(requestLimit)} characters`}>
                {formatNumber.format(draft.request.length)} / {formatNumber.format(requestLimit)}
              </span>
            </div>
          </section>

          <section className="surface intake-panel" aria-labelledby="documents-title">
            <div className="panel-heading">
              <span className="panel-icon panel-icon--accent"><FileText size={19} aria-hidden="true" /></span>
              <div><h2 id="documents-title">Supporting documents</h2><p>Optional</p></div>
            </div>
            <div
              className={`dropzone ${dragging ? 'dropzone--dragging' : ''}`}
              onDragOver={(event) => {
                event.preventDefault();
                if (!importing) setDragging(true);
              }}
              onDragLeave={(event) => {
                if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                  setDragging(false);
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                void importFiles(Array.from(event.dataTransfer.files));
              }}
            >
              <span className="upload-icon"><Upload size={20} aria-hidden="true" /></span>
              <p className="font-semibold">Drop text files here</p>
              <p className="file-limit" id="file-limit">Up to {documentLimit} .txt files, 64 KB each</p>
              <Button disabled={importing} onClick={() => fileRef.current?.click()} aria-describedby="file-limit">
                {importing ? 'Reading documents…' : 'Choose documents'}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,text/plain"
                aria-label="Choose supporting documents"
                hidden
                multiple
                onChange={(event) => {
                  void importFiles(Array.from(event.target.files ?? []));
                  event.currentTarget.value = '';
                }}
              />
            </div>
            {draft.documents.length > 0 && (
              <ul className="documents-list" aria-label="Attached documents">
                {draft.documents.map((document) => (
                  <li key={document.id}>
                    <FileText size={16} aria-hidden="true" />
                    <span>{document.name}</span>
                    <Button
                      className="remove-document"
                      variant="quiet"
                      disabled={importing}
                      aria-label={`Remove ${document.name}`}
                      onClick={() => {
                        draft.removeDocument(document.id);
                        setFileErrors([]);
                        setMessage(`Removed ${document.name}.`);
                      }}
                    ><X size={16} aria-hidden="true" /></Button>
                  </li>
                ))}
              </ul>
            )}
            {fileErrors.length > 0 && (
              <ul role="alert" className="field-error">
                {fileErrors.map((error, index) => <li key={index}>{error}</li>)}
              </ul>
            )}
          </section>
        </div>

        <div className="surface intake-actions">
          <div className="sample-actions">
            <h2>Try a sample request</h2>
            <Link to={demoPath} className="button button--secondary">Explore full demo</Link>
            <div className="flex flex-wrap gap-x-2">
              {samples.map((sample) => (
                <Button key={sample.name} variant="quiet" disabled={importing} onClick={() => loadSample(sample)}>
                  {sample.name}
                </Button>
              ))}
            </div>
          </div>
          <div className="submit-actions flex flex-wrap items-center gap-2">
            {hasDraft && <Button variant="quiet" disabled={importing} onClick={clearDraft}>Clear draft</Button>}
            <Button type="submit" variant="primary" disabled={importing}>
              Review request <ArrowRight size={17} aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div className="sr-only" role="status">{message}</div>
      </form>
    </>
  );
}
