import type {
  GraphConceptNode,
  GraphRelationshipEdge,
  KnowledgeConflict,
  KnowledgeGraphDataset,
} from '../../types/graph.ts';
import type {
  KnowledgeRelationship,
  KnowledgeTopic,
  WikidataEnrichmentResult,
} from '../../types/knowledge.ts';
import {
  DEFAULT_GRAPH_LIMITS,
  mergeRelationshipsIntoGraph,
  type GraphSizeLimits,
} from './graphAdapter.ts';
import { buildRelationshipEdgeId } from './graphIdentity.ts';
import type { LoreResolvedBundle } from './localLoreProvider.ts';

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

  // Detect conflicting claims without silently overwriting either source
  if (
    loreBundle &&
    wikidataEnrichment?.entity.description &&
    loreBundle.entity.description.toLowerCase() !==
      wikidataEnrichment.entity.description.toLowerCase()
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
