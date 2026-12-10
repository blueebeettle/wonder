import type { WikidataEnrichmentResult } from '../../types/knowledge.ts';
import { classifyWikidataEntity } from './classificationEngine.ts';
import { extractRelationships } from './relationshipExtractor.ts';
import { resolveFictionalUniverseAndMetadata } from './universeResolver.ts';
import { wikidataProvider } from './wikidataProvider.ts';

export async function enrichTopicWithWikidata(
  wikidataId: string,
  signal?: AbortSignal
): Promise<WikidataEnrichmentResult> {
  const entity = await wikidataProvider.getEntity(wikidataId, signal);
  const classificationOutput = await classifyWikidataEntity(entity, signal);

  let relationships = [] as WikidataEnrichmentResult['relationships'];
  let partial = false;

  try {
    relationships = await extractRelationships(
      entity,
      classificationOutput.classification,
      signal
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

  return {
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
}
