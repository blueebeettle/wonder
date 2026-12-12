import type {
  KnowledgeDelivery,
  KnowledgeIncompleteReason,
  WikidataEnrichmentResult,
} from '../../types/knowledge.ts';
import { classifyWikidataEntity } from './classificationEngine.ts';
import {
  createFreshnessTrace,
  observeFreshKnowledge,
  observeStaleKnowledge,
} from './knowledgeFreshness.ts';
import { WIKIDATA_ENTITY_TTL_MS } from './providerCache.ts';
import { extractRelationshipsDetailed } from './relationshipExtractor.ts';
import { resolveFictionalUniverseAndMetadata } from './universeResolver.ts';
import { wikidataProvider } from './wikidataProvider.ts';

/**
 * A built result, remembered only until the earliest moment any knowledge it was built from (the entity, the type
 * hierarchy, relationship and universe labels) would itself stop being fresh — so this memo never outlives the
 * saved records behind it.
 */
interface RememberedEnrichment {
  result: WikidataEnrichmentResult;
  /** Epoch ms. */
  freshUntil: number;
}
const enrichmentCache = new Map<string, RememberedEnrichment>();
const MAX_ENRICHMENT_CACHE = 80;
/** Bumped by `clearWikidataEnrichmentCache()` so an enrichment that began before a clear is not remembered. */
let enrichmentCacheGeneration = 0;

/** Forgets every enrichment held in memory (part of clearing saved knowledge). */
export function clearWikidataEnrichmentCache(): void {
  enrichmentCache.clear();
  enrichmentCacheGeneration += 1;
}

/** The result with its delivery (and its entity's) replaced — delivery describes one hand-over, not the data. */
function withResultDelivery(
  result: WikidataEnrichmentResult,
  delivery: KnowledgeDelivery | undefined
): WikidataEnrichmentResult {
  const { delivery: _own, entity, ...rest } = result;
  const { delivery: _entityOwn, ...entityRest } = entity;
  void _own;
  void _entityOwn;
  return delivery
    ? { ...rest, entity: { ...entityRest, delivery }, delivery }
    : { ...rest, entity: entityRest };
}

export async function enrichTopicWithWikidata(
  wikidataId: string,
  signal?: AbortSignal
): Promise<WikidataEnrichmentResult> {
  const remembered = enrichmentCache.get(wikidataId);
  if (remembered) {
    if (Date.now() < remembered.freshUntil) {
      // Remembered for this session, so it was not retrieved just now — whatever it was when first built.
      return withResultDelivery(remembered.result, {
        origin: 'cache',
        retrievedAt: remembered.result.entity.retrievedAt,
      });
    }
    enrichmentCache.delete(wikidataId);
  }

  const generation = enrichmentCacheGeneration;
  const entity = await wikidataProvider.getEntity(wikidataId, signal);

  // Everything this result is built from reports into one trace: how long the fresh parts stay fresh, and
  // whether any part came from an expired saved copy.
  const trace = createFreshnessTrace();
  const entityRetrievedAt = Date.parse(entity.retrievedAt);
  if (entity.delivery?.origin === 'stale-cache') {
    observeStaleKnowledge(trace, Number.isFinite(entityRetrievedAt) ? entityRetrievedAt : 0);
  } else {
    observeFreshKnowledge(
      trace,
      Number.isFinite(entityRetrievedAt)
        ? entityRetrievedAt + WIKIDATA_ENTITY_TTL_MS
        : Date.now() // an unreadable date: never remember it
    );
  }

  const classificationOutput = await classifyWikidataEntity(entity, signal, trace);

  const incompleteReasons: KnowledgeIncompleteReason[] = [];
  if (classificationOutput.incomplete) incompleteReasons.push('classification');

  let relationships = [] as WikidataEnrichmentResult['relationships'];

  try {
    const extraction = await extractRelationshipsDetailed(
      entity,
      classificationOutput.classification,
      signal,
      { limit: 20, trace }
    );
    relationships = extraction.relationships;
    if (extraction.incomplete) incompleteReasons.push('relationship-labels');
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    incompleteReasons.push('relationships');
  }

  let fictionalMeta: WikidataEnrichmentResult['fictionalMeta'];
  let universe: WikidataEnrichmentResult['universe'];

  try {
    const resolved = await resolveFictionalUniverseAndMetadata({
      entity,
      classification: classificationOutput.classification,
      relationships,
      signal,
      trace,
    });
    fictionalMeta = resolved.fictionalMeta;
    universe = resolved.universe;
    if (resolved.incomplete) incompleteReasons.push('universe');
  } catch {
    // Non-fatal: keep classification and relationships intact — but do not imply nothing was missing.
    incompleteReasons.push('universe');
  }

  const partial = incompleteReasons.length > 0;
  // Any expired saved copy among the parts (entity, types, labels) makes the whole result "from a saved copy":
  // it is dated by the oldest of them, never presented as freshly retrieved.
  const stale = trace.staleSince !== null;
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
    ...(partial ? { incompleteReasons } : {}),
    delivery:
      stale && trace.staleSince !== null
        ? {
            origin: 'stale-cache',
            retrievedAt: new Date(trace.staleSince).toISOString(),
          }
        : (entity.delivery ?? {
            origin: 'live',
            retrievedAt: entity.retrievedAt,
          }),
  };

  // Only a complete result built entirely from fresh knowledge is remembered, and only until the earliest of
  // that knowledge expires: remembering a partial or expired one would keep showing it after the provider is
  // reachable again. The remembered copy carries no delivery of its own.
  if (
    !partial &&
    !stale &&
    trace.freshUntil !== null &&
    trace.freshUntil > Date.now() &&
    generation === enrichmentCacheGeneration
  ) {
    if (enrichmentCache.size >= MAX_ENRICHMENT_CACHE) {
      const oldest = enrichmentCache.keys().next().value;
      if (oldest) enrichmentCache.delete(oldest);
    }
    enrichmentCache.set(wikidataId, {
      result: withResultDelivery(result, undefined),
      freshUntil: trace.freshUntil,
    });
  }

  return result;
}
