import { Background, Controls, Handle, ReactFlow, useNodesState } from '@xyflow/react';
import type { NodeProps, OnSelectionChangeParams } from '@xyflow/react';
import { useCallback, useMemo, useState } from 'react';
import '@xyflow/react/dist/style.css';
import type { DependencyGraph, GraphEvidence, GraphNode } from '../../api/dependencies';
import type { Project } from '../../api/projects';
import { graphLayout } from './layout';
import type { FlowNode } from './layout';

function FeatureNode({ data, sourcePosition, targetPosition }: NodeProps<FlowNode>) {
  const { entry } = data;
  return (
    <>
      <Handle position={targetPosition!} type="target" isConnectable={false} />
      <span>{entry.kind === 'requirement' ? 'Requirement' : 'Sub-feature'}</span>
      <strong title={entry.title}>{entry.title}</strong>
      <code>{entry.requirement_id}</code>
      <Handle position={sourcePosition!} type="source" isConnectable={false} />
    </>
  );
}

const nodeTypes = { feature: FeatureNode };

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
      <p className="graph-id">{item.kind === 'requirement' ? 'Requirement' : 'Parent requirement'} <code>{item.requirement_id}</code></p>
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
            <Evidence evidence={edge.evidence} project={project} />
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
        <strong>{item.title}</strong> · {item.kind === 'requirement' ? 'Requirement' : 'Sub-feature of'} {item.requirement_id}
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
  const [selection, setSelection] = useState<GraphNode | null>(null);
  const handleSelection = useCallback(({ nodes: selected }: OnSelectionChangeParams) => {
    setSelection((selected[0] as FlowNode | undefined)?.data.entry ?? null);
  }, []);
  return (
    <>
      {nodes.length > 0 ? <div className="dependency-grid">
        <div className="surface graph-canvas" aria-label="Interactive dependency graph" role="region">
          <ReactFlow
            nodes={nodes}
            edges={initial.edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onSelectionChange={handleSelection}
            nodesDraggable={false}
            nodesConnectable={false}
            edgesFocusable={false}
            deleteKeyCode={null}
            multiSelectionKeyCode={null}
            zoomOnScroll={false}
            minZoom={0.12}
            fitView
            fitViewOptions={{ padding: '20px', maxZoom: 1 }}
          >
            <Background gap={24} color="var(--divider)" />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
        <section className="surface spec-panel graph-details" aria-labelledby="graph-details-title">
          <h3 id="graph-details-title">Node details</h3>
          <div aria-live="polite"><Details item={selection} graph={graph} project={project} /></div>
        </section>
      </div> : <p className="surface spec-panel dependency-grid">No confirmed requirements in the approved brief’s source analysis.</p>}
      <PrintGraph graph={graph} project={project} />
    </>
  );
}
