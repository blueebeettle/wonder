import type {
  GraphConceptNode,
  GraphRelationshipEdge,
  KnowledgeGraphDataset,
} from '../../types/graph';
import type {
  KnowledgeRelationship,
  KnowledgeTopic,
  WikidataEnrichmentResult,
} from '../../types/knowledge';
import {
  buildRelationshipEdgeId,
  getVerifiedWikidataId,
  resolveCanonicalNodeId,
} from './graphIdentity.ts';

export interface GraphSizeLimits {
  initialConnected: number;
  perExpansion: number;
  softWarningNodes: number;
  hardMaxNodes: number;
}

export const DEFAULT_GRAPH_LIMITS: GraphSizeLimits = {
  initialConnected: 8,
  perExpansion: 5,
  softWarningNodes: 30,
  hardMaxNodes: 60,
};

export interface GraphMergeResult {
  nodes: GraphConceptNode[];
  edges: GraphRelationshipEdge[];
  addedNodeCount: number;
  addedEdgeCount: number;
  hitHardLimit: boolean;
  softWarningReached: boolean;
  exhausted: boolean;
}

export function buildCentralTopicNode(
  topic: KnowledgeTopic,
  enrichment?: WikidataEnrichmentResult | null
): GraphConceptNode {
  const canonicalId = resolveCanonicalNodeId({
    wikidataId: enrichment?.entity.id ?? topic.wikidataId,
    topicId: topic.id,
    provenance: topic.provenance,
  });

  const wikipediaSource = topic.sources.find((s) => s.provider === 'wikipedia');
  const primarySource = wikipediaSource ?? topic.sources[0];

  return {
    id: canonicalId,
    title: topic.title,
    category: topic.isDisambiguation
      ? 'Disambiguation'
      : enrichment?.classificationLabel || topic.category || 'Retrieved Topic',
    summary: topic.summary,
    mode: enrichment?.contentMode ?? topic.mode,
    classification: enrichment?.classification ?? topic.classification,
    provenance: topic.provenance,
    wikidataId: enrichment?.entity.id ?? topic.wikidataId,
    source: primarySource,
    summarySource: primarySource,
    entitySource: enrichment?.entity.source,
    isCentral: true,
  };
}

export function buildInitialDynamicGraphDataset(
  topic: KnowledgeTopic,
  enrichment?: WikidataEnrichmentResult | null,
  limits: GraphSizeLimits = DEFAULT_GRAPH_LIMITS
): KnowledgeGraphDataset {
  const centralNode = buildCentralTopicNode(topic, enrichment);

  if (!enrichment || enrichment.relationships.length === 0) {
    return {
      rootTopicId: centralNode.id,
      mode: centralNode.mode,
      initialNodes: [centralNode],
      initialEdges: [],
      expansions: {},
    };
  }

  const merged = mergeRelationshipsIntoGraph({
    currentNodes: [centralNode],
    currentEdges: [],
    sourceNodeId: centralNode.id,
    relationships: enrichment.relationships,
    maxNewNodes: limits.initialConnected,
    limits,
  });

  return {
    rootTopicId: centralNode.id,
    mode: centralNode.mode,
    initialNodes: merged.nodes,
    initialEdges: merged.edges,
    expansions: {},
  };
}

export function mergeRelationshipsIntoGraph(params: {
  currentNodes: GraphConceptNode[];
  currentEdges: GraphRelationshipEdge[];
  sourceNodeId: string;
  relationships: KnowledgeRelationship[];
  maxNewNodes?: number;
  limits?: GraphSizeLimits;
}): GraphMergeResult {
  const limits = params.limits ?? DEFAULT_GRAPH_LIMITS;
  const maxNewNodes = params.maxNewNodes ?? limits.perExpansion;

  const existingNodeIds = new Set(params.currentNodes.map((n) => n.id));
  const existingEdgeIds = new Set(params.currentEdges.map((e) => e.id));
  const wikidataToNodeId = new Map<string, string>();
  for (const n of params.currentNodes) {
    const qid = getVerifiedWikidataId(n.id, n.wikidataId);
    if (qid && !wikidataToNodeId.has(qid)) {
      wikidataToNodeId.set(qid, n.id);
    }
  }

  const nextNodes = [...params.currentNodes];
  const nextEdges = [...params.currentEdges];

  let addedNodeCount = 0;
  let addedEdgeCount = 0;
  let hitHardLimit = nextNodes.length >= limits.hardMaxNodes;

  for (const rel of params.relationships) {
    const resolvedTargetId = wikidataToNodeId.get(rel.targetId) ?? rel.targetId;
    if (resolvedTargetId === params.sourceNodeId) continue;
    if (!rel.targetLabel || !rel.label) continue;

    const edgeId = buildRelationshipEdgeId({
      sourceId: params.sourceNodeId,
      propertyId: rel.propertyId,
      targetId: resolvedTargetId,
    });

    const nodeAlreadyExists = existingNodeIds.has(resolvedTargetId);

    if (!nodeAlreadyExists) {
      if (addedNodeCount >= maxNewNodes) continue;
      if (nextNodes.length >= limits.hardMaxNodes) {
        hitHardLimit = true;
        break;
      }

      const entitySource = {
        id: `wikidata:${rel.targetId}`,
        provider: 'wikidata' as const,
        title: rel.targetLabel,
        url: `https://www.wikidata.org/wiki/${encodeURIComponent(rel.targetId)}`,
        retrievedAt: rel.provenance.retrievedAt,
        license: 'CC0 1.0',
        licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      };

      const newNode: GraphConceptNode = {
        id: resolvedTargetId,
        title: rel.targetLabel,
        category: rel.label,
        summary:
          rel.targetDescription ??
          `${rel.targetLabel} (${rel.targetId}) — connected via "${rel.label}".`,
        // Never infer definitive content classification solely from the connecting property
        mode: 'unknown',
        classification: 'unknown',
        provenance: 'wikidata',
        wikidataId: rel.targetId,
        source: entitySource,
        entitySource,
        spoilerStatus: 'unknown',
      };

      nextNodes.push(newNode);
      existingNodeIds.add(resolvedTargetId);
      wikidataToNodeId.set(rel.targetId, resolvedTargetId);
      addedNodeCount += 1;
    }

    if (!existingEdgeIds.has(edgeId)) {
      const newEdge: GraphRelationshipEdge = {
        id: edgeId,
        source: params.sourceNodeId,
        target: resolvedTargetId,
        label: rel.label,
        propertyId: rel.propertyId,
        statementId: rel.statementId,
        additionalStatementIds: rel.additionalStatementIds,
        rank: rel.rank,
        qualifiers: rel.qualifiers,
        references: rel.references,
        provenance: rel.provenance,
        spoilerStatus: 'unknown',
      };
      nextEdges.push(newEdge);
      existingEdgeIds.add(edgeId);
      addedEdgeCount += 1;
    }
  }

  return {
    nodes: nextNodes,
    edges: nextEdges,
    addedNodeCount,
    addedEdgeCount,
    hitHardLimit,
    softWarningReached: nextNodes.length >= limits.softWarningNodes,
    exhausted: addedNodeCount === 0 && addedEdgeCount === 0 && !hitHardLimit,
  };
}
