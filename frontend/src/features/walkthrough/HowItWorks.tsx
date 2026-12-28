import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CircleHelp, X } from 'lucide-react';
import { Button } from '../../components/Button';
import { showRound3Features } from '../../app/roundFeatures';
import './how-it-works.css';

const slides = [
  {
    image: 'new-project', wideImage: true, title: 'Start a project', alt: 'BriefReady sidebar and New Project form with the request field, document upload and Review request button',
    steps: ['Paste the client’s request as they gave it to you. Add any supporting notes or files that give the request more context.',
      'Choose Review request, name and save the project, then select Start analysis.'],
  },
  {
    image: 'reanalysis', title: 'Re-analyse after feedback', alt: 'Re-analysis view showing the previous specification, client answers and four agent handoffs',
    steps: ['Watch the agents hand off work during the first analysis. When your client sends answers through the private link, BriefReady runs the analysis again.',
      'If you entered answers yourself, select Re-analyse responses in Client responses.',
      'Follow the agent handoffs, then review the updated specification to see which decisions still need input.'],
  },
  {
    image: 'specification', wideImage: true, title: 'Review the specification', alt: 'BriefReady sidebar and Specification with Confirmed, Unclear and Missing groups and a deliverables checklist',
    steps: ['Expand a requirement to see what BriefReady found and the evidence behind it. Use the status filters to focus on unclear or missing decisions.',
      'Accept or adapt a suggestion when it fits, or record the client’s own answer. Confirmed functional features appear in the deliverables checklist.'],
  },
  {
    image: 'client-questions', title: 'Review open client questions', alt: 'Client Questions list with unanswered questions, their priorities and Record response links',
    steps: ['Open Client questions from the sidebar to see which decisions still need a client answer. Each card explains why the question matters.',
      'If you already have the answer, select Record response on that question. To collect answers from the client, create a private link.'],
  },
  {
    image: 'private-link', title: 'Create and share a private link', alt: 'Client Questions page showing the end date, generated private link and copy icon',
    steps: ['Open Client questions and choose an end date. Select Done to confirm the date, then Create link to generate the client form.',
      'Copy the link using the icon beside it and send it to your client. They can answer until the end of the selected day.'],
  },
  {
    image: 'client-form', title: 'Answer through the private link', alt: 'Private client form with question navigation, an answer field and the suggestion panel',
    steps: ['The client can jump between questions, type their own answer, or use a suggestion as a starting point.',
      'When they select Send answers, BriefReady saves their responses to the project and shows a receipt where they can review what they sent.'],
  },
  {
    image: 'brief', title: 'Review and approve the brief', alt: 'Draft Project Brief with its deliverables checklist and Approve project brief button',
    steps: ['Open Project Brief and generate it from the latest analysis. Check the scope and deliverables checklist, then edit any wording that needs to be clearer.',
      'Select Approve project brief once it reflects the agreed scope. The approved version becomes the working baseline.'],
  },
  {
    image: 'versions', title: 'Browse brief versions', alt: 'Previous versions dialog with a saved version selected and compare and restore controls',
    steps: ['Select Previous versions in the Project Brief and choose a saved version. Use Compare with current to see how it differs from the active brief.',
      'If you want to use the earlier wording again, restore it as a new version so the intervening history is still available.'],
  },
  {
    image: 'srs', title: 'Generate the SRS', alt: 'Software Requirements Specification with a contents panel and detailed requirements',
    steps: ['After approving the brief, select Generate SRS to open the Software Requirements Specification and generate it from the approved baseline.',
      'Use the contents panel to jump between sections and review the detailed requirements before sharing or printing the document.'],
  },
  {
    image: 'dependency-graph', title: 'Explore the dependency graph', alt: 'Interactive Dependency Graph with connected feature nodes and graph controls',
    steps: ['Open Dependency Graph from the SRS or the sidebar and generate the graph from the approved brief.',
      'Select a node to inspect its details and follow the connections to see which features need to be in place first.'],
  },
];

const availableSlides = showRound3Features ? slides : slides.slice(0, -3);

export function HowItWorks() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const slide = availableSlides[index];
  const last = index === availableSlides.length - 1;

  return <>
    <button type="button" className="nav-item sidebar-walkthrough" aria-haspopup="dialog" onClick={() => {
      setIndex(0);
      dialog.current?.showModal();
    }}>
      <CircleHelp aria-hidden="true" />How it works
    </button>
    <dialog ref={dialog} className="walkthrough" data-wide-image={slide.wideImage} aria-labelledby="walkthrough-title"
      onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="walkthrough-inner">
        <header className="walkthrough-header">
          <h2 id="walkthrough-title">How it works</h2>
          <Button variant="quiet" aria-label="Close walkthrough" onClick={() => dialog.current?.close()}>
            <X size={20} aria-hidden="true" />
          </Button>
        </header>
        <section key={slide.image} className="walkthrough-slide" aria-labelledby="walkthrough-slide-title">
          <figure className="walkthrough-figure">
            <img src={`${import.meta.env.BASE_URL}walkthrough/${slide.image}.webp`} alt={slide.alt} />
          </figure>
          <div className="walkthrough-copy">
            <h3 id="walkthrough-slide-title" aria-live="polite">{slide.title}</h3>
            {slide.steps.map((step) => <p key={step}>{step}</p>)}
          </div>
        </section>
        <footer className="walkthrough-footer">
          <label className="walkthrough-picker">
            <span className="sr-only">Jump to a step</span>
            <select value={index} onChange={(event) => setIndex(Number(event.target.value))}>
              {availableSlides.map(({ title }, position) =>
                <option key={title} value={position}>{position + 1}. {title}</option>)}
            </select>
          </label>
          <span className="walkthrough-count" aria-live="polite">{index + 1} of {availableSlides.length}</span>
          <div className="walkthrough-actions">
            <Button variant="secondary" disabled={index === 0} onClick={() => setIndex(index - 1)}>
              <ArrowLeft size={16} aria-hidden="true" />Back
            </Button>
            <Button variant="primary" onClick={() => last ? dialog.current?.close() : setIndex(index + 1)}>
              {last ? 'Done' : 'Next'}{!last && <ArrowRight size={16} aria-hidden="true" />}
            </Button>
          </div>
        </footer>
      </div>
    </dialog>
  </>;
}
