import ELK from 'elkjs/lib/elk.bundled.js';
import type { Edge, Node } from '@xyflow/react';
import type { RelationshipEdgeData, TopicNodeData } from '../types/graph';

const elk = new ELK();

export const CENTRAL_NODE_WIDTH = 228;
export const CENTRAL_NODE_HEIGHT = 86;
export const CONCEPT_NODE_WIDTH = 200;
export const CONCEPT_NODE_HEIGHT = 76;

export async function layoutGraphWithElk(
  nodes: Node<TopicNodeData>[],
  edges: Edge<RelationshipEdgeData>[],
  rootTopicId: string
): Promise<Node<TopicNodeData>[]> {
  if (nodes.length === 0) return nodes;

  // Put the root topic first so ELK radial places it at the center
  const orderedNodes = [...nodes].sort((a, b) => {
    if (a.id === rootTopicId) return -1;
    if (b.id === rootTopicId) return 1;
    return 0;
  });

  const elkGraph = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'radial',
      'elk.radial.centerOnRoot': 'true',
      'elk.radial.compactionStepSize': '1',
      'elk.radial.optimizationCriteria': 'EDGE_LENGTH',
      'elk.spacing.nodeNode': '48',
      'elk.radial.wedgeCriteria': 'NODE_SIZE',
    },
    children: orderedNodes.map((node) => ({
      id: node.id,
      width: node.data.isCentral ? CENTRAL_NODE_WIDTH : CONCEPT_NODE_WIDTH,
      height: node.data.isCentral ? CENTRAL_NODE_HEIGHT : CONCEPT_NODE_HEIGHT,
    })),
    edges: edges.map((edge) => ({
      id: edge.id,
      sources: [edge.source],
      targets: [edge.target],
    })),
  };

  const layouted = await elk.layout(elkGraph);
  const positionMap = new Map<string, { x: number; y: number }>();

  for (const child of layouted.children ?? []) {
    if (typeof child.x === 'number' && typeof child.y === 'number') {
      positionMap.set(child.id, { x: child.x, y: child.y });
    }
  }

  return nodes.map((node) => {
    const pos = positionMap.get(node.id);
    return pos ? { ...node, position: pos } : node;
  });
}
