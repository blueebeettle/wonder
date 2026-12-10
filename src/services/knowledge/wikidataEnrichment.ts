import type { WikidataEnrichmentResult } from '../../types/knowledge.ts';
import { classifyWikidataEntity } from './classificationEngine.ts';
import { extractRelationships } from './relationshipExtractor.ts';
import { resolveFictionalUniverseAndMetadata } from './universeResolver.ts';
import { wikidataProvider } from './wikidataProvider.ts';

const enrichmentCache = new Map<string, WikidataEnrichmentResult>();
const MAX_ENRICHMENT_CACHE = 80;

export async function enrichTopicWithWikidata(
  wikidataId: string,
  signal?: AbortSignal
): Promise<WikidataEnrichmentResult> {
  const cached = enrichmentCache.get(wikidataId);
  if (cached) {
    return cached;
  }

  const entity = await wikidataProvider.getEntity(wikidataId, signal);
  const classificationOutput = await classifyWikidataEntity(entity, signal);

  let relationships = [] as WikidataEnrichmentResult['relationships'];
  let partial = false;

  try {
    relationships = await extractRelationships(
      entity,
      classificationOutput.classification,
      signal,
      { limit: 20 }
    );
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    partial = true;
  }

  let fictionalMeta: WikidataEnrichmentResult['fictionalMeta'];
  let universe: WikidataEnrichmentResult['universe'];

  try {
    const resolved = await resolveFictionalUniverseAndMetadata({
      entity,
      classification: classificationOutput.classification,
      relationships,
      signal,
    });
    fictionalMeta = resolved.fictionalMeta;
    universe = resolved.universe;
  } catch {
    // Non-fatal: keep classification and relationships intact
  }

  const result: WikidataEnrichmentResult = {
    entity,
    classification: classificationOutput.classification,
    contentMode: classificationOutput.contentMode,
    classificationLabel: classificationOutput.classificationLabel,
    classificationNote: classificationOutput.classificationNote,
    relationships,
    fictionalMeta,
    universe,
    partial,
  };

  if (!partial) {
    if (enrichmentCache.size >= MAX_ENRICHMENT_CACHE) {
      const oldest = enrichmentCache.keys().next().value;
      if (oldest) enrichmentCache.delete(oldest);
    }
    enrichmentCache.set(wikidataId, result);
  }

  return result;
}
