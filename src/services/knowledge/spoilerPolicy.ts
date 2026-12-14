import type {
  GraphConceptNode,
  GraphRelationshipEdge,
  KnowledgeGraphDataset,
} from '../../types/graph.ts';
import type {
  ContentMode,
  EntityClassification,
  SpoilerPolicy,
  SpoilerStatus,
} from '../../types/knowledge.ts';

export const DEFAULT_SPOILER_POLICY: SpoilerPolicy = 'balanced';

export const SPOILER_POLICY_OPTIONS: Array<{
  id: SpoilerPolicy;
  label: string;
  description: string;
}> = [
  {
    id: 'cautious',
    label: 'Cautious',
    description:
      'Hide explicitly marked spoilers and anything not reviewed as spoiler-safe. Reviewed entries stay visible.',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    description:
      'Hide explicitly marked spoilers; show unverified content with a general notice.',
  },
  {
    id: 'unrestricted',
    label: 'Unrestricted',
    description: 'Show all available fictional content without redaction.',
  },
];

export const SPOILER_DISCLAIMER =
  'Spoiler controls are best-effort display filters based on available metadata, not a security boundary or complete spoiler guarantee.';

export interface SpoilerStatusDescription {
  label: string;
  tone: 'reviewed-safe' | 'unreviewed' | 'spoiler';
  description: string;
}

/**
 * Plain-language, mutually distinguishable labels: a *reviewed* topic, an *unreviewed* one (no information —
 * not a safety claim) and a topic *marked* as containing spoilers must never read alike.
 */
export function describeSpoilerStatus(
  status: SpoilerStatus | undefined
): SpoilerStatusDescription {
  switch (status) {
    case 'reviewed-safe':
      return {
        label: 'Reviewed spoiler-safe',
        tone: 'reviewed-safe',
        description:
          'The Wonder-authored text for this entry was reviewed and is limited to premise-level or real-world facts.',
      };
    case 'contains-spoilers':
      return {
        label: 'Contains spoilers',
        tone: 'spoiler',
        description: 'Marked as containing story details.',
      };
    case 'explicitly-marked':
      return {
        label: 'Marked as spoiler',
        tone: 'spoiler',
        description: 'Explicitly marked as a spoiler.',
      };
    default:
      return {
        label: 'Unreviewed',
        tone: 'unreviewed',
        description: 'Spoiler status unknown — may contain plot details.',
      };
  }
}

/**
 * Cautious mode only trusts text that was actually reviewed. When live Wikipedia text has replaced a
 * reviewed entry's summary, the reviewed wording is shown instead; other policies show the live text.
 */
export function selectSpoilerSafeSummary(params: {
  policy: SpoilerPolicy;
  spoilerStatus?: SpoilerStatus;
  summary: string;
  reviewedSummary?: string;
  isFictionalContext?: boolean;
}): { text: string; isReviewedSubstitute: boolean } {
  const { policy, spoilerStatus, summary, reviewedSummary, isFictionalContext = true } = params;
  if (
    isFictionalContext &&
    policy === 'cautious' &&
    spoilerStatus === 'reviewed-safe' &&
    reviewedSummary &&
    reviewedSummary !== summary
  ) {
    return { text: reviewedSummary, isReviewedSubstitute: true };
  }
  return { text: summary, isReviewedSubstitute: false };
}

export interface ExplorationNarrativeContext {
  isSpoilerContext: boolean;
  showPerspectiveControls: boolean;
  showSpoilerControls: boolean;
  isMythological: boolean;
}

const FICTIONAL_OR_MYTH_CLASSIFICATIONS = new Set<EntityClassification>([
  'fictional-entity',
  'fictional-work',
  'mythological',
]);

function isSpoilerMarkedStatus(status?: SpoilerStatus): boolean {
  return (
    status === 'contains-spoilers' ||
    status === 'explicitly-marked' ||
    status === 'reviewed-safe'
  );
}

/**
 * Resolves narrative & spoiler enforcement context from all trustworthy local and remote signals,
 * independent of UI control visibility or delayed/failed Wikidata requests.
 */
export function resolveExplorationNarrativeContext(params: {
  headerMode: ContentMode;
  remoteClassification?: EntityClassification;
  dataset: Pick<
    KnowledgeGraphDataset,
    'rootTopicId' | 'initialNodes' | 'initialEdges'
  >;
  conceptNodes: ReadonlyArray<
    Pick<
      GraphConceptNode,
      'id' | 'mode' | 'classification' | 'spoilerStatus'
    >
  >;
  relationshipEdges: ReadonlyArray<
    Pick<GraphRelationshipEdge, 'id' | 'spoilerStatus'>
  >;
  hasLoreBundle?: boolean;
  knowledgeTopic?: { mode?: ContentMode; universe?: string } | null;
}): ExplorationNarrativeContext {
  const {
    headerMode,
    remoteClassification,
    dataset,
    conceptNodes,
    relationshipEdges,
    hasLoreBundle = false,
    knowledgeTopic,
  } = params;

  const seedRoot = dataset.initialNodes[0];
  const currentRoot = conceptNodes.find((n) => n.id === dataset.rootTopicId);
  const effectiveCls =
    remoteClassification ?? currentRoot?.classification ?? seedRoot?.classification;

  const isFictionalOrMythCls =
    (remoteClassification !== undefined &&
      FICTIONAL_OR_MYTH_CLASSIFICATIONS.has(remoteClassification)) ||
    (currentRoot?.classification !== undefined &&
      FICTIONAL_OR_MYTH_CLASSIFICATIONS.has(currentRoot.classification)) ||
    (seedRoot?.classification !== undefined &&
      FICTIONAL_OR_MYTH_CLASSIFICATIONS.has(seedRoot.classification));

  const hasUniverseOrLore = Boolean(knowledgeTopic?.universe || hasLoreBundle);

  const hasFictionalNodes =
    conceptNodes.some(
      (n) =>
        n.mode === 'fictional' ||
        (n.classification !== undefined &&
          FICTIONAL_OR_MYTH_CLASSIFICATIONS.has(n.classification))
    ) ||
    dataset.initialNodes.some(
      (n) =>
        n.mode === 'fictional' ||
        (n.classification !== undefined &&
          FICTIONAL_OR_MYTH_CLASSIFICATIONS.has(n.classification))
    );

  const hasExplicitSpoilerMarks =
    conceptNodes.some((n) => isSpoilerMarkedStatus(n.spoilerStatus)) ||
    relationshipEdges.some((e) => isSpoilerMarkedStatus(e.spoilerStatus)) ||
    dataset.initialNodes.some((n) => isSpoilerMarkedStatus(n.spoilerStatus)) ||
    dataset.initialEdges.some((e) => isSpoilerMarkedStatus(e.spoilerStatus));

  const isFictionalMode =
    headerMode === 'fictional' || knowledgeTopic?.mode === 'fictional';

  const showPerspectiveControls =
    isFictionalMode ||
    isFictionalOrMythCls ||
    hasUniverseOrLore ||
    hasFictionalNodes;

  const isSpoilerContext = showPerspectiveControls || hasExplicitSpoilerMarks;

  const isMythological =
    effectiveCls === 'mythological' ||
    seedRoot?.classification === 'mythological';

  return {
    isSpoilerContext,
    showPerspectiveControls,
    showSpoilerControls: isSpoilerContext,
    isMythological,
  };
}

export function shouldHideSpoiler(params: {
  spoilerStatus?: SpoilerStatus;
  policy: SpoilerPolicy;
  isMythological?: boolean;
  isIndividuallyRevealed?: boolean;
  isFictionalContext?: boolean;
}): boolean {
  const {
    spoilerStatus = 'unknown',
    policy,
    isMythological = false,
    isIndividuallyRevealed = false,
    isFictionalContext = true,
  } = params;

  if (isIndividuallyRevealed) return false;
  if (policy === 'unrestricted') return false;

  // Explicit spoiler marks always apply under Balanced/Cautious, even if remote classification
  // failed/delayed or the topic is viewed in a real-world creative-work mode.
  if (
    spoilerStatus === 'contains-spoilers' ||
    spoilerStatus === 'explicitly-marked'
  ) {
    return true;
  }

  if (!isFictionalContext) return false;

  // Mythological traditions do not hide unknown status as narrative plot spoilers
  if (policy === 'cautious' && !isMythological && spoilerStatus === 'unknown') {
    return true;
  }

  return false;
}

/**
 * Which nodes and relationships the active policy hides. A relationship is hidden when its own status
 * hides it OR when either endpoint is hidden: its label ("captain of", "sails aboard") describes both
 * ends, so showing it would reveal what a hidden endpoint is. Individually revealed ids are honoured.
 */
export function computeHiddenSpoilerIds(params: {
  nodes: Array<Pick<GraphConceptNode, 'id' | 'spoilerStatus'>>;
  edges: Array<
    Pick<GraphRelationshipEdge, 'id' | 'source' | 'target' | 'spoilerStatus'>
  >;
  policy: SpoilerPolicy;
  isMythological?: boolean;
  revealedIds?: ReadonlySet<string>;
  isFictionalContext: boolean;
}): { hiddenNodeIds: Set<string>; hiddenEdgeIds: Set<string> } {
  const {
    nodes,
    edges,
    policy,
    isMythological = false,
    revealedIds = new Set<string>(),
    isFictionalContext,
  } = params;
  const hiddenNodeIds = new Set<string>();
  const hiddenEdgeIds = new Set<string>();

  for (const node of nodes) {
    if (
      shouldHideSpoiler({
        spoilerStatus: node.spoilerStatus,
        policy,
        isMythological,
        isIndividuallyRevealed: revealedIds.has(node.id),
        isFictionalContext,
      })
    ) {
      hiddenNodeIds.add(node.id);
    }
  }
  for (const edge of edges) {
    const hidden =
      hiddenNodeIds.has(edge.source) ||
      hiddenNodeIds.has(edge.target) ||
      shouldHideSpoiler({
        spoilerStatus: edge.spoilerStatus,
        policy,
        isMythological,
        isIndividuallyRevealed: revealedIds.has(edge.id),
        isFictionalContext,
      });
    if (hidden) hiddenEdgeIds.add(edge.id);
  }
  return { hiddenNodeIds, hiddenEdgeIds };
}

/**
 * What the active policy hides of one raw Wikidata relationship, as listed under "Structured Knowledge" in the
 * info panel. That list is built from the enrichment, not from the graph, so it has to follow the graph's own
 * decision for the same target (otherwise it names what the graph redacts, and ignores a Reveal):
 *  - when the target is in the graph, the node's and edge's hidden state decide, exactly as in "Connected in
 *    Graph" (the edge whose label matches this relationship is preferred when the target has several);
 *  - when it is not in the graph, an enrichment-only target has no spoiler review, so it is `unknown`, and the
 *    policy decides.
 * `hideTarget` covers the target's title and `hideRelation` its label and property id (the label describes
 * both ends). Never hides outside a fictional context.
 */
export function resolveStructuredRelationshipRedaction(params: {
  targetId: string;
  relationLabel: string;
  connected: ReadonlyArray<{
    node: Pick<GraphConceptNode, 'id' | 'wikidataId'>;
    relation: string;
    edgeId: string;
  }>;
  hiddenNodeIds?: ReadonlySet<string>;
  hiddenEdgeIds?: ReadonlySet<string>;
  policy: SpoilerPolicy;
  isMythological?: boolean;
  isFictionalContext: boolean;
}): { hideTarget: boolean; hideRelation: boolean } {
  if (!params.isFictionalContext) return { hideTarget: false, hideRelation: false };

  const inGraph = params.connected.filter(
    (entry) =>
      entry.node.id === params.targetId ||
      entry.node.wikidataId === params.targetId
  );
  if (inGraph.length === 0) {
    const hidden = shouldHideSpoiler({
      spoilerStatus: 'unknown',
      policy: params.policy,
      isMythological: params.isMythological,
      isFictionalContext: true,
    });
    return { hideTarget: hidden, hideRelation: hidden };
  }

  const hideTarget = inGraph.some((entry) =>
    params.hiddenNodeIds?.has(entry.node.id)
  );
  const sameRelation = inGraph.filter(
    (entry) => entry.relation === params.relationLabel
  );
  const edgeEntries = sameRelation.length > 0 ? sameRelation : inGraph;
  const hideRelation =
    hideTarget ||
    edgeEntries.some((entry) => params.hiddenEdgeIds?.has(entry.edgeId));
  return { hideTarget, hideRelation };
}
