import type {
  GraphConceptNode,
  GraphRelationshipEdge,
  KnowledgeGraphDataset,
} from '../../types/graph';
import type {
  KnowledgeTopic,
  WikidataEnrichmentResult,
} from '../../types/knowledge';
import {
  buildInitialDynamicGraphDataset,
  DEFAULT_GRAPH_LIMITS,
  type GraphSizeLimits,
  mergeRelationshipsIntoGraph,
} from './graphAdapter.ts';
import {
  buildEdgeClaimKey,
  buildRelationshipEdgeId,
  getVerifiedWikidataId,
} from './graphIdentity.ts';
import {
  mergeLoreAndWikimediaKnowledge,
  mergeLoreSpoilerReviewIntoNode,
  mergeSpoilerStatus,
  preserveReviewedSummary,
} from './knowledgeMerger.ts';
import type { LoreResolvedBundle } from './localLoreProvider.ts';

/**
 * Builds the active KnowledgeGraphDataset for any Explore entry point
 * (curated topic, lore pack entity, or live Wikipedia/Wikidata topic),
 * unifying them under the same dynamic graph engine.
 */
export function buildUnifiedTopicDataset(params: {
  curatedDataset?: KnowledgeGraphDataset | null;
  loreBundle?: LoreResolvedBundle | null;
  wikiTopic?: KnowledgeTopic | null;
  wikidataEnrichment?: WikidataEnrichmentResult | null;
  limits?: GraphSizeLimits;
}): KnowledgeGraphDataset {
  const {
    curatedDataset,
    loreBundle,
    wikiTopic,
    wikidataEnrichment,
    limits = DEFAULT_GRAPH_LIMITS,
  } = params;

  if (curatedDataset) {
    let workingNodes = curatedDataset.initialNodes.map((node) => {
      if (!node.isCentral) return node;
      const verifiedQid =
        wikidataEnrichment?.entity.id ??
        wikiTopic?.wikidataId ??
        getVerifiedWikidataId(node.id, node.wikidataId) ??
        undefined;
      const wikipediaSource =
        wikiTopic?.sources.find((s) => s.provider === 'wikipedia') ??
        wikiTopic?.sources[0];

      return {
        ...node,
        // Live Wikipedia text replaces the curated summary but was never spoiler-reviewed: keep the
        // reviewed wording so Cautious mode can keep showing something verified.
        reviewedSummary: preserveReviewedSummary(node),
        summary: wikiTopic?.summary ?? node.summary,
        summarySource: wikipediaSource ?? node.summarySource,
        entitySource: wikidataEnrichment?.entity.source ?? node.entitySource,
        source: wikipediaSource ?? wikidataEnrichment?.entity.source ?? node.source,
        wikidataId: verifiedQid,
        classification: wikidataEnrichment?.classification ?? node.classification,
        mode: wikidataEnrichment?.contentMode ?? node.mode,
      };
    });

    let workingEdges = [...curatedDataset.initialEdges];

    if (wikidataEnrichment && wikidataEnrichment.relationships.length > 0) {
      const merged = mergeRelationshipsIntoGraph({
        currentNodes: workingNodes,
        currentEdges: workingEdges,
        sourceNodeId: curatedDataset.rootTopicId,
        relationships: wikidataEnrichment.relationships,
        maxNewNodes: limits.initialConnected,
        limits,
      });
      workingNodes = merged.nodes;
      workingEdges = merged.edges;
    }

    if (loreBundle) {
      const mergedLore = mergeLoreAndWikimediaKnowledge({
        loreBundle,
        wikiTopic,
        wikidataEnrichment,
        limits,
      });
      const existingIds = new Set(workingNodes.map((n) => n.id));
      const wikidataToId = new Map<string, string>();
      const loreEntityToId = new Map<string, string>();
      for (const n of workingNodes) {
        const qid = getVerifiedWikidataId(n.id, n.wikidataId);
        if (qid) wikidataToId.set(qid, n.id);
        if (n.loreEntityId) loreEntityToId.set(n.loreEntityId, n.id);
      }

      for (const ln of mergedLore.dataset.initialNodes) {
        if (ln.isCentral) continue;
        const rawLocalId = ln.loreEntityId?.split(':').pop();
        const mappedId =
          (ln.wikidataId ? wikidataToId.get(ln.wikidataId) : undefined) ??
          (ln.loreEntityId ? loreEntityToId.get(ln.loreEntityId) : undefined) ??
          (rawLocalId && existingIds.has(rawLocalId) ? rawLocalId : undefined) ??
          ln.id;
        if (!existingIds.has(mappedId)) {
          workingNodes.push(ln);
          existingIds.add(mappedId);
          if (ln.wikidataId) wikidataToId.set(ln.wikidataId, ln.id);
          if (ln.loreEntityId) loreEntityToId.set(ln.loreEntityId, ln.id);
        } else {
          // Already present (e.g. as a Wikidata node): still honour the lore pack's spoiler review.
          workingNodes = workingNodes.map((n) =>
            n.id === mappedId ? mergeLoreSpoilerReviewIntoNode(n, ln) : n
          );
        }
      }

      const existingEdgeIds = new Set(workingEdges.map((e) => e.id));
      // The Wikidata statements were already merged above under the curated root id, while the lore merge
      // re-derived the same statements under the Wikidata root id (a different edge id for the identical
      // claim). Remapped edges are therefore also compared by claim identity, not only by id.
      const existingClaimKeys = new Set(workingEdges.map((e) => buildEdgeClaimKey(e)));
      for (const le of mergedLore.dataset.initialEdges) {
        const mappedSource =
          le.source === mergedLore.dataset.rootTopicId
            ? curatedDataset.rootTopicId
            : le.source;
        const targetNode = mergedLore.dataset.initialNodes.find(
          (n) => n.id === le.target
        );
        const mappedTarget =
          (targetNode?.wikidataId
            ? wikidataToId.get(targetNode.wikidataId)
            : undefined) ?? le.target;
        if (mappedSource === mappedTarget) continue;
        const remappedEdge: GraphRelationshipEdge = {
          ...le,
          source: mappedSource,
          target: mappedTarget,
        };
        const claimKey = buildEdgeClaimKey(remappedEdge);
        if (
          !existingEdgeIds.has(remappedEdge.id) &&
          !existingClaimKeys.has(claimKey)
        ) {
          workingEdges.push(remappedEdge);
          existingEdgeIds.add(remappedEdge.id);
          existingClaimKeys.add(claimKey);
        }
      }
    }

    return {
      ...curatedDataset,
      mode: wikidataEnrichment?.contentMode ?? curatedDataset.mode,
      initialNodes: workingNodes,
      initialEdges: workingEdges,
    };
  }

  if (loreBundle) {
    return mergeLoreAndWikimediaKnowledge({
      loreBundle,
      wikiTopic,
      wikidataEnrichment,
      limits,
    }).dataset;
  }

  if (wikiTopic) {
    return buildInitialDynamicGraphDataset(
      wikiTopic,
      wikidataEnrichment ?? null,
      limits
    );
  }

  throw new Error('At least one topic source is required to build a dataset.');
}

/**
 * Merges incoming asynchronous root enrichment into the live workspace state
 * without resetting user selection, dragged node coordinates, or expanded branches.
 */
export function mergeDatasetEnrichmentIntoWorkspaceState(params: {
  currentNodes: GraphConceptNode[];
  currentEdges: GraphRelationshipEdge[];
  incomingDataset: KnowledgeGraphDataset;
}): {
  nodes: GraphConceptNode[];
  edges: GraphRelationshipEdge[];
} {
  const { currentNodes, currentEdges, incomingDataset } = params;
  const incomingNodeMap = new Map(
    incomingDataset.initialNodes.map((n) => [n.id, n])
  );

  const nextNodes = currentNodes.map((existing) => {
    const incoming = incomingNodeMap.get(existing.id);
    if (!incoming) return existing;
    return {
      ...existing,
      summary: incoming.summary || existing.summary,
      summarySource: incoming.summarySource ?? existing.summarySource,
      entitySource: incoming.entitySource ?? existing.entitySource,
      source: incoming.source ?? existing.source,
      wikidataId: incoming.wikidataId ?? existing.wikidataId,
      classification:
        incoming.classification && incoming.classification !== 'unknown'
          ? incoming.classification
          : existing.classification,
      mode: incoming.mode !== 'unknown' ? incoming.mode : existing.mode,
      // Spoiler review data may arrive with the async enrichment: merge, never downgrade.
      spoilerStatus: mergeSpoilerStatus(
        existing.spoilerStatus,
        incoming.spoilerStatus
      ),
      reviewedSummary: existing.reviewedSummary ?? incoming.reviewedSummary,
      spoilerReviewNote: existing.spoilerReviewNote ?? incoming.spoilerReviewNote,
    };
  });

  const existingIds = new Set(nextNodes.map((n) => n.id));
  for (const node of incomingDataset.initialNodes) {
    if (!existingIds.has(node.id)) {
      nextNodes.push(node);
      existingIds.add(node.id);
    }
  }

  const nextEdges = [...currentEdges];
  const existingEdgeIds = new Set(nextEdges.map((e) => e.id));
  const existingClaimKeys = new Set(nextEdges.map((e) => buildEdgeClaimKey(e)));
  for (const edge of incomingDataset.initialEdges) {
    const claimKey = buildEdgeClaimKey(edge);
    if (!existingEdgeIds.has(edge.id) && !existingClaimKeys.has(claimKey)) {
      nextEdges.push(edge);
      existingEdgeIds.add(edge.id);
      existingClaimKeys.add(claimKey);
    }
  }

  return { nodes: nextNodes, edges: nextEdges };
}

/**
 * Atomically merges static curated expansions, local lore bundle relationships,
 * and Wikidata enrichment onto the latest graph state (safe under concurrent expansions).
 */
export function applyAsyncExpansionResult(params: {
  currentNodes: GraphConceptNode[];
  currentEdges: GraphRelationshipEdge[];
  sourceNodeId: string;
  staticExpansion?: KnowledgeGraphDataset['expansions'][string] | null;
  loreBundle?: LoreResolvedBundle | null;
  wikidataEnrichment?: WikidataEnrichmentResult | null;
  limits?: GraphSizeLimits;
}): {
  nodes: GraphConceptNode[];
  edges: GraphRelationshipEdge[];
  addedCount: number;
} {
  const {
    currentNodes,
    currentEdges,
    sourceNodeId,
    staticExpansion,
    loreBundle,
    wikidataEnrichment,
    limits = DEFAULT_GRAPH_LIMITS,
  } = params;

  let workingNodes = [...currentNodes];
  let workingEdges = [...currentEdges];
  const existingIds = new Set(workingNodes.map((n) => n.id));
  const existingEdgeIds = new Set(workingEdges.map((e) => e.id));
  let totalAdded = 0;

  // 1. Curated static expansion (if defined for this node)
  if (staticExpansion) {
    for (const node of staticExpansion.nodes) {
      if (!existingIds.has(node.id)) {
        workingNodes.push(node);
        existingIds.add(node.id);
        totalAdded += 1;
      }
    }
    for (const edge of staticExpansion.edges) {
      if (!existingEdgeIds.has(edge.id)) {
        workingEdges.push(edge);
        existingEdgeIds.add(edge.id);
        totalAdded += 1;
      }
    }
  }

  // 2. Local lore pack expansion (preserving spoilerStatus)
  if (loreBundle) {
    const wikidataToNodeId = new Map<string, string>();
    const loreEntityToNodeId = new Map<string, string>();
    for (const n of workingNodes) {
      const qid = getVerifiedWikidataId(n.id, n.wikidataId);
      if (qid && !wikidataToNodeId.has(qid)) {
        wikidataToNodeId.set(qid, n.id);
      }
      if (n.loreEntityId && !loreEntityToNodeId.has(n.loreEntityId)) {
        loreEntityToNodeId.set(n.loreEntityId, n.id);
      }
    }

    for (const item of loreBundle.relationships) {
      if (totalAdded >= limits.perExpansion) break;
      const fullLoreId = `lore:${loreBundle.pack.metadata.packId}:${item.targetEntity.id}`;
      const targetId =
        (item.targetEntity.wikidataId
          ? wikidataToNodeId.get(item.targetEntity.wikidataId)
          : undefined) ??
        loreEntityToNodeId.get(fullLoreId) ??
        (existingIds.has(item.targetEntity.id) ? item.targetEntity.id : undefined) ??
        item.targetEntity.wikidataId ??
        fullLoreId;

      if (targetId === sourceNodeId) continue;

      if (!existingIds.has(targetId)) {
        if (workingNodes.length >= limits.hardMaxNodes) break;
        workingNodes.push({
          id: targetId,
          title: item.targetEntity.name,
          category: item.targetEntity.category,
          summary: item.targetEntity.description,
          mode:
            item.targetEntity.category === 'Creative Work'
              ? 'real-world'
              : 'fictional',
          fictionalCategory: item.targetEntity.category,
          canonStatus: item.targetEntity.canonStatus,
          continuity: item.targetEntity.continuity,
          universeName: loreBundle.universe.name,
          provenance: 'lore-pack',
          spoilerStatus: item.targetEntity.spoilerMetadata.status,
          ...(item.targetEntity.spoilerMetadata.status === 'reviewed-safe'
            ? {
                reviewedSummary: item.targetEntity.description,
                spoilerReviewNote: item.targetEntity.spoilerMetadata.scopeNote,
              }
            : {}),
          wikidataId: item.targetEntity.wikidataId,
          loreEntityId: `lore:${loreBundle.pack.metadata.packId}:${item.targetEntity.id}`,
          source: item.relationship.provenance,
          loreSource: item.relationship.provenance,
        });
        existingIds.add(targetId);
        if (item.targetEntity.wikidataId) {
          wikidataToNodeId.set(item.targetEntity.wikidataId, targetId);
        }
        totalAdded += 1;
      } else {
        workingNodes = workingNodes.map((n) =>
          n.id === targetId
            ? mergeLoreSpoilerReviewIntoNode(n, {
                spoilerStatus: item.targetEntity.spoilerMetadata.status,
                reviewedSummary:
                  item.targetEntity.spoilerMetadata.status === 'reviewed-safe'
                    ? item.targetEntity.description
                    : undefined,
                spoilerReviewNote:
                  item.targetEntity.spoilerMetadata.status === 'reviewed-safe'
                    ? item.targetEntity.spoilerMetadata.scopeNote
                    : undefined,
              })
            : n
        );
      }

      const edgeId = buildRelationshipEdgeId({
        sourceId: sourceNodeId,
        propertyId: item.relationship.propertyId,
        targetId,
        continuity: item.continuity,
      });
      if (!existingEdgeIds.has(edgeId)) {
        workingEdges.push({
          id: edgeId,
          source: sourceNodeId,
          target: targetId,
          label: item.relationship.label,
          propertyId: item.relationship.propertyId,
          perspective: item.perspective,
          continuity: item.continuity,
          statementId: item.relationship.statementId,
          qualifiers: item.relationship.qualifiers,
          provenance: item.relationship.provenance,
          spoilerStatus: item.spoilerStatus,
        });
        existingEdgeIds.add(edgeId);
        totalAdded += 1;
      }
    }
  }

  // 3. Wikidata enrichment expansion
  if (wikidataEnrichment) {
    const remainingBudget = Math.max(0, limits.perExpansion - totalAdded);
    const merged = mergeRelationshipsIntoGraph({
      currentNodes: workingNodes,
      currentEdges: workingEdges,
      sourceNodeId,
      relationships: wikidataEnrichment.relationships,
      maxNewNodes: remainingBudget,
      limits,
    });

    workingNodes = merged.nodes.map((n) =>
      n.id === sourceNodeId
        ? {
            ...n,
            wikidataId: wikidataEnrichment.entity.id,
            entitySource: wikidataEnrichment.entity.source,
            mode:
              wikidataEnrichment.contentMode !== 'unknown'
                ? wikidataEnrichment.contentMode
                : n.mode,
            classification:
              wikidataEnrichment.classification !== 'unknown'
                ? wikidataEnrichment.classification
                : n.classification,
            category:
              n.loreSource || n.provenance === 'curated-local'
                ? n.category
                : wikidataEnrichment.classificationLabel,
            spoilerStatus: mergeSpoilerStatus(n.spoilerStatus, 'unknown'),
          }
        : n
    );
    workingEdges = merged.edges;
    totalAdded += merged.addedNodeCount + merged.addedEdgeCount;
  }

  return {
    nodes: workingNodes,
    edges: workingEdges,
    addedCount: totalAdded,
  };
}
