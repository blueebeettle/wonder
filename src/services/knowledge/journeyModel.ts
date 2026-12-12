/**
 * The Journey view's data, derived from the SAME workspace state the graph uses — never from a second retrieval
 * or graph engine. Everything here is a pure function of that state:
 *
 *  - `buildJourneyConnections` turns the already-filtered ("visible") nodes and edges around the current topic into
 *    related-topic cards. It starts from `buildConnectedEntries`, the list the info panel and canvas agree on, so a
 *    relationship hidden by the perspective/category filter can never appear as a card.
 *  - Spoiler redaction is applied here, once: a hidden topic contributes no title, summary, category or image, and
 *    a hidden relationship no label. Cards carry only the redacted text, so the view cannot leak what the model
 *    withheld.
 *  - `describeJourneyConnections` says what an empty or incomplete list means. Partial and not-yet-explored
 *    results are never reported as "no connections".
 */
import type {
  GraphConceptNode,
  GraphRelationshipEdge,
  NodeExpansionStatus,
} from '../../types/graph.ts';
import type { WikidataPanelState } from '../../types/explore.ts';
import type {
  EntityClassification,
  ExplorationPerspective,
  SpoilerPolicy,
} from '../../types/knowledge.ts';
import { buildConnectedEntries } from './graphFilters.ts';
import { describeIncompleteness } from './knowledgeFreshness.ts';
import { getRelationshipEvidence } from './relationshipGrouping.ts';
import {
  presentRelationship,
  type PresentedRelationship,
} from './relationshipPresentation.ts';
import { selectSpoilerSafeSummary } from './spoilerPolicy.ts';

export const HIDDEN_TOPIC_TITLE = 'Spoiler hidden topic';
export const HIDDEN_RELATIONSHIP_LABEL = 'Hidden relationship';

/** One relationship between the current topic and a connected topic. */
export interface JourneyRelation {
  edgeId: string;
  /** Redacted: the hidden-relationship placeholder when the relationship is protected. */
  label: string;
  /** From the current topic's side: `outgoing` (this topic → other) or `incoming` (other → this topic). */
  direction: 'outgoing' | 'incoming';
  propertyId?: string;
  perspective?: Exclude<ExplorationPerspective, 'all'>;
  continuity?: string;
  presentation: PresentedRelationship;
  /** How many original claims stand behind this relationship (grouped claims keep all of them). */
  evidenceCount: number;
  /** Original claims backing this relationship; empty while spoiler-hidden so nothing can leak. */
  claims: GraphRelationshipEdge[];
  hidden: boolean;
}

/**
 * One related-topic card. A topic linked to the current one by several relationships is ONE card carrying all of
 * them, so the count of cards is the count of connected topics.
 */
export interface JourneyConnection {
  nodeId: string;
  /** Redacted: the hidden-topic placeholder when the topic is protected. */
  title: string;
  topicHidden: boolean;
  /** Null while the topic is hidden. */
  category: string | null;
  targetClassification?: EntityClassification;
  /** A short, spoiler-safe snippet; null while the topic is hidden or has none. */
  snippet: string | null;
  /** Whether the topic has already had its connections explored. */
  isExplored: boolean;
  relations: JourneyRelation[];
  /**
   * What a Reveal control reveals: the topic first (its relationships follow it), otherwise each hidden
   * relationship. Empty when nothing is hidden.
   */
  revealIds: string[];
}

export function buildJourneyConnections(params: {
  topicId: string;
  visibleNodes: GraphConceptNode[];
  visibleEdges: GraphRelationshipEdge[];
  hiddenNodeIds: ReadonlySet<string>;
  hiddenEdgeIds: ReadonlySet<string>;
  spoilerPolicy: SpoilerPolicy;
  isFictionalContext: boolean;
  expandedNodeIds?: ReadonlySet<string>;
}): JourneyConnection[] {
  const {
    topicId,
    visibleNodes,
    visibleEdges,
    hiddenNodeIds,
    hiddenEdgeIds,
    spoilerPolicy,
    isFictionalContext,
    expandedNodeIds,
  } = params;

  const edgesById = new Map(visibleEdges.map((edge) => [edge.id, edge]));
  const sourceNode = visibleNodes.find((n) => n.id === topicId);
  const sourceHidden = hiddenNodeIds.has(topicId);
  const sourceTitle = sourceHidden
    ? HIDDEN_TOPIC_TITLE
    : (sourceNode?.title ?? topicId);
  const cards = new Map<string, JourneyConnection>();

  for (const { node, relation, edgeId } of buildConnectedEntries(
    topicId,
    visibleNodes,
    visibleEdges
  )) {
    const edge = edgesById.get(edgeId);
    const topicHidden = hiddenNodeIds.has(node.id);
    // A relationship is also protected when either of its ends is.
    const relationHidden =
      hiddenEdgeIds.has(edgeId) || topicHidden || sourceHidden;

    let card = cards.get(node.id);
    if (!card) {
      card = {
        nodeId: node.id,
        title: topicHidden ? HIDDEN_TOPIC_TITLE : node.title,
        topicHidden,
        category: topicHidden ? null : node.category,
        targetClassification: topicHidden ? undefined : node.classification,
        snippet: topicHidden
          ? null
          : selectSpoilerSafeSummary({
              policy: spoilerPolicy,
              spoilerStatus: node.spoilerStatus,
              summary: node.summary,
              reviewedSummary: node.reviewedSummary,
              isFictionalContext,
            }).text || null,
        isExplored: expandedNodeIds?.has(node.id) ?? false,
        relations: [],
        revealIds: topicHidden ? [node.id] : [],
      };
      cards.set(node.id, card);
    }

    const direction = edge?.source === topicId ? 'outgoing' : 'incoming';
    const safeLabel = relationHidden ? HIDDEN_RELATIONSHIP_LABEL : relation;
    const presentation = presentRelationship({
      sourceTitle,
      targetTitle: card.title,
      relationLabel: safeLabel,
      direction,
      propertyId: relationHidden ? undefined : edge?.propertyId,
      qualifiers: relationHidden ? undefined : edge?.qualifiers,
      isHidden: relationHidden,
    });

    card.relations.push({
      edgeId,
      label: safeLabel,
      direction,
      propertyId: relationHidden ? undefined : edge?.propertyId,
      perspective: relationHidden ? undefined : edge?.perspective,
      continuity: relationHidden ? undefined : edge?.continuity,
      presentation,
      evidenceCount: edge?.groupedEdges?.length ?? 1,
      claims: relationHidden || !edge ? [] : getRelationshipEvidence(edge),
      hidden: relationHidden,
    });
    if (!topicHidden && relationHidden) card.revealIds.push(edgeId);
  }

  return [...cards.values()];
}

export interface JourneyCrumb {
  /** Position in the trail; the root is 0. */
  index: number;
  nodeId: string;
  /** Redacted: the hidden-topic placeholder when the topic is protected. */
  label: string;
  hidden: boolean;
  isRoot: boolean;
  isCurrent: boolean;
}

export function buildJourneyBreadcrumbs(params: {
  trail: readonly string[];
  nodes: GraphConceptNode[];
  hiddenNodeIds: ReadonlySet<string>;
  rootTopicId: string;
}): JourneyCrumb[] {
  const { trail, nodes, hiddenNodeIds, rootTopicId } = params;
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  return trail.map((nodeId, index) => {
    const hidden = hiddenNodeIds.has(nodeId);
    return {
      index,
      nodeId,
      label: hidden ? HIDDEN_TOPIC_TITLE : (nodesById.get(nodeId)?.title ?? nodeId),
      hidden,
      isRoot: nodeId === rootTopicId,
      isCurrent: index === trail.length - 1,
    };
  });
}

export type JourneyConnectionsKind =
  /** There are cards to show (a note may accompany them). */
  | 'cards'
  /** Connections are still being retrieved. */
  | 'loading'
  /** Connections exist, but the active filters hide all of them. */
  | 'filtered'
  /** Retrieval failed, or this topic's source could not be reached. */
  | 'unavailable'
  /** This topic's connections have not been explored yet. */
  | 'unexplored'
  /** Expansion found nothing more. */
  | 'exhausted'
  /** The topic has no Wikidata entity from which connections could come. */
  | 'no-source'
  /** The source answered but yielded no usable relationships. */
  | 'none-found';

export interface JourneyConnectionsDescription {
  kind: JourneyConnectionsKind;
  /** What to say about this topic's connections, when something should be said. */
  message: string | null;
  /** The list is known to be incomplete: it must not read as the whole picture. */
  incomplete: boolean;
}

export const PARTIAL_CONNECTIONS_MESSAGE =
  'Partial result: some Wikidata details could not be loaded, so more connections may exist.';

/**
 * What the connections list means for the current topic. `totalConnectionCount` counts every relationship around
 * the topic before the perspective/category filter; `visibleConnectionCount` after it.
 */
export function describeJourneyConnections(params: {
  isRoot: boolean;
  expansionStatus: NodeExpansionStatus;
  expansionError?: string | null;
  expansionNote?: string | null;
  wikidataState?: Pick<WikidataPanelState, 'status' | 'data' | 'error'>;
  totalConnectionCount: number;
  visibleConnectionCount: number;
  canExpand: boolean;
}): JourneyConnectionsDescription {
  const {
    isRoot,
    expansionStatus,
    expansionError,
    expansionNote,
    wikidataState,
    totalConnectionCount,
    visibleConnectionCount,
    canExpand,
  } = params;

  const rootData = isRoot ? (wikidataState?.data ?? null) : null;
  const rootPartial = Boolean(rootData?.partial);
  const partialMessage = rootPartial
    ? `${describeIncompleteness(rootData?.incompleteReasons) ?? 'Partial result: some Wikidata details could not be loaded.'} The connections shown are real, but the list may be incomplete.`
    : expansionNote
      ? expansionNote
      : null;
  const incomplete = rootPartial || Boolean(expansionNote);
  const rootStatus = isRoot ? wikidataState?.status : undefined;

  if (visibleConnectionCount > 0) {
    if (rootStatus === 'loading') {
      return {
        kind: 'cards',
        message: 'Still loading more connections from Wikidata…',
        incomplete: true,
      };
    }
    if (rootStatus === 'error') {
      return {
        kind: 'cards',
        message:
          'Wikidata could not be reached, so some connections may be missing.',
        incomplete: true,
      };
    }
    if (expansionStatus === 'failed' && expansionError) {
      return { kind: 'cards', message: expansionError, incomplete: true };
    }
    return { kind: 'cards', message: partialMessage, incomplete };
  }

  if (totalConnectionCount > 0) {
    return {
      kind: 'filtered',
      message:
        'This topic has connections, but the active filters hide all of them.',
      incomplete,
    };
  }

  if (rootStatus === 'loading' || expansionStatus === 'loading') {
    return {
      kind: 'loading',
      message: 'Loading connections…',
      incomplete: true,
    };
  }
  if (rootStatus === 'error') {
    return {
      kind: 'unavailable',
      message:
        wikidataState?.error ??
        'Wikidata could not be reached, so connections are not available right now.',
      incomplete: true,
    };
  }
  if (expansionStatus === 'failed') {
    return {
      kind: 'unavailable',
      message: expansionError ?? 'Connections could not be expanded right now.',
      incomplete: true,
    };
  }
  if (rootStatus === 'unavailable') {
    return {
      kind: 'no-source',
      message:
        'No Wikidata entity is linked to this topic, so no connections are available.',
      incomplete: false,
    };
  }
  if (incomplete) {
    // An empty list from a partial result is not "nothing found".
    return { kind: 'unavailable', message: partialMessage, incomplete: true };
  }
  if (expansionStatus === 'exhausted') {
    return {
      kind: 'exhausted',
      message: 'No further connections were found for this topic.',
      incomplete: false,
    };
  }
  if (isRoot && rootStatus === 'ready') {
    return {
      kind: 'none-found',
      message:
        'No suitable connections were extracted for this topic.',
      incomplete: false,
    };
  }
  return {
    kind: 'unexplored',
    message: canExpand
      ? 'Connections for this topic have not been explored yet. Expand connections to discover related topics.'
      : 'Connections for this topic have not been explored.',
    incomplete: false,
  };
}
