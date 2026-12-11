import dagre from '@dagrejs/dagre';
import { MarkerType, Position } from '@xyflow/react';
import type { Edge, Node } from '@xyflow/react';
import type { DependencyGraph, GraphNode } from '../../api/dependencies';

const width = 224;
const height = 85;

export type FlowNode = Node<{ entry: GraphNode }, 'feature'>;

export function graphLayout(graph: DependencyGraph, narrow: boolean) {
  const direction = narrow ? 'TB' : 'LR';
  const layout = new dagre.graphlib.Graph({ multigraph: true })
    .setGraph({ rankdir: direction, ranksep: narrow ? 60 : 108, nodesep: 34, marginx: 18, marginy: 18 })
    .setDefaultEdgeLabel(() => ({}));

  for (const entry of graph.nodes) layout.setNode(entry.id, { width, height });
  for (const edge of graph.edges) layout.setEdge(edge.source, edge.target, {}, edge.id);
  dagre.layout(layout);

  const nodes: FlowNode[] = graph.nodes.map((entry) => {
    const box = layout.node(entry.id);
    return {
      id: entry.id,
      position: { x: box.x - width / 2, y: box.y - height / 2 },
      type: 'feature',
      data: { entry },
      className: `dependency-node dependency-node--${entry.kind}`,
      ariaLabel: `${entry.title}, ${entry.kind === 'requirement' ? 'requirement' : 'sub-feature'}`,
      sourcePosition: narrow ? Position.Bottom : Position.Right,
      targetPosition: narrow ? Position.Top : Position.Left,
      style: { width, height },
    };
  });
  const edges: Edge[] = graph.edges.map((edge) => {
    const prerequisite = edge.kind === 'prerequisite';
    return {
      id: edge.id, source: edge.source, target: edge.target,
      type: prerequisite ? 'smoothstep' : 'default',
      label: prerequisite ? 'Required before' : 'Contains',
      markerEnd: prerequisite ? { type: MarkerType.ArrowClosed, color: 'var(--accent)' } : undefined,
      className: `dependency-edge dependency-edge--${edge.kind}`,
      labelStyle: { fill: prerequisite ? 'var(--accent)' : 'var(--text-muted)', fontSize: 11, fontWeight: 650 },
      labelBgStyle: { fill: 'var(--surface)' },
      labelBgPadding: [4, 3],
    };
  });
  return { nodes, edges };
}
