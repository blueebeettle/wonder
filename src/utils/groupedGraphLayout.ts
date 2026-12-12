/**
 * Deterministic contextual graph organization (Stage 3G.7).
 *
 * Reuses `classifyConnectionGroup` from the Relationship Presentation Engine to arrange visible nodes into
 * meaningful spatial sectors around the root topic, preserving BFS parent-child depth and minimizing
 * avoidable edge crossings — without replacing React Flow or ELK, and without fabricating entities or edges.
 */
import type {
  GraphConceptNode,
  GraphRelationshipEdge,
} from '../types/graph.ts';
import type { EntityClassification } from '../types/knowledge.ts';
import { classifyConnectionGroup } from '../services/knowledge/relationshipPresentation.ts';

const CENTRAL_NODE_WIDTH = 228;
const CENTRAL_NODE_HEIGHT = 86;
const CONCEPT_NODE_WIDTH = 200;
const CONCEPT_NODE_HEIGHT = 76;

export interface GraphGroupRegion {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  nodeIds: string[];
}

export interface GroupedNetworkLayoutResult {
  positions: Map<string, { x: number; y: number }>;
  regions: GraphGroupRegion[];
  nodeGroups: Map<string, { id: string; label: string }>;
}

/**
 * Assigns each visible non-root node to a deterministic contextual group based only on visible relationships,
 * verified classifications, and active spoiler state. Spoiler-hidden nodes always land in "Protected topics".
 */
export function assignGraphNodeGroups(params: {
  nodes: readonly GraphConceptNode[];
  edges: readonly GraphRelationshipEdge[];
  rootTopicId: string;
  rootClassification?: EntityClassification;
  isFictionalContext: boolean;
  hiddenSpoilerNodeIds?: ReadonlySet<string>;
  hiddenSpoilerEdgeIds?: ReadonlySet<string>;
}): Map<string, { id: string; label: string }> {
  const {
    nodes,
    edges,
    rootTopicId,
    rootClassification,
    isFictionalContext,
    hiddenSpoilerNodeIds,
    hiddenSpoilerEdgeIds,
  } = params;

  const rootNode = nodes.find((n) => n.id === rootTopicId) ?? nodes[0];
  const nodeGroups = new Map<string, { id: string; label: string }>();

  for (const node of nodes) {
    if (node.id === rootTopicId) {
      nodeGroups.set(node.id, { id: 'root', label: 'Starting topic' });
      continue;
    }

    const topicHidden = hiddenSpoilerNodeIds?.has(node.id) ?? false;
    if (topicHidden) {
      nodeGroups.set(node.id, { id: 'protected', label: 'Protected topics' });
      continue;
    }

    const incidentRelations = edges
      .filter((e) => e.source === node.id || e.target === node.id)
      .map((e) => {
        const edgeHidden =
          (hiddenSpoilerEdgeIds?.has(e.id) ?? false) ||
          (hiddenSpoilerNodeIds?.has(e.source) ?? false) ||
          (hiddenSpoilerNodeIds?.has(e.target) ?? false);
        return {
          propertyId: edgeHidden ? undefined : e.propertyId,
          perspective: edgeHidden ? undefined : e.perspective,
          hidden: edgeHidden,
        };
      });

    // Prefer direct root edges when deciding the node's primary contextual group
    const rootEdges = edges.filter(
      (e) =>
        (e.source === rootTopicId && e.target === node.id) ||
        (e.target === rootTopicId && e.source === node.id)
    );
    const primarySource = rootEdges.length > 0
      ? rootEdges.map((e) => {
          const edgeHidden =
            (hiddenSpoilerEdgeIds?.has(e.id) ?? false) ||
            (hiddenSpoilerNodeIds?.has(e.source) ?? false) ||
            (hiddenSpoilerNodeIds?.has(e.target) ?? false);
          return {
            propertyId: edgeHidden ? undefined : e.propertyId,
            perspective: edgeHidden ? undefined : e.perspective,
            hidden: edgeHidden,
          };
        })
      : incidentRelations;

    const group = classifyConnectionGroup({
      card: {
        topicHidden: false,
        category: node.category,
        targetClassification: node.classification,
        relations: primarySource as never,
      },
      sourceClassification: rootClassification ?? rootNode?.classification,
      sourceCategory: rootNode?.category,
      isFictionalContext,
    });
    nodeGroups.set(node.id, group);
  }

  return nodeGroups;
}

/**
 * Deterministic grouped radial-sector layout:
 * - Root stays at (0, 0).
 * - Each contextual group occupies a dedicated angular sector so related topics cluster together and
 *   cross-sector edge crossings are reduced.
 * - Multi-level nodes are ordered by BFS depth from root.
 */
export function computeGroupedNetworkLayout(params: {
  nodes: readonly GraphConceptNode[];
  edges: readonly GraphRelationshipEdge[];
  rootTopicId: string;
  rootClassification?: EntityClassification;
  isFictionalContext: boolean;
  hiddenSpoilerNodeIds?: ReadonlySet<string>;
  hiddenSpoilerEdgeIds?: ReadonlySet<string>;
}): GroupedNetworkLayoutResult {
  const {
    nodes,
    edges,
    rootTopicId,
    rootClassification,
    isFictionalContext,
    hiddenSpoilerNodeIds,
    hiddenSpoilerEdgeIds,
  } = params;

  const positions = new Map<string, { x: number; y: number }>();
  const nodeGroups = assignGraphNodeGroups({
    nodes,
    edges,
    rootTopicId,
    rootClassification,
    isFictionalContext,
    hiddenSpoilerNodeIds,
    hiddenSpoilerEdgeIds,
  });

  if (nodes.length === 0) {
    return { positions, regions: [], nodeGroups };
  }

  // BFS depth from root for parent-child ring ordering
  const depthMap = new Map<string, number>([[rootTopicId, 0]]);
  const queue: string[] = [rootTopicId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    const currDepth = depthMap.get(curr) ?? 0;
    for (const e of edges) {
      const next = e.source === curr ? e.target : e.target === curr ? e.source : null;
      if (next && !depthMap.has(next)) {
        depthMap.set(next, currDepth + 1);
        queue.push(next);
      }
    }
  }

  // Center root at (0, 0)
  positions.set(rootTopicId, { x: 0, y: 0 });

  // Group non-root nodes deterministically
  const groupedNodes = new Map<string, { label: string; nodes: GraphConceptNode[] }>();
  for (const node of nodes) {
    if (node.id === rootTopicId) continue;
    const g = nodeGroups.get(node.id) ?? { id: 'related', label: 'Related topics' };
    let entry = groupedNodes.get(g.id);
    if (!entry) {
      entry = { label: g.label, nodes: [] };
      groupedNodes.set(g.id, entry);
    }
    entry.nodes.push(node);
  }

  const orderedGroups = [...groupedNodes.entries()].sort(([a], [b]) =>
    a.localeCompare(b)
  );
  const totalNonRoot = nodes.length - (nodes.some((n) => n.id === rootTopicId) ? 1 : 0);
  if (orderedGroups.length === 0 || totalNonRoot === 0) {
    return { positions, regions: [], nodeGroups };
  }

  // Allocate angular sector width proportional to group size (with a minimum slice)
  const TWO_PI = Math.PI * 2;
  const minSlice = (TWO_PI / Math.max(orderedGroups.length, 1)) * 0.45;
  const remainingAngle = Math.max(0, TWO_PI - minSlice * orderedGroups.length);

  let currentAngle = -Math.PI / 2;
  const regions: GraphGroupRegion[] = [];

  for (const [groupId, group] of orderedGroups) {
    const share = group.nodes.length / totalNonRoot;
    const sectorAngle = minSlice + remainingAngle * share;
    const sortedMembers = [...group.nodes].sort((a, b) => {
      const da = depthMap.get(a.id) ?? 99;
      const db = depthMap.get(b.id) ?? 99;
      if (da !== db) return da - db;
      return a.id.localeCompare(b.id);
    });

    // Place members in concentric arcs inside this sector
    const baseRadius = 310;
    const ringGap = 155;
    const perRing = Math.max(2, Math.ceil((sectorAngle * baseRadius) / 240));

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    sortedMembers.forEach((node, idx) => {
      const ringIndex = Math.floor(idx / perRing);
      const indexInRing = idx % perRing;
      const countInThisRing = Math.min(
        perRing,
        sortedMembers.length - ringIndex * perRing
      );
      const radius = baseRadius + ringIndex * ringGap;
      const frac =
        countInThisRing === 1
          ? 0.5
          : (indexInRing + 0.5) / countInThisRing;
      const angle = currentAngle + sectorAngle * frac;

      const w = node.isCentral ? CENTRAL_NODE_WIDTH : CONCEPT_NODE_WIDTH;
      const h = node.isCentral ? CENTRAL_NODE_HEIGHT : CONCEPT_NODE_HEIGHT;
      const cx = Math.cos(angle) * radius;
      const cy = Math.sin(angle) * radius;
      const x = Math.round(cx - w / 2 + CENTRAL_NODE_WIDTH / 2);
      const y = Math.round(cy - h / 2 + CENTRAL_NODE_HEIGHT / 2);

      positions.set(node.id, { x, y });
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + w);
      maxY = Math.max(maxY, y + h);
    });

    if (sortedMembers.length > 0) {
      const padX = 24;
      const padTop = 36;
      const padBottom = 20;
      regions.push({
        id: groupId,
        label: group.label,
        x: Math.round(minX - padX),
        y: Math.round(minY - padTop),
        width: Math.round(maxX - minX + padX * 2),
        height: Math.round(maxY - minY + padTop + padBottom),
        nodeIds: sortedMembers.map((n) => n.id),
      });
    }

    currentAngle += sectorAngle;
  }

  return { positions, regions, nodeGroups };
}
