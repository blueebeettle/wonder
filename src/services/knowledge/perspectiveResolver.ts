import type {
  GraphConceptNode,
  GraphRelationshipEdge,
} from '../../types/graph.ts';
import type {
  EntityClassification,
  ExplorationPerspective,
} from '../../types/knowledge.ts';
import { matchesExplorationPerspective } from './universeResolver.ts';

/**
 * What a node *is*, for perspective filtering. `unknown` is a first-class answer: an unclassified entity is
 * never silently treated as real-world (or in-universe) just because that would be convenient.
 */
export type NodePerspective =
  | 'real-world'
  | 'in-universe'
  | 'mythological'
  | 'unknown';

const IN_UNIVERSE_CATEGORIES = new Set([
  'Character',
  'Location',
  'Faction',
  'Ability',
  'Artifact',
  'Species',
  'Event',
  'Fictional Concept',
]);

/**
 * Resolves a node's perspective from supported metadata only (never from its title):
 *   1. mythological classification/category                         → mythological
 *   2. creative works and real-world classified entities            → real-world
 *      (a manga/film/book is a real publication, distinct from the characters inside it)
 *   3. fictional entities and in-universe categories                → in-universe
 *   4. the node's content mode, when it is definitive               → real-world / in-universe
 *   5. everything else (Wikidata-derived nodes are deliberately `unknown`) → unknown
 */
export function resolveNodePerspective(
  node: Pick<
    GraphConceptNode,
    'classification' | 'fictionalCategory' | 'mode'
  >
): NodePerspective {
  if (
    node.classification === 'mythological' ||
    node.fictionalCategory === 'Mythological Entity'
  ) {
    return 'mythological';
  }
  if (
    node.classification === 'fictional-work' ||
    node.fictionalCategory === 'Creative Work' ||
    node.classification === 'real-world'
  ) {
    return 'real-world';
  }
  if (
    node.classification === 'fictional-entity' ||
    (node.fictionalCategory && IN_UNIVERSE_CATEGORIES.has(node.fictionalCategory))
  ) {
    return 'in-universe';
  }
  if (node.mode === 'real-world') return 'real-world';
  if (node.mode === 'fictional') return 'in-universe';
  return 'unknown';
}

/**
 * Perspective of a relationship, combining (in priority order):
 *   1. an explicit perspective authored on the edge (lore packs)
 *   2. its Wikidata property (P50 author ⇒ real-world, P674 characters ⇒ in-universe, …)
 *      sanity-checked against the endpoints' own classification
 *   3. for edges with neither (curated data): the endpoints. An edge that touches a positively
 *      in-universe node is in-universe; it is real-world only if *both* ends are real-world.
 * An edge that none of these can place returns `unknown`, which no specific perspective matches.
 */
export function resolveEdgePerspective(params: {
  edge: Pick<GraphRelationshipEdge, 'propertyId' | 'perspective'>;
  source?: NodePerspective;
  target?: NodePerspective;
}): NodePerspective {
  const { edge, source = 'unknown', target = 'unknown' } = params;
  if (edge.perspective) return edge.perspective;

  if (edge.propertyId && !edge.propertyId.startsWith('lore:')) {
    if (matchesExplorationPerspective(edge.propertyId, 'real-world')) {
      // A real-world creator/publisher property cannot tie two purely fictional things together.
      return source === 'in-universe' && target === 'in-universe'
        ? 'in-universe'
        : 'real-world';
    }
    if (matchesExplorationPerspective(edge.propertyId, 'in-universe')) {
      // …and an in-universe property between two positively real-world entities is a real-world fact
      // (e.g. an author's occupation), not part of the fiction.
      return source === 'real-world' && target === 'real-world'
        ? 'real-world'
        : 'in-universe';
    }
  }

  if (source === 'mythological' || target === 'mythological') return 'mythological';
  if (source === 'in-universe' || target === 'in-universe') return 'in-universe';
  if (source === 'real-world' && target === 'real-world') return 'real-world';
  return 'unknown';
}

/**
 * Whether a relationship belongs to the chosen exploration perspective. Underlying data is never changed:
 * this is a pure view predicate shared by the canvas, the connected-topics list, relationship inspection
 * and the visible counts.
 */
export function edgeMatchesPerspective(params: {
  edge: GraphRelationshipEdge;
  source?: GraphConceptNode;
  target?: GraphConceptNode;
  perspective: ExplorationPerspective;
  rootClassification?: EntityClassification;
}): boolean {
  const { edge, source, target, perspective, rootClassification } = params;
  if (perspective === 'all') return true;

  // Type/subclass statements describe what something is, so they fit both lenses.
  if (
    !edge.perspective &&
    (edge.propertyId === 'P31' || edge.propertyId === 'P279') &&
    perspective !== 'mythological'
  ) {
    return true;
  }

  // Mythological traditions keep their established behaviour: every relationship of a mythological
  // root belongs to the Mythological lens, plus the explicitly mythological ones elsewhere.
  if (perspective === 'mythological') {
    if (edge.perspective) return edge.perspective === 'mythological';
    if (rootClassification === 'mythological') return true;
    return (
      resolveEdgePerspective({
        edge,
        source: source ? resolveNodePerspective(source) : 'unknown',
        target: target ? resolveNodePerspective(target) : 'unknown',
      }) === 'mythological'
    );
  }

  const resolved = resolveEdgePerspective({
    edge,
    source: source ? resolveNodePerspective(source) : 'unknown',
    target: target ? resolveNodePerspective(target) : 'unknown',
  });
  if (resolved === perspective) return true;

  // On a mythological root, narrative relationships are shown under In-Universe as before.
  if (
    perspective === 'in-universe' &&
    rootClassification === 'mythological' &&
    resolved === 'mythological'
  ) {
    return true;
  }
  return false;
}
