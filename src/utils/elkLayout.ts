import ELK from 'elkjs/lib/elk.bundled.js';
import type { Edge, Node } from '@xyflow/react';
import type { RelationshipEdgeData, TopicNodeData } from '../types/graph';
import { boxesOverlap } from './incrementalLayout';

const elk = new ELK();

export const CENTRAL_NODE_WIDTH = 228;
export const CENTRAL_NODE_HEIGHT = 86;
export const CONCEPT_NODE_WIDTH = 200;
export const CONCEPT_NODE_HEIGHT = 76;

function isTreeGraph(
  nodes: Node<TopicNodeData>[],
  edges: Edge<RelationshipEdgeData>[]
): boolean {
  if (edges.length !== nodes.length - 1) return false;
  const seenPairs = new Set<string>();
  const parent = new Map<string, string>();
  for (const n of nodes) parent.set(n.id, n.id);

  const find = (x: string): string => {
    let curr = x;
    while (parent.get(curr) !== curr) {
      curr = parent.get(curr)!;
    }
    return curr;
  };

  for (const e of edges) {
    if (e.source === e.target) return false;
    const key =
      e.source < e.target ? `${e.source}::${e.target}` : `${e.target}::${e.source}`;
    if (seenPairs.has(key)) return false; // Parallel edges -> not a tree
    seenPairs.add(key);

    const ra = find(e.source);
    const rb = find(e.target);
    if (ra === rb) return false; // Cycle -> not a tree
    parent.set(ra, rb);
  }
  return true;
}

export async function layoutGraphWithElk(
  nodes: Node<TopicNodeData>[],
  edges: Edge<RelationshipEdgeData>[],
  rootTopicId: string
): Promise<Node<TopicNodeData>[]> {
  if (nodes.length === 0) return nodes;

  const orderedNodes = [...nodes].sort((a, b) => {
    if (a.id === rootTopicId) return -1;
    if (b.id === rootTopicId) return 1;
    return 0;
  });

  const children = orderedNodes.map((node) => ({
    id: node.id,
    width: node.data.isCentral ? CENTRAL_NODE_WIDTH : CONCEPT_NODE_WIDTH,
    height: node.data.isCentral ? CENTRAL_NODE_HEIGHT : CONCEPT_NODE_HEIGHT,
  }));

  const useRadial = isTreeGraph(orderedNodes, edges);

  const elkEdges = useRadial
    ? edges.map((edge) => ({
        id: edge.id,
        sources: [edge.source],
        targets: [edge.target],
      }))
    : (() => {
        // Deduplicate parallel edges for stress layout so ELK computes clean spacing
        const seen = new Set<string>();
        const unique: Array<{ id: string; sources: string[]; targets: string[] }> = [];
        for (const edge of edges) {
          const key =
            edge.source < edge.target
              ? `${edge.source}::${edge.target}`
              : `${edge.target}::${edge.source}`;
          if (seen.has(key)) continue;
          seen.add(key);
          unique.push({
            id: edge.id,
            sources: [edge.source],
            targets: [edge.target],
          });
        }
        return unique;
      })();

  const layoutOptions: Record<string, string> = useRadial
    ? {
        'elk.algorithm': 'radial',
        'elk.radial.centerOnRoot': 'true',
        'elk.radial.compactionStepSize': '1',
        'elk.radial.optimizationCriteria': 'EDGE_LENGTH',
        'elk.spacing.nodeNode': '48',
        'elk.radial.wedgeCriteria': 'NODE_SIZE',
      }
    : {
        'elk.algorithm': 'stress',
        'elk.stress.desiredEdgeLength': '260',
        'elk.spacing.nodeNode': '64',
      };

  const layouted = await elk.layout({
    id: 'root',
    layoutOptions,
    children,
    edges: elkEdges,
  });

  const positionMap = new Map<string, { x: number; y: number }>();
  for (const child of layouted.children ?? []) {
    if (typeof child.x === 'number' && typeof child.y === 'number') {
      positionMap.set(child.id, { x: child.x, y: child.y });
    }
  }

  const positioned = nodes.map((node) => {
    const pos = positionMap.get(node.id);
    return pos ? { ...node, position: pos } : node;
  });

  if (useRadial) {
    return positioned;
  }

  // Deterministic post-stress overlap resolution using actual node dimensions
  const boxes = positioned.map((node) => ({
    id: node.id,
    x: node.position.x,
    y: node.position.y,
    width: node.data.isCentral ? CENTRAL_NODE_WIDTH : CONCEPT_NODE_WIDTH,
    height: node.data.isCentral ? CENTRAL_NODE_HEIGHT : CONCEPT_NODE_HEIGHT,
  }));

  const minPad = 36;
  for (let pass = 0; pass < 16; pass++) {
    let anyMoved = false;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        if (!boxesOverlap(a, b, minPad)) continue;

        anyMoved = true;
        const acx = a.x + a.width / 2;
        const acy = a.y + a.height / 2;
        const bcx = b.x + b.width / 2;
        const bcy = b.y + b.height / 2;
        const dx = bcx - acx || 1;
        const dy = bcy - acy || 1;

        const overlapX = (a.width + b.width) / 2 + minPad - Math.abs(bcx - acx);
        const overlapY = (a.height + b.height) / 2 + minPad - Math.abs(bcy - acy);

        if (overlapX < overlapY) {
          const push = overlapX / 2 + 2;
          const sign = dx >= 0 ? 1 : -1;
          a.x -= sign * push;
          b.x += sign * push;
        } else {
          const push = overlapY / 2 + 2;
          const sign = dy >= 0 ? 1 : -1;
          a.y -= sign * push;
          b.y += sign * push;
        }
      }
    }
    if (!anyMoved) break;
  }

  const resolvedMap = new Map(
    boxes.map((b) => [b.id, { x: Math.round(b.x), y: Math.round(b.y) }])
  );
  return positioned.map((node) => ({
    ...node,
    position: resolvedMap.get(node.id) ?? node.position,
  }));
}
