import type {
  GraphConceptNode,
  GraphRelationshipEdge,
} from '../../types/graph.ts';
import type {
  EntityClassification,
  ExplorationPerspective,
  FictionalEntityCategory,
} from '../../types/knowledge.ts';
import { matchesExplorationPerspective } from './universeResolver.ts';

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

  const perspectiveEdges =
    perspective === 'all'
      ? edges
      : edges.filter((edge) =>
          matchesExplorationPerspective(
            edge.propertyId,
            perspective,
            rootClassification,
            edge.perspective
          )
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
