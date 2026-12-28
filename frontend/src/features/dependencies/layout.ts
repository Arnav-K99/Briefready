import dagre from '@dagrejs/dagre';
import { MarkerType, Position } from '@xyflow/react';
import type { Edge, Node, XYPosition } from '@xyflow/react';
import type { DependencyGraph, GraphNode } from '../../api/dependencies';

const width = 224;
const height = 85;

const scopeID = 'confirmed-scope';

export type FlowNode = Node<{ entry: GraphNode | null }, 'feature'>;

export type ScopeEdge = Edge<{ lane: number; trunk: number }, 'scope'>;

type Component = {
  ids: string[];
  layout: Parameters<typeof dagre.layout>[0];
  width: number;
  height: number;
};

function packColumns(components: Component[], count: number) {
  const columns = Array.from({ length: count }, () => ({
    components: [] as Component[], width: 0, height: 0,
  }));
  for (const component of components) {
    const column = columns.reduce((shortest, candidate) => candidate.height < shortest.height ? candidate : shortest);
    column.components.push(component);
    column.width = Math.max(column.width, component.width);
    column.height += component.height + 42;
  }
  return {
    columns,
    width: columns.reduce((total, column) => total + column.width + 74, 0),
    height: Math.max(0, ...columns.map((column) => column.height)) + 158,
  };
}

export function graphLayout(graph: DependencyGraph, narrow: boolean) {
  const network = new dagre.graphlib.Graph({ multigraph: true })
    .setGraph({ rankdir: 'LR', ranksep: 76, nodesep: 27, ranker: 'longest-path' })
    .setDefaultEdgeLabel(() => ({}));
  for (const entry of graph.nodes) network.setNode(entry.id, { width, height });
  for (const edge of graph.edges) network.setEdge(edge.source, edge.target, {}, edge.id);

  const components = dagre.graphlib.alg.components(network).map((ids): Component => {
    const included = new Set(ids);
    const layout = network.filterNodes((id) => included.has(id));
    // Each subgraph needs independent Dagre metadata and edge labels.
    layout.setGraph({ ...network.graph() });
    for (const edge of layout.edges()) layout.setEdge(edge, {});
    dagre.layout(layout);
    return { ids, layout, width: layout.graph().width!, height: layout.graph().height! };
  }).sort((a, b) => b.height - a.height);

  const aspect = narrow ? 0.76 : 1.65;
  const score = (packing: ReturnType<typeof packColumns>) => Math.max(packing.width / aspect, packing.height);
  let packing = packColumns(components, 1);
  for (let count = 2; count <= Math.min(components.length, 6); count += 1) {
    const candidate = packColumns(components, count);
    if (score(candidate) < score(packing)) packing = candidate;
  }

  const dependentIDs = new Set(graph.edges.filter((edge) => edge.kind === 'prerequisite').map((edge) => edge.target));
  const scopeTargets = graph.nodes.filter((node) => node.kind === 'requirement' && !dependentIDs.has(node.id));
  const scopeEdges = scopeTargets.map((node) => ({
    id: `scope-${node.id}`, source: scopeID, target: node.id, kind: 'scope' as const,
  }));
  const positions = new Map<string, XYPosition>();
  const lanes = new Map<string, number>();
  const branchTop = scopeEdges.length ? 158 : 18;
  let nextColumn = 0;
  for (const column of packing.columns) {
    const lane = nextColumn + 24;
    let top = branchTop;
    for (const component of column.components) {
      for (const id of component.ids) {
        const box = component.layout.node(id) as XYPosition;
        positions.set(id, { x: lane + 30 + box.x - width / 2, y: top + box.y - height / 2 });
        lanes.set(id, lane);
      }
      top += component.height + 42;
    }
    nextColumn += column.width + 74;
  }
  if (scopeEdges.length) positions.set(scopeID, { x: (packing.width - width) / 2, y: 0 });

  const entries = scopeEdges.length ? [null, ...graph.nodes] : graph.nodes;
  const nodes: FlowNode[] = entries.map((entry) => {
    const id = entry?.id ?? scopeID;
    const kind = entry?.kind ?? 'scope';
    return {
      id,
      position: positions.get(id)!,
      type: 'feature',
      data: { entry },
      className: `dependency-node dependency-node--${kind}`,
      ariaLabel: entry ? `${entry.title}, ${entry.kind === 'requirement' ? 'requirement' : 'sub-feature'}` : 'Confirmed scope',
      selectable: Boolean(entry),
      sourcePosition: entry ? Position.Right : Position.Bottom,
      targetPosition: Position.Left,
      style: { width, height },
    };
  });
  const containmentCounts = new Map<string, number>();
  for (const edge of graph.edges) {
    if (edge.kind === 'contains') containmentCounts.set(edge.source, (containmentCounts.get(edge.source) ?? 0) + 1);
  }

  const edges: Edge[] = graph.edges.map((edge) => {
    const prerequisite = edge.kind === 'prerequisite';
    const color = prerequisite ? 'var(--accent)' : 'var(--moss)';
    return {
      id: edge.id, source: edge.source, target: edge.target,
      type: 'smoothstep',
      label: prerequisite ? 'Required before' : containmentCounts.get(edge.source) === 1 ? 'Contains' : undefined,
      style: { stroke: color, strokeWidth: prerequisite ? 3 : 2.25, strokeDasharray: prerequisite ? undefined : '6 4' },
      markerEnd: prerequisite ? { type: MarkerType.ArrowClosed, color, width: 16, height: 16 } : undefined,
      className: `dependency-edge dependency-edge--${edge.kind}`,
      labelStyle: { fill: prerequisite ? 'var(--accent)' : 'var(--text-muted)', fontSize: 11, fontWeight: 650 },
      labelBgStyle: { fill: 'var(--surface)' },
      labelBgPadding: [4, 3],
    };
  });
  const branches: ScopeEdge[] = scopeEdges.map(({ id, source, target }) => ({
    id, source, target, type: 'scope', data: { lane: lanes.get(target)!, trunk: 118 },
    className: 'dependency-edge dependency-edge--scope',
    style: { stroke: 'var(--text-muted)', strokeWidth: 2, strokeDasharray: '2 5' },
  }));
  return { nodes, edges: [...branches, ...edges] };
}
