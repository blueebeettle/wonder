import type { WikidataEnrichmentResult } from '../../types/knowledge';
import { classifyWikidataEntity } from './classificationEngine';
import { extractRelationships } from './relationshipExtractor';
import { wikidataProvider } from './wikidataProvider';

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

  return {
    entity,
    classification: classificationOutput.classification,
    contentMode: classificationOutput.contentMode,
    classificationLabel: classificationOutput.classificationLabel,
    classificationNote: classificationOutput.classificationNote,
    relationships,
    partial,
  };
}
