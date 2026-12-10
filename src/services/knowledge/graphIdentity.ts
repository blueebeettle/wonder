import type { ContentProvenance } from '../../types/knowledge';

/**
 * Explicit, verified aliases between curated offline topic IDs and canonical Wikidata Q-IDs.
 * Never merge entities solely by matching title strings.
 */
export const CURATED_TO_WIKIDATA_ALIAS: Record<string, string> = {
  // Core curated root topics
  'black-holes': 'Q589',
  'ancient-egypt': 'Q11768',
  'artificial-intelligence': 'Q11660',
  'the-ocean': 'Q9430',
  'one-piece': 'Q28667972',
  'greek-mythology': 'Q34726',
  // Verified curated connected concepts
  turing: 'Q7251',
  attention: 'Q85810444',
  'event-horizon': 'Q181741',
  singularity: 'Q201721',
  'accretion-disk': 'Q237604',
  'general-relativity': 'Q11452',
  'hawking-radiation': 'Q497396',
  hawking: 'Q497396',
  'neutron-stars': 'Q4202',
  'gravitational-waves': 'Q190035',
  rosetta: 'Q48584',
  giza: 'Q37200',
  mariana: 'Q510',
  hydrothermal: 'Q867648',
  odyssey: 'Q35160',
  labyrinth: 'Q48963',
};

export function isValidWikidataId(value?: string | null): value is string {
  return Boolean(value && /^Q[1-9]\d*$/.test(value));
}

export function getVerifiedWikidataId(
  nodeId: string,
  explicitWikidataId?: string | null
): string | null {
  if (isValidWikidataId(explicitWikidataId)) return explicitWikidataId;
  if (isValidWikidataId(nodeId)) return nodeId;
  const alias = CURATED_TO_WIKIDATA_ALIAS[nodeId];
  return isValidWikidataId(alias) ? alias : null;
}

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

/**
 * Identity of a single claim irrespective of which pipeline produced it or which alias of the root it was
 * built under: same direction (source → target), same property, same continuity. Two edges with the same
 * claim key state the identical fact, so only one needs to be kept.
 */
export function buildEdgeClaimKey(edge: {
  source: string;
  target: string;
  propertyId?: string;
  label: string;
  continuity?: string;
}): string {
  const property = edge.propertyId ?? `label:${edge.label.trim().toLowerCase()}`;
  const continuity = edge.continuity?.trim().toLowerCase().replace(/\s+/g, '-') ?? '';
  return `${edge.source}|${property}|${edge.target}|${continuity}`;
}

export function buildRelationshipEdgeId(params: {
  sourceId: string;
  propertyId: string;
  targetId: string;
  continuity?: string;
}): string {
  const continuitySuffix = params.continuity
    ? `:${params.continuity.trim().toLowerCase().replace(/\s+/g, '-')}`
    : '';
  return `edge:${params.sourceId}:${params.propertyId}:${params.targetId}${continuitySuffix}`;
}
