import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Save } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { projectApi, publicProjects } from '../../api/projects';
import { Button } from '../../components/Button';
import { useAuth } from '../auth/AuthProvider';
import { isCurrentWorkspace } from '../auth/firebase';
import { useDraft } from './draft';
import { SourcePreview } from './SourcePreview';

export function RequestReview() {
  const { request, documents, sample, clear, useSampleAsDraft } = useDraft();
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const lastSave = useRef<{ title: string; key: string } | null>(null);
  const save = useMutation({
    mutationFn: ({ title, key }: { title: string; key: string }) => projectApi.create(user!, {
      title,
      request,
      documents: documents.map(({ name, size, text }) => ({ name, size, text })),
    }, key),
  });

  const [slowSave, setSlowSave] = useState(false);
  useEffect(() => {
    if (!save.isPending) return;
    const timer = window.setTimeout(() => setSlowSave(true), 3_000);
    return () => window.clearTimeout(timer);
  }, [save.isPending]);

  function saveProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || sample || !request.trim() || save.isPending) return;
    const title = String(new FormData(event.currentTarget).get('title')).trim();
    if (!title) {
      const input = event.currentTarget.querySelector('input');
      input?.setCustomValidity('Enter a name for this project.');
      input?.reportValidity();
      return;
    }
    if (lastSave.current?.title !== title) {
      lastSave.current = { title, key: crypto.randomUUID().replaceAll('-', '') };
    }
    setSlowSave(false);
    save.mutate(lastSave.current, {
      onSuccess: (project) => {
        if (!isCurrentWorkspace(user.uid)) return;
        queryClient.setQueryData(['projects', user.uid, project.id], project);
        void queryClient.invalidateQueries({ queryKey: ['projects', user.uid, 'list'] });
        clear();
        navigate(`/projects/${project.id}`);
      },
    });
  }

  return (
    <>
      <section className="page-intro">
        <h1>Review your request</h1>
        <p>{request.trim() ? 'Check the client’s wording and supporting documents.' : 'Add the client’s request to open a source preview.'}</p>
      </section>
      {request.trim() && <SourcePreview request={request} documents={documents} />}
      <div className="review-footer">
        <Link to="/" className="button button--secondary"><ArrowLeft size={17} aria-hidden="true" />{request.trim() ? 'Edit request' : 'Open project intake'}</Link>
        {request.trim() && sample && <>
          <Button variant="secondary" onClick={useSampleAsDraft}>Use as my request</Button>
          <p>Demo Data stays in this tab.</p>
        </>}
        {request.trim() && !sample && !ready && <p role="status">Opening your workspace…</p>}
        {request.trim() && !sample && ready && !user && <p role="alert">Could not open your workspace. Your draft is still in this tab.</p>}
      </div>
      {request.trim() && !sample && user && (
        <form className="surface save-project" onSubmit={saveProject}>
          <p>Save your project to unlock analysis and the rest of the workflow.</p>
          <div className="form-field">
            <label htmlFor="project-title">Project name</label>
            <input id="project-title" name="title" autoComplete="off" maxLength={120} required placeholder="Example: Vendor directory" onChange={(event) => event.currentTarget.setCustomValidity('')} />
          </div>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            <Save size={16} aria-hidden="true" />{save.isPending ? 'Saving project…' : 'Save project'}
          </Button>
          {save.isPending && slowSave && <p role="status">Still connecting to the project service. Keep this tab open while your project saves.</p>}
          {publicProjects && <p className="text-muted">Saving shares this request and its supporting documents in the public workspace.</p>}
          {save.isError && <p className="field-error" role="alert">{save.error.message}</p>}
        </form>
      )}
    </>
  );
}
