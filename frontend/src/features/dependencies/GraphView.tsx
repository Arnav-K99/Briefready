import { BaseEdge, Background, Controls, Handle, MiniMap, ReactFlow, useNodesState } from '@xyflow/react';
import type { EdgeProps, NodeProps, OnSelectionChangeParams, ReactFlowInstance } from '@xyflow/react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Maximize, Minimize, LocateFixed, Search } from 'lucide-react';
import '@xyflow/react/dist/style.css';
import type { DependencyGraph, GraphEvidence, GraphNode } from '../../api/dependencies';
import type { Project } from '../../api/projects';
import { Button } from '../../components/Button';
import { graphLayout } from './layout';
import type { FlowNode, ScopeEdge } from './layout';

function FeatureNode({ data, sourcePosition, targetPosition }: NodeProps<FlowNode>) {
  const { entry } = data;
  return (
    <>
      {entry && <Handle position={targetPosition!} type="target" isConnectable={false} />}
      <span>{entry ? entry.kind === 'requirement' ? 'Requirement' : 'Sub-feature' : 'Approved Project Brief'}</span>
      <strong title={entry?.title}>{entry?.title ?? 'Confirmed scope'}</strong>
      <Handle position={sourcePosition!} type="source" isConnectable={false} />
    </>
  );
}

const nodeTypes = { feature: FeatureNode };

function ScopeBranch({ id, sourceX, sourceY, targetX, targetY, data, style }: EdgeProps<ScopeEdge>) {
  if (!data) return null;
  const { lane, trunk } = data;
  return <BaseEdge id={id} path={`M ${sourceX} ${sourceY} V ${trunk} H ${lane} V ${targetY} H ${targetX}`} style={style} />;
}

const edgeTypes = { scope: ScopeBranch };

function sourceName(evidence: GraphEvidence, project: Project) {
  const id = evidence.source_id;
  if (id === 'request') return 'Original client request';
  if (id.startsWith('document-')) return project.documents[Number(id.slice(9)) - 1]?.name ?? 'Supporting document';
  if (id.startsWith('response-')) return 'Client response';
  if (id.startsWith('update-')) return 'Client update';
  return 'Client clarification';
}

function Evidence({ evidence, project }: { evidence: GraphEvidence; project: Project }) {
  return <figure className="requirement-quote"><blockquote>{evidence.quote}</blockquote><figcaption>{sourceName(evidence, project)}</figcaption></figure>;
}

function Details({ item, graph, project }: { item: GraphNode | null; graph: DependencyGraph; project: Project }) {
  if (!item) return <p className="text-muted">Select a node to inspect its source wording and relationships.</p>;
  const related = graph.edges.filter((edge) => edge.source === item.id || edge.target === item.id);
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  return (
    <>
      <h4>{item.title}</h4>
      <p className="graph-id">{item.kind === 'requirement' ? 'Requirement' : 'Sub-feature'}</p>
      <Evidence evidence={item.evidence} project={project} />
      <h4 className="mt-4">Relationships</h4>
      {related.length === 0 && <p className="text-muted">No supported relationships for this node.</p>}
      <ul className="graph-relations">
        {related.map((edge) => {
          const outgoing = edge.source === item.id;
          const label = edge.kind === 'contains' ? outgoing ? 'Contains' : 'Part of'
            : outgoing ? 'Required before' : 'Depends on';
          const other = nodes.get(outgoing ? edge.target : edge.source);
          return <li key={edge.id}>
            <p><strong>{label}</strong> {other?.title}</p>
            {(edge.evidence.source_id !== item.evidence.source_id || edge.evidence.quote !== item.evidence.quote)
              && <Evidence evidence={edge.evidence} project={project} />}
          </li>;
        })}
      </ul>
    </>
  );
}

function PrintGraph({ graph, project }: { graph: DependencyGraph; project: Project }) {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  return (
    <article className="dependency-print" aria-label="Printable Dependency Graph">
      <h1>Dependency Graph</h1>
      <p>{graph.title} · Approved brief version {graph.brief_version}</p>
      <h2>Requirements and sub-features</h2>
      {graph.nodes.length === 0 && <p>No confirmed requirements in this version.</p>}
      <ul>{graph.nodes.map((item) => <li key={item.id}>
        <strong>{item.title}</strong> · {item.kind === 'requirement' ? 'Requirement' : 'Sub-feature'}
        <Evidence evidence={item.evidence} project={project} />
      </li>)}</ul>
      <h2>Relationships</h2>
      {graph.edges.length === 0 && <p>No supported relationships in this version.</p>}
      <ul>{graph.edges.map((edge) => <li key={edge.id}>
        <strong>{nodes.get(edge.source)?.title}</strong> {edge.kind === 'contains' ? 'contains' : 'is required before'} {nodes.get(edge.target)?.title}
        <Evidence evidence={edge.evidence} project={project} />
      </li>)}</ul>
    </article>
  );
}

export function GraphView({ graph, project, narrow }: { graph: DependencyGraph; project: Project; narrow: boolean }) {
  const initial = useMemo(() => graphLayout(graph, narrow), [graph, narrow]);
  const [nodes, , onNodesChange] = useNodesState(initial.nodes);
  const prerequisites = graph.edges.filter((edge) => edge.kind === 'prerequisite');
  const flow = useRef<ReactFlowInstance<FlowNode> | null>(null);
  const map = useRef<HTMLDivElement>(null);
  const fullMap = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(false);
  const firstConnection = prerequisites[0] ?? graph.edges[0];
  const initialFocus = graph.nodes.length > 18 && firstConnection
    ? [{ id: firstConnection.source }, { id: firstConnection.target }]
    : undefined;
  const [selection, setSelection] = useState<GraphNode | null>(null);
  const [panel, setPanel] = useState<'features' | 'details'>('features');
  const [search, setSearch] = useState('');
  const visibleFeatures = graph.nodes.filter((item) => item.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const relatedIDs = new Set(selection ? [selection.id] : []);
  const relatedEdges = new Set<string>();
  if (selection) {
    for (const edge of initial.edges) {
      if (edge.source === selection.id || edge.target === selection.id) {
        relatedIDs.add(edge.source);
        relatedIDs.add(edge.target);
        relatedEdges.add(edge.id);
      }
    }
  }
  const canvasNodes: FlowNode[] = nodes.map((node) => ({
    ...node,
    className: [node.className, selection?.id === node.id ? 'dependency-node--focused' : '',
      selection && !relatedIDs.has(node.id) ? 'dependency-node--context' : ''].filter(Boolean).join(' '),
  }));
  const canvasEdges = selection ? initial.edges.map((edge) => ({
    ...edge, className: [edge.className, !relatedEdges.has(edge.id) ? 'dependency-edge--context' : ''].filter(Boolean).join(' '),
  })) : initial.edges;

  const handleSelection = useCallback(({ nodes: selected }: OnSelectionChangeParams) => {
    const item = (selected[0] as FlowNode | undefined)?.data.entry;
    if (item) {
      setSelection(item);
      setPanel('details');
    }
  }, []);
  function focus(item: GraphNode) {
    setSelection(item);
    const adjacent = graph.edges
      .filter((edge) => edge.source === item.id || edge.target === item.id)
      .map((edge) => edge.source === item.id ? edge.target : edge.source);
    if (flow.current) {
      const bounds = flow.current.getNodesBounds([item.id, ...adjacent]);
      void flow.current.fitBounds(bounds, { padding: '36px' });
    }
    if (narrow) map.current?.scrollIntoView({ block: 'start' });
  }

  function openFullMap() {
    fullMap.current?.showModal();
    setExpanded(true);
  }

  function renderCanvas(full: boolean) {
    return (
      <div className="graph-canvas" aria-label={full ? "Full dependency graph" : "Interactive dependency graph"} role="region">
        <ReactFlow
          id={full ? "dependencies-full" : "dependencies-inline"}
          nodes={full ? initial.nodes : canvasNodes}
          edges={full ? initial.edges : canvasEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onInit={full ? undefined : (instance) => { flow.current = instance; }}
          onNodesChange={full ? undefined : onNodesChange}
          onSelectionChange={full ? undefined : handleSelection}
          elementsSelectable={!full}
          nodesDraggable={false}
          nodesConnectable={false}
          edgesFocusable={false}
          deleteKeyCode={null}
          multiSelectionKeyCode={null}
          zoomOnScroll={false}
          minZoom={0.04}
          fitView
          fitViewOptions={{ nodes: full ? undefined : initialFocus, padding: full ? '24px' : '65px', maxZoom: 1 }}
        >
          <Background gap={24} color="var(--divider)" />
          <Controls showInteractive={false} showFitView={full} />
          {!narrow && graph.nodes.length > 10 && <MiniMap
            ariaLabel="Graph minimap" pannable zoomable
            nodeColor={(node) => !full && node.id === selection?.id ? 'var(--accent)' : 'var(--moss)'}
            nodeBorderRadius={6} maskColor="color-mix(in srgb, var(--surface) 72%, transparent)"
          />}
        </ReactFlow>
      </div>
    );
  }

  return (
    <>
      {nodes.length > 0 ? <div className="dependency-grid" data-project-reveal>
        <div className="surface graph-map" ref={map}>
          <div className="graph-toolbar">
            <div className="graph-view-status">
              <strong>{selection?.title ?? 'Project map'}</strong>
              <span>{selection ? `${relatedEdges.size} connections highlighted` : `${graph.nodes.length} requirements and features`}</span>
            </div>
            <div className="graph-view-actions">
              {selection && <Button onClick={() => focus(selection)} title="Fit selected feature and its connections"><LocateFixed size={16} aria-hidden="true" />Focus</Button>}
              <Button onClick={openFullMap} aria-haspopup="dialog" title="Open full-page map"><Maximize size={16} aria-hidden="true" />Full map</Button>
            </div>
          </div>
          {renderCanvas(false)}
          <ul className="graph-legend" aria-label="Connection legend">
            <li><span className="graph-legend-line graph-legend-line--scope" />Confirmed scope</li>
            <li><span className="graph-legend-line graph-legend-line--contains" />Feature group</li>
            <li><span className="graph-legend-line graph-legend-line--prerequisite" />Prerequisite · {prerequisites.length}</li>
          </ul>
        </div>
        <aside className="surface graph-sidebar" aria-label="Graph navigator">
          <div className="graph-panel-controls" role="group" aria-label="Graph sidebar view">
            <button type="button" aria-pressed={panel === 'features'} onClick={() => setPanel('features')}>Features</button>
            <button type="button" aria-pressed={panel === 'details'} onClick={() => setPanel('details')}>Details</button>
          </div>
          {panel === 'features' ? <>
            <label className="graph-search">
              <Search size={16} aria-hidden="true" />
              <input type="search" aria-label="Find a feature" placeholder="Find a feature…" value={search}
                onChange={(event) => setSearch(event.target.value)} />
            </label>
            <div className="graph-panel-content">
              {visibleFeatures.length ? <ul className="graph-feature-list">
                {visibleFeatures.map((item) => <li key={item.id}>
                  <button type="button" aria-pressed={selection?.id === item.id} onClick={() => focus(item)}>{item.title}</button>
                </li>)}
              </ul> : <p className="text-muted">No features match your search.</p>}
            </div>
          </> : <section className="graph-details graph-panel-content" aria-labelledby="graph-details-title">
            <h3 id="graph-details-title">Node details</h3>
            <div aria-live="polite"><Details item={selection} graph={graph} project={project} /></div>
          </section>}
        </aside>
      </div> : <p className="surface spec-panel dependency-grid">No confirmed requirements in the approved brief’s source analysis.</p>}
      <dialog className="graph-fullscreen" ref={fullMap} aria-labelledby="full-graph-title"
        onClose={() => { if (!fullMap.current?.open) setExpanded(false); }}>
        <div className="graph-fullscreen-content">
          <header className="graph-toolbar">
            <div className="graph-view-status">
              <h2 id="full-graph-title">Dependency Graph</h2>
              <span>{graph.title} · {graph.nodes.length} requirements and features</span>
            </div>
            <Button autoFocus onClick={() => fullMap.current?.close()}>
              <Minimize size={16} aria-hidden="true" />Exit full map
            </Button>
          </header>
          {expanded && renderCanvas(true)}
        </div>
      </dialog>
      <PrintGraph graph={graph} project={project} />
    </>
  );
}
