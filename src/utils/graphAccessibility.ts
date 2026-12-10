import type {
  GraphConceptNode,
  GraphRelationshipEdge,
} from '../types/graph';

/**
 * Accessible names for graph elements. React Flow's default edge name is "Edge from {source id} to
 * {target id}", which exposes raw ids (including slugs of hidden topics) to assistive technology, so every
 * edge gets an explicit name built here. A hidden element never contributes its title, label or id.
 */

export const HIDDEN_NODE_ARIA_LABEL = 'Spoiler hidden topic';
export const HIDDEN_EDGE_ARIA_LABEL = 'Hidden relationship (spoiler protected)';
export const INSPECT_HIDDEN_EDGE_ARIA_LABEL = 'Inspect hidden relationship';

export function buildNodeAccessibleLabel(
  node: Pick<GraphConceptNode, 'title' | 'category'>,
  isSpoilerHidden: boolean
): string {
  if (isSpoilerHidden) return HIDDEN_NODE_ARIA_LABEL;
  return `${node.title}, ${node.category}`;
}

export function buildEdgeAccessibleLabels(params: {
  edge: Pick<GraphRelationshipEdge, 'label' | 'groupedEdges'>;
  sourceTitle?: string;
  targetTitle?: string;
  /** True when the edge itself or either endpoint is hidden by the spoiler policy. */
  isSpoilerHidden: boolean;
}): { description: string; inspect: string } {
  const { edge, sourceTitle, targetTitle, isSpoilerHidden } = params;
  if (isSpoilerHidden) {
    return {
      description: HIDDEN_EDGE_ARIA_LABEL,
      inspect: INSPECT_HIDDEN_EDGE_ARIA_LABEL,
    };
  }
  const claimCount = edge.groupedEdges?.length ?? 1;
  const claims = claimCount > 1 ? `, supported by ${claimCount} claims` : '';
  const subject =
    sourceTitle && targetTitle
      ? `${sourceTitle} ${edge.label} ${targetTitle}`
      : edge.label;
  return {
    description: `Relationship: ${subject}${claims}`,
    inspect: `Inspect relationship: ${subject}${claims}`,
  };
}
