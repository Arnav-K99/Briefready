import { FileText } from 'lucide-react';
import './workspace-loading.css';

export function WorkspaceLoading({ label }: { label: string }) {
  return <section className="surface workspace-loading">
    <div className="workspace-loading-heading" role="status">
      <span className="workspace-loading-icon"><FileText size={18} aria-hidden="true" /></span>
      <span>{label}</span>
    </div>
    <div className="workspace-loading-track" aria-hidden="true"><span /></div>
    <div className="workspace-loading-rows" aria-hidden="true">
      <div className="workspace-loading-row"><span /><span /></div>
      <div className="workspace-loading-row"><span /><span /></div>
      <div className="workspace-loading-row"><span /><span /></div>
    </div>
  </section>;
}
