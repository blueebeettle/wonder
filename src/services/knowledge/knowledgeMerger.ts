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

function extractYearsOrNumbers(text: string): string[] {
  return text.match(/\b\d{3,4}\b/g) ?? [];
}

function extractSignificantTokens(text: string): Set<string> {
  const stopWords = new Set([
    'about', 'after', 'being', 'between', 'character', 'created', 'fictional',
    'from', 'into', 'known', 'made', 'more', 'other', 'series', 'story',
    'that', 'their', 'there', 'these', 'this', 'through', 'under', 'where',
    'which', 'while', 'with', 'world', 'work',
  ]);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !stopWords.has(w));
  return new Set(tokens);
}

/**
 * Distinguishes complementary descriptions (e.g. short Wikidata gloss vs fuller
 * narrative summary) from genuine factual contradictions.
 */
export function areDescriptionsConflicting(
  localDesc: string,
  remoteDesc: string
): boolean {
  const a = localDesc.trim().toLowerCase();
  const b = remoteDesc.trim().toLowerCase();
  if (!a || !b || a === b) return false;
  if (a.includes(b) || b.includes(a)) return false;

  // Conflicting years/numbers (e.g. "serialized since 1997" vs "serialized since 1999")
  const numsA = extractYearsOrNumbers(a);
  const numsB = extractYearsOrNumbers(b);
  if (
    numsA.length > 0 &&
    numsB.length > 0 &&
    !numsA.some((n) => numsB.includes(n))
  ) {
    return true;
  }

  // If one is a brief Wikidata gloss (< 65 chars) and shares significant context, treat as complementary
  const tokensA = extractSignificantTokens(a);
  const tokensB = extractSignificantTokens(b);
  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap += 1;
  }

  if (overlap > 0 || Math.min(a.length, b.length) < 65) {
    return false;
  }

  return tokensA.size >= 3 && tokensB.size >= 3 && overlap === 0;
}

const SPOILER_SEVERITY: Record<SpoilerStatus, number> = {
  unknown: 1,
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

  // Detect genuine conflicting claims without flagging complementary descriptions
  if (
    loreBundle &&
    wikidataEnrichment?.entity.description &&
    areDescriptionsConflicting(
      loreBundle.entity.description,
      wikidataEnrichment.entity.description
    )
  ) {
    conflicts.push({
      field: 'Summary / Description',
      localClaim: loreBundle.entity.description,
      remoteClaim: wikidataEnrichment.entity.description,
      localSource: loreBundle.pack.metadata.title,
      remoteSource: 'Wikidata (CC0 1.0)',
    });
  }

  if (
    loreBundle &&
    wikidataEnrichment?.fictionalMeta &&
    loreBundle.entity.canonStatus !== 'unknown' &&
    wikidataEnrichment.fictionalMeta.canonStatus !== 'unknown' &&
    loreBundle.entity.canonStatus !== wikidataEnrichment.fictionalMeta.canonStatus
  ) {
    conflicts.push({
      field: 'Continuity / Canon Status',
      localClaim: loreBundle.entity.canonStatus,
      remoteClaim: wikidataEnrichment.fictionalMeta.canonStatus,
      localSource: loreBundle.pack.metadata.title,
      remoteSource: 'Wikidata (CC0 1.0)',
    });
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
        };
        currentNodes = [...currentNodes, targetNode];
        existingIds.add(targetId);
      }

      const edgeId = buildRelationshipEdgeId({
        sourceId: centralId,
        propertyId: item.relationship.propertyId,
        targetId,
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
