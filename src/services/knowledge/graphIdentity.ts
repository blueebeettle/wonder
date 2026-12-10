import type { ContentProvenance } from '../../types/knowledge';

/**
 * Explicit, verified aliases between curated offline topic IDs and canonical Wikidata Q-IDs.
 * Never merge entities solely by matching title strings.
 */
export const CURATED_TO_WIKIDATA_ALIAS: Record<string, string> = {
  'black-holes': 'Q589',
  'ancient-egypt': 'Q11768',
  'artificial-intelligence': 'Q11660',
  'the-ocean': 'Q9430',
  'one-piece': 'Q28667972',
  'greek-mythology': 'Q34726',
};

export function resolveCanonicalNodeId(params: {
  wikidataId?: string;
  topicId: string;
  provenance: ContentProvenance;
}): string {
  if (params.provenance === 'curated-local') {
    return params.topicId;
  }
  if (params.wikidataId && /^Q[1-9]\d*$/.test(params.wikidataId)) {
    return params.wikidataId;
  }
  return params.topicId;
}

export function buildRelationshipEdgeId(params: {
  sourceId: string;
  propertyId: string;
  targetId: string;
}): string {
  return `edge:${params.sourceId}:${params.propertyId}:${params.targetId}`;
}
