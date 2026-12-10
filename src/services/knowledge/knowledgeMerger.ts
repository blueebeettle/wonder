import type {
  GraphConceptNode,
  GraphRelationshipEdge,
  KnowledgeConflict,
  KnowledgeGraphDataset,
} from '../../types/graph.ts';
import type {
  KnowledgeRelationship,
  KnowledgeTopic,
  SpoilerStatus,
  WikidataEnrichmentResult,
} from '../../types/knowledge.ts';
import {
  DEFAULT_GRAPH_LIMITS,
  mergeRelationshipsIntoGraph,
  type GraphSizeLimits,
} from './graphAdapter.ts';
import { buildRelationshipEdgeId } from './graphIdentity.ts';
import type { LoreResolvedBundle } from './localLoreProvider.ts';

/**
 * Different prose descriptions may be complementary rather than contradictory;
 * preserve separate sourced statements instead of guessing conflicts from heuristics.
 */
export function areDescriptionsConflicting(
  _localDesc: string,
  _remoteDesc: string
): boolean {
  return false;
}

const SINGLE_VALUE_CONFLICT_PROPS = new Set([
  'P569', // date of birth
  'P570', // date of death
  'P571', // inception
  'P576', // dissolved, abolished or demolished date
]);

export function detectStructuredClaimConflicts(params: {
  localClaims: Array<{
    propertyId: string;
    value: string;
    continuity?: string;
    qualifierKey?: string;
    rank?: 'preferred' | 'normal' | 'deprecated';
    source: string;
  }>;
  remoteClaims: Array<{
    propertyId: string;
    value: string;
    continuity?: string;
    qualifierKey?: string;
    rank?: 'preferred' | 'normal' | 'deprecated';
    source: string;
  }>;
}): KnowledgeConflict[] {
  const conflicts: KnowledgeConflict[] = [];

  for (const local of params.localClaims) {
    if (local.rank === 'deprecated') continue;
    for (const remote of params.remoteClaims) {
      if (remote.rank === 'deprecated') continue;
      if (local.propertyId !== remote.propertyId) continue;

      // Claims in explicitly different continuities do not contradict each other
      const sameContinuity =
        !local.continuity ||
        !remote.continuity ||
        local.continuity.toLowerCase() === remote.continuity.toLowerCase();
      const sameQualifier =
        (local.qualifierKey ?? '') === (remote.qualifierKey ?? '');

      if (!sameContinuity || !sameQualifier) continue;
      if (
        !SINGLE_VALUE_CONFLICT_PROPS.has(local.propertyId) &&
        local.propertyId !== 'canonStatus'
      ) {
        continue;
      }

      if (local.value.trim().toLowerCase() !== remote.value.trim().toLowerCase()) {
        conflicts.push({
          field:
            local.propertyId === 'canonStatus'
              ? 'Continuity / Canon Status'
              : `Structured Claim (${local.propertyId})`,
          localClaim: local.value,
          remoteClaim: remote.value,
          localSource: local.source,
          remoteSource: remote.source,
        });
      }
    }
  }

  return conflicts;
}

/**
 * A maintainer review outranks silence (`unknown` from a source that never assessed spoilers), but never
 * outranks a spoiler flag from any source — the stricter flag always wins and is never downgraded.
 */
const SPOILER_SEVERITY: Record<SpoilerStatus, number> = {
  unknown: 0,
  'reviewed-safe': 1,
  'contains-spoilers': 2,
  'explicitly-marked': 3,
};

export function mergeSpoilerStatus(
  a?: SpoilerStatus,
  b?: SpoilerStatus
): SpoilerStatus {
  const statusA = a ?? 'unknown';
  const statusB = b ?? 'unknown';
  return SPOILER_SEVERITY[statusA] >= SPOILER_SEVERITY[statusB]
    ? statusA
    : statusB;
}

/**
 * Call before overwriting a node's `summary` with live Wikipedia/Wikidata text: returns the wording that
 * was spoiler-reviewed, so replacing the summary never loses the only text Cautious mode may show.
 */
export function preserveReviewedSummary(
  node: Pick<GraphConceptNode, 'spoilerStatus' | 'summary' | 'reviewedSummary'>
): string | undefined {
  return (
    node.reviewedSummary ??
    (node.spoilerStatus === 'reviewed-safe' ? node.summary : undefined)
  );
}

/**
 * When a lore entity resolves onto a node that already exists (typically a Wikidata-derived node with an
 * `unknown` spoiler status), the lore pack's spoiler review must still apply to it. Only spoiler/review
 * fields are merged: the stricter flag always wins, and a maintainer review outranks silence.
 */
export function mergeLoreSpoilerReviewIntoNode(
  existing: GraphConceptNode,
  lore: Pick<
    GraphConceptNode,
    'spoilerStatus' | 'reviewedSummary' | 'spoilerReviewNote'
  >
): GraphConceptNode {
  const status = mergeSpoilerStatus(existing.spoilerStatus, lore.spoilerStatus);
  if (status === existing.spoilerStatus && !lore.reviewedSummary) return existing;
  return {
    ...existing,
    spoilerStatus: status,
    reviewedSummary:
      status === 'reviewed-safe'
        ? (existing.reviewedSummary ?? lore.reviewedSummary)
        : existing.reviewedSummary,
    spoilerReviewNote:
      status === 'reviewed-safe'
        ? (existing.spoilerReviewNote ?? lore.spoilerReviewNote)
        : existing.spoilerReviewNote,
  };
}

export interface MergedKnowledgeContext {
  centralNode: GraphConceptNode;
  dataset: KnowledgeGraphDataset;
  conflicts: KnowledgeConflict[];
}

export function mergeLoreAndWikimediaKnowledge(params: {
  loreBundle?: LoreResolvedBundle | null;
  wikiTopic?: KnowledgeTopic | null;
  wikidataEnrichment?: WikidataEnrichmentResult | null;
  limits?: GraphSizeLimits;
}): MergedKnowledgeContext {
  const {
    loreBundle,
    wikiTopic,
    wikidataEnrichment,
    limits = DEFAULT_GRAPH_LIMITS,
  } = params;

  const conflicts: KnowledgeConflict[] = [];

  // Determine canonical central ID: prefer Wikidata Q-ID when verified on either side
  const verifiedQid =
    wikidataEnrichment?.entity.id ??
    wikiTopic?.wikidataId ??
    loreBundle?.entity.wikidataId;

  const centralId =
    verifiedQid ??
    loreBundle?.topic.id ??
    wikiTopic?.id ??
    'unknown-topic';

  const loreSource = loreBundle?.topic.sources[0];
  const wikiSource = wikiTopic?.sources.find((s) => s.provider === 'wikipedia');
  const wikidataSource = wikidataEnrichment?.entity.source;

  // Only report factual conflicts when comparable structured claims disagree within the same context
  if (
    loreBundle &&
    wikidataEnrichment?.fictionalMeta &&
    loreBundle.entity.canonStatus !== 'unknown' &&
    loreBundle.entity.canonStatus !== 'not-applicable' &&
    wikidataEnrichment.fictionalMeta.canonStatus !== 'unknown' &&
    wikidataEnrichment.fictionalMeta.canonStatus !== 'not-applicable'
  ) {
    conflicts.push(
      ...detectStructuredClaimConflicts({
        localClaims: [
          {
            propertyId: 'canonStatus',
            value: loreBundle.entity.canonStatus,
            continuity: loreBundle.entity.continuity,
            source: loreBundle.pack.metadata.title,
          },
        ],
        remoteClaims: [
          {
            propertyId: 'canonStatus',
            value: wikidataEnrichment.fictionalMeta.canonStatus,
            continuity: wikidataEnrichment.fictionalMeta.adaptationContext,
            source: 'Wikidata (CC0 1.0)',
          },
        ],
      })
    );
  }

  const centralNode: GraphConceptNode = {
    id: centralId,
    title: wikiTopic?.title ?? loreBundle?.entity.name ?? 'Unknown Topic',
    category:
      loreBundle?.entity.category ??
      wikidataEnrichment?.classificationLabel ??
      wikiTopic?.category ??
      'Topic',
    summary:
      wikiTopic?.summary ??
      loreBundle?.entity.description ??
      'No summary available.',
    mode:
      wikidataEnrichment?.contentMode ??
      loreBundle?.topic.mode ??
      wikiTopic?.mode ??
      'unknown',
    classification:
      wikidataEnrichment?.classification ??
      loreBundle?.topic.classification ??
      wikiTopic?.classification,
    fictionalCategory:
      loreBundle?.entity.category ??
      wikidataEnrichment?.fictionalMeta?.category,
    canonStatus:
      loreBundle?.entity.canonStatus ??
      wikidataEnrichment?.fictionalMeta?.canonStatus,
    continuity: loreBundle?.entity.continuity,
    universeName:
      loreBundle?.universe.name ?? wikidataEnrichment?.universe?.name,
    provenance: loreBundle && wikiTopic
      ? 'lore-pack'
      : wikiTopic?.provenance ?? loreBundle?.topic.provenance,
    wikidataId: verifiedQid,
    loreEntityId: loreBundle?.topic.id,
    source: wikiSource ?? loreSource ?? wikidataSource,
    summarySource: wikiSource ?? loreSource,
    entitySource: wikidataSource,
    loreSource,
    conflicts: conflicts.length > 0 ? conflicts : undefined,
    spoilerStatus: mergeSpoilerStatus(
      loreBundle?.entity.spoilerMetadata.status,
      wikidataEnrichment?.fictionalMeta?.spoilerStatus
    ),
    ...(loreBundle?.entity.spoilerMetadata.status === 'reviewed-safe'
      ? {
          // The live Wikipedia summary above was not reviewed; the Wonder-authored description was.
          reviewedSummary: loreBundle.entity.description,
          spoilerReviewNote: loreBundle.entity.spoilerMetadata.scopeNote,
        }
      : {}),
    isCentral: true,
  };

  let currentNodes: GraphConceptNode[] = [centralNode];
  let currentEdges: GraphRelationshipEdge[] = [];

  // 1. Add Lore Pack relationships first (preserving explicit perspective & continuity)
  if (loreBundle && loreBundle.relationships.length > 0) {
    const existingIds = new Set(currentNodes.map((n) => n.id));

    for (const item of loreBundle.relationships) {
      if (currentNodes.length >= limits.hardMaxNodes) break;
      if (currentNodes.length - 1 >= limits.initialConnected) break;

      const targetId =
        item.targetEntity.wikidataId ??
        `lore:${loreBundle.pack.metadata.packId}:${item.targetEntity.id}`;

      if (!existingIds.has(targetId)) {
        const targetNode: GraphConceptNode = {
          id: targetId,
          title: item.targetEntity.name,
          category: item.targetEntity.category,
          summary: item.targetEntity.description,
          mode:
            item.targetEntity.category === 'Creative Work'
              ? 'real-world'
              : loreBundle.pack.metadata.isMythologicalTradition
                ? 'fictional'
                : 'fictional',
          fictionalCategory: item.targetEntity.category,
          canonStatus: item.targetEntity.canonStatus,
          continuity: item.targetEntity.continuity,
          universeName: loreBundle.universe.name,
          provenance: 'lore-pack',
          wikidataId: item.targetEntity.wikidataId,
          loreEntityId: `lore:${loreBundle.pack.metadata.packId}:${item.targetEntity.id}`,
          source: item.relationship.provenance,
          loreSource: item.relationship.provenance,
          spoilerStatus: item.targetEntity.spoilerMetadata.status,
          ...(item.targetEntity.spoilerMetadata.status === 'reviewed-safe'
            ? {
                reviewedSummary: item.targetEntity.description,
                spoilerReviewNote: item.targetEntity.spoilerMetadata.scopeNote,
              }
            : {}),
        };
        currentNodes = [...currentNodes, targetNode];
        existingIds.add(targetId);
      }

      const edgeId = buildRelationshipEdgeId({
        sourceId: centralId,
        propertyId: item.relationship.propertyId,
        targetId,
        continuity: item.continuity,
      });

      if (!currentEdges.some((e) => e.id === edgeId)) {
        currentEdges = [
          ...currentEdges,
          {
            id: edgeId,
            source: centralId,
            target: targetId,
            label: item.relationship.label,
            propertyId: item.relationship.propertyId,
            perspective: item.perspective,
            continuity: item.continuity,
            statementId: item.relationship.statementId,
            qualifiers: item.relationship.qualifiers,
            provenance: item.relationship.provenance,
            spoilerStatus: item.spoilerStatus,
          },
        ];
      }
    }
  }

  // 2. Merge Wikidata relationships (deduplicating verified shared Q-IDs)
  if (wikidataEnrichment && wikidataEnrichment.relationships.length > 0) {
    const remainingSlots = Math.max(
      0,
      limits.initialConnected - (currentNodes.length - 1)
    );
    const merged = mergeRelationshipsIntoGraph({
      currentNodes,
      currentEdges,
      sourceNodeId: centralId,
      relationships: wikidataEnrichment.relationships as KnowledgeRelationship[],
      maxNewNodes: remainingSlots,
      limits,
    });
    currentNodes = merged.nodes;
    currentEdges = merged.edges;
  }

  return {
    centralNode,
    conflicts,
    dataset: {
      rootTopicId: centralNode.id,
      mode: centralNode.mode,
      initialNodes: currentNodes,
      initialEdges: currentEdges,
      expansions: {},
    },
  };
}
