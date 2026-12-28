import { ArrowDown, Check, Circle, ClipboardList, FileText, ListChecks, MessagesSquare, ScanSearch } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { AnalysisResult, AnalysisRun, Stage } from '../../api/analysis';
import './analysis-handoffs.css';

const agents: { stage: Stage; name: string; active: string; handoff?: string; Icon: typeof FileText }[] = [
  { stage: 'extractor', name: 'Extractor', active: 'Reading the request and client input', Icon: FileText },
  { stage: 'skeptic', name: 'Skeptic', active: 'Checking evidence and contradictions', handoff: 'Extracted requirements', Icon: ScanSearch },
  { stage: 'gap_finder', name: 'Gap Finder', active: 'Checking which decisions are still open', handoff: 'Reviewed requirements', Icon: ListChecks },
  { stage: 'recommendation', name: 'Recommendation', active: 'Preparing suggestions for open decisions', handoff: 'Open decisions', Icon: ClipboardList },
];

const confirmed = (result?: AnalysisResult | null) =>
  (result?.requirements ?? []).filter(({ status }) => status === 'confirmed');

export function AnalysisHandoffs({ run, previous, answers }: {
  run: AnalysisRun;
  previous?: AnalysisResult | null;
  answers?: readonly string[];
}) {
  const titleId = useId();
  const activeIndex = agents.findIndex(({ stage }) => stage === run.stage);
  const [visualStage, setVisualStage] = useState(0);
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches || activeIndex < 0 || visualStage >= activeIndex) return;
    const timer = window.setTimeout(() => setVisualStage((index) => index + 1), 230);
    return () => window.clearTimeout(timer);
  }, [activeIndex, visualStage]);
  const highlightedStage = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? activeIndex : Math.min(visualStage, activeIndex);
  const status = agents[activeIndex]?.active ?? 'Waiting for analysis to begin';
  const answerCount = answers?.length ?? run.clarification_count;
  const isReanalysis = Boolean(run.parent_run_id);
  return <section className="analysis-handoffs" aria-labelledby={titleId}>
    <header className="analysis-handoffs-heading">
      <div>
        <h2 id={titleId}>{isReanalysis ? 'Re-analysing the request' : 'Analysing the request'}</h2>
        <p role="status">{status}</p>
      </div>
    </header>
    <div className="analysis-handoffs-grid">
      <div className="analysis-handoffs-inputs">
        <section className="surface analysis-handoffs-panel">
          <h3><FileText size={17} aria-hidden="true" /> {isReanalysis ? 'Previous specification' : 'Original request'}</h3>
          {previous ? <p>{confirmed(previous).length} confirmed · {previous.gaps?.length ?? 0} open decisions</p>
            : <p>{isReanalysis ? 'Previous results are unavailable.' : 'The original request and supporting documents.'}</p>}
        </section>
        <section className="surface analysis-handoffs-panel">
          <h3><MessagesSquare size={17} aria-hidden="true" /> Client answers</h3>
          {answerCount > 0
            ? <p>{answerCount} {answerCount === 1 ? 'answer' : 'answers'} included</p>
            : <p>{isReanalysis ? 'Answer details unavailable for this run.' : 'No client answers on the first run.'}</p>}
          {answers && answers.length > 0 && <ul className="analysis-handoffs-changes">
            {answers.slice(0, 2).map((answer, index) => <li key={index}>{answer}</li>)}
          </ul>}
        </section>
      </div>
      <section className="surface analysis-handoffs-panel" aria-labelledby={`${titleId}-agents`}>
        <h3 id={`${titleId}-agents`}>Agent handoffs</h3>
        <ol className="analysis-handoffs-agents">
          {agents.map(({ stage, name, active, handoff, Icon }, index) => {
            const done = index < activeIndex;
            const state = done ? 'done' : index === activeIndex ? 'active' : 'waiting';
            return <li key={stage} data-state={state} data-highlighted={index === highlightedStage}>
              {handoff && <span key={`${stage}-${state}`} className="analysis-handoff-label">
                <ArrowDown size={13} aria-hidden="true" /> {handoff}
              </span>}
              <div className="analysis-handoff-agent" aria-current={state === 'active' ? 'step' : undefined}>
                <Icon size={16} aria-hidden="true" />
                <div><strong>{name}</strong><p>{state === 'active' ? active : state === 'done' ? 'Complete'
                  : 'Waiting'}</p></div>
                {done ? <Check size={16} aria-hidden="true" /> : <Circle size={12} aria-hidden="true" />}
              </div>
            </li>;
          })}
        </ol>
      </section>
    </div>
  </section>;
}
