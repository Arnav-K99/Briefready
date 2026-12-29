import { Link, useSearchParams } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import { ArrowLeft, ArrowRight, Printer } from 'lucide-react';
import { Button } from '../../components/Button';
import { SourcePreview } from '../intake/SourcePreview';
import { SrsViewer } from '../srs/SrsWorkspace';
import { showRound3Features } from '../../app/roundFeatures';
import { demoLink, demoStages, graph, project, questions, requirements, srs } from './market';
import type { DemoStage } from './market';

const Graph = lazy(() => import('../dependencies/GraphView').then(({ GraphView }) => ({ default: GraphView })));

function BriefContent({ approved }: { approved: boolean }) {
  return <div className="brief-content">
    <h3>Project Overview</h3>
    <p>Help neighbours browse the market’s vendors and reach them directly, including from a phone.</p>
    <h3>Deliverables Checklist</h3>
    <h4>1. Pages</h4>
    <ul>{requirements.slice(0, 2).map(({ id, title, detail }) => <li key={id}><strong>{title}</strong> — {detail}</li>)}</ul>
    <h4>2. Features</h4>
    <ul>{requirements.slice(2).map(({ id, title, detail }) => <li key={id}><strong>{title}</strong> — {detail}</li>)}</ul>
    <h3>Contact policy</h3>
    <p>{approved ? questions[1].answer : 'Confirm which vendor contact information may be published.'}</p>
  </div>;
}

function StageContent({ stage }: { stage: DemoStage }) {
  switch (stage) {
    case 'request':
      return <SourcePreview request={project.request} documents={[]} />;
    case 'clarification':
      return <section className="surface spec-panel">
        <h2>Clarify the contact policy</h2>
        <p>The request asks visitors to get in touch with vendors. It leaves the type of contact information open.</p>
        <figure className="requirement-quote"><blockquote>{questions[1].answer}</blockquote><figcaption>Sample client clarification</figcaption></figure>
      </section>;
    case 'specification':
      return <section className="surface spec-panel">
        <h2>Project specification</h2>
        {requirements.map(({ id, title, priority, detail, evidence }) => <details key={id} className="demo-requirement">
          <summary>{title}</summary>
          <p>{id} · Confirmed · {priority} priority</p>
          <p>{detail}</p>
          <figure className="requirement-quote"><blockquote>{evidence.quote}</blockquote>
            <figcaption>{evidence.source_id === 'request' ? 'Original client request' : 'Sample client response'}</figcaption>
          </figure>
        </details>)}
        <h3>Recommendation</h3>
        <p>Test the directory with keyboard navigation and narrow phone screens before launch.</p>
      </section>;
    case 'questions':
    case 'responses':
      return <section className="surface spec-panel">
        <h2>{stage === 'questions' ? 'Questions for the market team' : 'Recorded client responses'}</h2>
        <ol className="demo-list">{questions.map(({ question, answer }) => <li key={question}>
          <p><strong>{question}</strong></p>
          {stage === 'responses' && <p>{answer}</p>}
        </li>)}</ol>
      </section>;
    case 'brief':
      return <article className="surface brief-document" aria-label="Project Brief">
        <div className="brief-document-heading"><h2>Neighbourhood Market</h2><p>Project Brief · {showRound3Features && 'Version 2 · '}Sample approval</p></div>
        <BriefContent approved />
      </article>;
    case 'dependencies':
      return <Suspense fallback={<p role="status">Loading dependency graph…</p>}>
        <div className="spec-actions dependency-heading brief-screen-only mb-4">
          <Button onClick={() => window.print()}><Printer size={16} aria-hidden="true" />Print graph</Button>
        </div>
        <Graph graph={graph} project={project} narrow={window.matchMedia('(max-width: 720px)').matches} />
      </Suspense>;
    case 'srs':
      return <SrsViewer current={srs} />;
    case 'versions':
      return <section className="surface spec-panel">
        <h2>Project Brief versions</h2>
        <p>Version 2 records the client’s contact decision. Version 1 preserves the original draft.</p>
        <details className="demo-requirement"><summary>Version 2 · Sample approval</summary><BriefContent approved /></details>
        <details className="demo-requirement"><summary>Version 1 · Draft</summary><BriefContent approved={false} /></details>
      </section>;
  }
}

export function MarketDemo() {
  const [params] = useSearchParams();
  const active = Math.max(0, demoStages.findIndex(({ id }) => id === params.get('view')));
  const current = demoStages[active];
  const previous = demoStages[active - 1];
  const next = demoStages[active + 1];
  return <>
    <section className="page-intro">
      <h1>{current.id === 'request' ? project.title : current.title}</h1>
      <p>{current.id === 'request' ? 'Explore the full workflow with prepared sample results. No sign-in required.' : 'Neighbourhood Market demo'}</p>
    </section>
    <StageContent stage={current.id} />
    <nav aria-label="Demo walkthrough" className="review-footer brief-screen-only dependency-heading">
      {previous && <Link className="button button--secondary" to={demoLink(previous.id)}>
        <ArrowLeft size={16} aria-hidden="true" />{previous.title}
      </Link>}
      {next && <Link className="button button--primary" to={demoLink(next.id)}>
        {next.title}<ArrowRight size={16} aria-hidden="true" />
      </Link>}
    </nav>
  </>;
}
