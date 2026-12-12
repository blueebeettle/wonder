import type {
  GraphConceptNode,
  GraphRelationshipEdge,
} from '../types/graph.ts';

export interface FocusGraphResult {
  active: boolean;
  targetNodeId: string | null;
  focusedNodeIds: Set<string>;
  focusedEdgeIds: Set<string>;
}

/**
 * Presentation-only Focus Mode filter: emphasizes the selected topic (or selected relationship endpoints)
 * and its immediate visible neighbours without mutating the underlying graph, positions, or active filters.
 */
export function computeFocusGraph(params: {
  focusMode: boolean;
  selectedNodeId: string;
  selectedEdgeId: string | null;
  rootTopicId: string;
  visibleNodes: readonly GraphConceptNode[];
  visibleEdges: readonly GraphRelationshipEdge[];
}): FocusGraphResult {
  const {
    focusMode,
    selectedNodeId,
    selectedEdgeId,
    rootTopicId,
    visibleNodes,
    visibleEdges,
  } = params;

  const allNodeIds = new Set(visibleNodes.map((n) => n.id));
  const allEdgeIds = new Set(visibleEdges.map((e) => e.id));

  if (!focusMode) {
    return {
      active: false,
      targetNodeId: null,
      focusedNodeIds: allNodeIds,
      focusedEdgeIds: allEdgeIds,
    };
  }

  if (selectedEdgeId && allEdgeIds.has(selectedEdgeId)) {
    const activeEdge = visibleEdges.find((e) => e.id === selectedEdgeId);
    if (activeEdge) {
      return {
        active: true,
        targetNodeId: activeEdge.source,
        focusedNodeIds: new Set([activeEdge.source, activeEdge.target]),
        focusedEdgeIds: new Set([activeEdge.id]),
      };
    }
  }

  const targetNodeId =
    selectedNodeId && allNodeIds.has(selectedNodeId)
      ? selectedNodeId
      : allNodeIds.has(rootTopicId)
        ? rootTopicId
        : null;

  if (!targetNodeId) {
    return {
      active: false,
      targetNodeId: null,
      focusedNodeIds: allNodeIds,
      focusedEdgeIds: allEdgeIds,
    };
  }

  const focusedNodeIds = new Set<string>([targetNodeId]);
  const focusedEdgeIds = new Set<string>();

  for (const edge of visibleEdges) {
    if (edge.source === targetNodeId || edge.target === targetNodeId) {
      focusedEdgeIds.add(edge.id);
      focusedNodeIds.add(edge.source);
      focusedNodeIds.add(edge.target);
    }
  }

  return {
    active: true,
    targetNodeId,
    focusedNodeIds,
    focusedEdgeIds,
  };
}
