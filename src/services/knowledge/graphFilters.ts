import type {
  GraphConceptNode,
  GraphRelationshipEdge,
} from '../../types/graph.ts';
import type {
  EntityClassification,
  ExplorationPerspective,
  FictionalEntityCategory,
} from '../../types/knowledge.ts';
import { edgeMatchesPerspective } from './perspectiveResolver.ts';

export type GraphCategoryFilter =
  | 'all'
  | FictionalEntityCategory
  | 'other';

export const CATEGORY_FILTER_LABELS: Record<GraphCategoryFilter, string> = {
  all: 'All',
  Character: 'Characters',
  Location: 'Locations',
  Faction: 'Factions',
  Ability: 'Abilities',
  Artifact: 'Artifacts',
  Species: 'Species',
  Event: 'Events',
  'Creative Work': 'Creative works',
  'Fictional Concept': 'Concepts',
  'Mythological Entity': 'Mythology',
  Unknown: 'Other / Unconfirmed',
  other: 'Other / Unconfirmed',
};

const KNOWN_CATEGORY_FILTERS = new Set<FictionalEntityCategory>([
  'Character',
  'Location',
  'Faction',
  'Ability',
  'Artifact',
  'Species',
  'Event',
  'Creative Work',
  'Fictional Concept',
  'Mythological Entity',
]);

/**
 * Resolves a node's category bucket strictly from supported metadata—never guessing from node names.
 */
export function getNodeCategoryBucket(
  node: GraphConceptNode
): Exclude<GraphCategoryFilter, 'all'> {
  if (node.fictionalCategory && KNOWN_CATEGORY_FILTERS.has(node.fictionalCategory)) {
    return node.fictionalCategory;
  }
  if (node.classification === 'mythological') return 'Mythological Entity';
  if (node.classification === 'fictional-work') return 'Creative Work';
  return 'other';
}

export function getAvailableCategoryFilters(
  nodes: GraphConceptNode[],
  rootTopicId: string
): GraphCategoryFilter[] {
  const present = new Set<Exclude<GraphCategoryFilter, 'all'>>();
  for (const node of nodes) {
    if (node.id === rootTopicId) continue;
    present.add(getNodeCategoryBucket(node));
  }

  const ordered: GraphCategoryFilter[] = ['all'];
  const order: Array<Exclude<GraphCategoryFilter, 'all'>> = [
    'Character',
    'Faction',
    'Location',
    'Ability',
    'Artifact',
    'Species',
    'Event',
    'Creative Work',
    'Fictional Concept',
    'Mythological Entity',
    'other',
  ];

  for (const cat of order) {
    if (present.has(cat)) ordered.push(cat);
  }
  return ordered;
}

export interface ConnectedEntry {
  node: GraphConceptNode;
  relation: string;
  edgeId: string;
}

/**
 * "Connected in Graph" entries for a node. Callers pass the already-filtered (visible) nodes and edges so
 * the list agrees exactly with the canvas, the inspection panel and the visible counts.
 */
export function buildConnectedEntries(
  selectedNodeId: string,
  visibleNodes: GraphConceptNode[],
  visibleEdges: GraphRelationshipEdge[]
): ConnectedEntry[] {
  const nodeMap = new Map(visibleNodes.map((n) => [n.id, n]));
  const entries: ConnectedEntry[] = [];
  for (const edge of visibleEdges) {
    const otherId =
      edge.source === selectedNodeId
        ? edge.target
        : edge.target === selectedNodeId
          ? edge.source
          : null;
    if (!otherId) continue;
    const node = nodeMap.get(otherId);
    if (node) entries.push({ node, relation: edge.label, edgeId: edge.id });
  }
  return entries;
}

export function filterGraphByPerspectiveAndCategory(params: {
  nodes: GraphConceptNode[];
  edges: GraphRelationshipEdge[];
  rootTopicId: string;
  perspective: ExplorationPerspective;
  categoryFilter: GraphCategoryFilter;
  rootClassification?: EntityClassification;
}): {
  visibleNodes: GraphConceptNode[];
  visibleEdges: GraphRelationshipEdge[];
} {
  const {
    nodes,
    edges,
    rootTopicId,
    perspective,
    categoryFilter,
    rootClassification,
  } = params;

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const perspectiveEdges =
    perspective === 'all'
      ? edges
      : edges.filter((edge) =>
          edgeMatchesPerspective({
            edge,
            source: nodeById.get(edge.source),
            target: nodeById.get(edge.target),
            perspective,
            rootClassification,
          })
        );

  const perspectiveNodeIds = new Set<string>([rootTopicId]);
  if (perspective === 'all') {
    for (const n of nodes) perspectiveNodeIds.add(n.id);
  } else {
    for (const e of perspectiveEdges) {
      perspectiveNodeIds.add(e.source);
      perspectiveNodeIds.add(e.target);
    }
  }

  const visibleNodes = nodes.filter((node) => {
    if (node.id === rootTopicId) return true;
    if (!perspectiveNodeIds.has(node.id)) return false;
    if (categoryFilter === 'all') return true;
    return getNodeCategoryBucket(node) === categoryFilter;
  });

  const visibleNodeIds = new Set(visibleNodes.map((n) => n.id));
  const visibleEdges = perspectiveEdges.filter(
    (edge) => visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target)
  );

  return { visibleNodes, visibleEdges };
}
