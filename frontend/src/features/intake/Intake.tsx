import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, ChevronRight, FileText, PencilLine, Upload, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { documentLimit, readDocuments, requestLimit, samples, useDraft } from './draft';
import type { Sample } from './draft';
import './intake.css';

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
      <header className="page-intro intake-heading">
        <div>
          <h1>New project</h1>
          <p>Paste your client’s request and add any supporting documents.</p>
        </div>
        <ol className="intake-steps" aria-label="Project setup steps">
          <li aria-current="step">Request</li>
          <li><ChevronRight size={14} aria-hidden="true" />Review &amp; save</li>
          <li><ChevronRight size={14} aria-hidden="true" />Analysis</li>
        </ol>
      </header>

      <form className="intake-form" noValidate onSubmit={reviewRequest}>
        <div className="intake-grid">
          <section className="surface intake-panel intake-request" aria-labelledby="request-label">
            <div className="panel-heading">
              <span className="panel-icon"><PencilLine size={19} aria-hidden="true" /></span>
              <div>
                <h2><label id="request-label" htmlFor="client-request">Client’s project request</label></h2>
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
              placeholder="Paste the original request here…"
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

          <div className="intake-sidebar">
            <section className="surface intake-panel intake-documents" aria-labelledby="documents-title">
              <div className="panel-heading">
                <span className="panel-icon panel-icon--accent"><FileText size={19} aria-hidden="true" /></span>
                <div><h2 id="documents-title">Supporting documents</h2><p>
                  {draft.documents.length > 0 ? `${draft.documents.length} of ${documentLimit} attached` : 'Optional'}
                </p></div>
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
                <p className="font-semibold">Drop text files here</p>
                <p className="file-limit" id="file-limit">Up to {documentLimit} .txt files, 64 KB each</p>
                <Button disabled={importing} onClick={() => fileRef.current?.click()} aria-describedby="file-limit">
                  <Upload size={16} aria-hidden="true" />{importing ? 'Reading documents…' : 'Choose documents'}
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
            <section className="surface intake-samples" aria-labelledby="intake-samples-title">
              <h2 id="intake-samples-title">Try a sample request</h2>
              {samples.map((sample) => (
                <Button key={sample.name} variant="quiet" disabled={importing} onClick={() => loadSample(sample)}>
                  {sample.buttonLabel}<ArrowRight size={15} aria-hidden="true" />
                </Button>
              ))}
            </section>
          </div>
        </div>

        <div className="intake-review-actions">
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
