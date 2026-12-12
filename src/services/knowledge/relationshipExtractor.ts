import type {
  EntityClassification,
  KnowledgeEntity,
  KnowledgeQualifier,
  KnowledgeRelationship,
  KnowledgeStatement,
} from '../../types/knowledge';
import type { FreshnessTrace } from './knowledgeFreshness.ts';
import { wikidataProvider } from './wikidataProvider.ts';

const BASE_PROPERTY_PRIORITIES: Record<string, number> = {
  P31: 72, // instance of
  P279: 74, // subclass of
  P361: 78, // part of
  P527: 76, // has part
  P101: 88, // field of work
  P106: 82, // occupation
  P50: 90, // author
  P170: 90, // creator
  P69: 75, // educated at
  P1441: 92, // present in work
  P1080: 95, // from fictional universe
  P737: 86, // influenced by
  P17: 70, // country
  P921: 84, // main subject
  P27: 68, // country of citizenship
  P136: 80, // genre
  P495: 70, // country of origin
  P138: 72, // named after
  P61: 85, // discoverer or inventor
  P112: 78, // founded by
  P800: 84, // notable work
  P463: 82, // member of
  P840: 84, // narrative location
  P674: 86, // characters
  P179: 84, // part of the series
  P144: 82, // based on
  P1074: 76, // fictional analog of
  P22: 74, // father
  P25: 74, // mother
  P26: 74, // spouse
  P40: 72, // child
  P3373: 72, // sibling
};

const FICTIONAL_PROPERTY_BOOST: Record<string, number> = {
  P1080: 16,
  P1441: 16,
  P463: 14,
  P840: 14,
  P170: 12,
  P50: 12,
  P136: 10,
  P106: 8,
  P22: 8,
  P25: 8,
  P26: 8,
  P1074: 8,
};

const WORK_PROPERTY_BOOST: Record<string, number> = {
  P50: 15,
  P170: 15,
  P674: 14,
  P840: 14,
  P179: 12,
  P136: 12,
  P921: 10,
  P144: 10,
  P495: 8,
};

const NOISE_TARGET_QIDS = new Set([
  'Q4167410', // Wikimedia disambiguation page
  'Q13406463', // Wikimedia list article
  'Q11266439', // Wikimedia template
  'Q4167836', // Wikimedia category
  'Q14204246', // Wikimedia project page
  'Q17633526', // Wikinews article
]);

/**
 * Broad ontology categories that are technically valid but low-value for discovery
 * when more specific conceptual/historical/work relationships exist.
 */
const GENERIC_ONTOLOGY_QIDS = new Set([
  'Q5', // human
  'Q151885', // concept
  'Q35120', // entity
  'Q488383', // object
  'Q58778', // system
  'Q937228', // property
  'Q16889133', // class
]);

const RELEVANT_QUALIFIER_PROPS = new Set([
  'P580', // start time
  'P582', // end time
  'P585', // point in time
  'P642', // of
  'P518', // applies to part
]);

const DEFAULT_MAX_RELATIONSHIPS = 8;
const DEFAULT_SOFT_PER_PROPERTY_LIMIT = 2;
const CANDIDATE_POOL_LIMIT = 24;

export function selectDiverseRelationships<
  T extends { id: string; propertyId: string; relevanceScore: number },
>(
  sortedCandidates: T[],
  limit: number = DEFAULT_MAX_RELATIONSHIPS,
  softPerPropertyLimit: number = DEFAULT_SOFT_PER_PROPERTY_LIMIT
): T[] {
  if (limit <= 0 || sortedCandidates.length === 0) return [];

  const selected: T[] = [];
  const selectedIds = new Set<string>();
  const propertyCounts = new Map<string, number>();

  // Pass 1: Respect soft per-property limit to maximize relationship variety
  for (const candidate of sortedCandidates) {
    if (selected.length >= limit) break;
    const count = propertyCounts.get(candidate.propertyId) ?? 0;
    if (count < softPerPropertyLimit) {
      selected.push(candidate);
      selectedIds.add(candidate.id);
      propertyCounts.set(candidate.propertyId, count + 1);
    }
  }

  // Pass 2: Fill remaining slots by relevance if fewer than `limit` were found
  if (selected.length < limit) {
    for (const candidate of sortedCandidates) {
      if (selected.length >= limit) break;
      if (!selectedIds.has(candidate.id)) {
        selected.push(candidate);
        selectedIds.add(candidate.id);
      }
    }
  }

  return selected;
}

function scoreStatement(
  statement: KnowledgeStatement,
  classification: EntityClassification
): number {
  const base = BASE_PROPERTY_PRIORITIES[statement.propertyId];
  if (!base) return 0;

  let score = base;

  if (
    classification === 'fictional-entity' ||
    classification === 'mythological'
  ) {
    score += FICTIONAL_PROPERTY_BOOST[statement.propertyId] ?? 0;
  } else if (classification === 'fictional-work') {
    score += WORK_PROPERTY_BOOST[statement.propertyId] ?? 0;
  }

  if (
    (statement.propertyId === 'P31' || statement.propertyId === 'P279') &&
    statement.objectEntityId &&
    GENERIC_ONTOLOGY_QIDS.has(statement.objectEntityId)
  ) {
    score -= 28;
  }

  if (statement.rank === 'preferred') {
    score += 14;
  }

  if (
    statement.qualifiers.some((q) => RELEVANT_QUALIFIER_PROPS.has(q.propertyId))
  ) {
    score += 4;
  }

  return score;
}

export async function extractRelationships(
  entity: KnowledgeEntity,
  classification: EntityClassification,
  signal?: AbortSignal,
  options?: { limit?: number; softPerPropertyLimit?: number }
): Promise<KnowledgeRelationship[]> {
  return (
    await extractRelationshipsDetailed(entity, classification, signal, options)
  ).relationships;
}

export interface RelationshipExtractionResult {
  relationships: KnowledgeRelationship[];
  /**
   * True when labels needed to read some candidate relationships could not be loaded (Wikidata was unreachable
   * and no saved copy existed). The relationships returned are real, but the list may be missing others.
   */
  incomplete: boolean;
}

/**
 * Like `extractRelationships`, but a transient label-lookup failure no longer discards everything: the
 * relationships whose labels are available are returned, and `incomplete` says the list is not the whole list.
 */
export async function extractRelationshipsDetailed(
  entity: KnowledgeEntity,
  classification: EntityClassification,
  signal?: AbortSignal,
  options?: {
    limit?: number;
    softPerPropertyLimit?: number;
    /** Learns how fresh the labels used were (see `FreshnessTrace`). */
    trace?: FreshnessTrace;
  }
): Promise<RelationshipExtractionResult> {
  if (classification === 'disambiguation') {
    return { relationships: [], incomplete: false };
  }

  const limit = options?.limit ?? DEFAULT_MAX_RELATIONSHIPS;
  const softPerPropertyLimit =
    options?.softPerPropertyLimit ?? DEFAULT_SOFT_PER_PROPERTY_LIMIT;

  const seenPairs = new Map<
    string,
    {
      statement: KnowledgeStatement;
      additionalStatementIds: string[];
      mergedQualifiers: KnowledgeQualifier[];
      mergedReferences: KnowledgeStatement['references'];
      targetId: string;
      score: number;
    }
  >();

  for (const statement of entity.statements) {
    if (statement.rank === 'deprecated') continue;
    if (!statement.objectEntityId) continue;

    const targetId = statement.objectEntityId;
    if (targetId === entity.id) continue; // Prevent self-referential edges
    if (NOISE_TARGET_QIDS.has(targetId)) continue;

    const score = scoreStatement(statement, classification);
    if (score <= 0) continue;

    const dedupeKey = `${statement.propertyId}::${targetId}`;
    const existing = seenPairs.get(dedupeKey);
    if (existing) {
      // Preserve distinct evidence, qualifiers, and references instead of discarding them
      if (statement.statementId !== existing.statement.statementId) {
        existing.additionalStatementIds.push(statement.statementId);
      }
      for (const q of statement.qualifiers) {
        if (
          !existing.mergedQualifiers.some(
            (eq) => eq.propertyId === q.propertyId && eq.value === q.value
          )
        ) {
          existing.mergedQualifiers.push(q);
        }
      }
      for (const ref of statement.references) {
        if (
          !existing.mergedReferences.some(
            (er) => er.hash && ref.hash && er.hash === ref.hash
          )
        ) {
          existing.mergedReferences.push(ref);
        }
      }
      if (score > existing.score) {
        existing.score = score;
      }
      continue;
    }

    seenPairs.set(dedupeKey, {
      statement,
      additionalStatementIds: [],
      mergedQualifiers: [...statement.qualifiers],
      mergedReferences: [...statement.references],
      targetId,
      score,
    });
  }

  const candidates = Array.from(seenPairs.values());
  if (candidates.length === 0) return { relationships: [], incomplete: false };

  // Sort deterministically by relevance score descending, then statementId
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.statement.statementId.localeCompare(b.statement.statementId);
  });

  const topCandidates = candidates.slice(0, CANDIDATE_POOL_LIMIT);

  // Batch-resolve target entity labels, property labels, and qualifier entity/property labels
  const idsToResolve = new Set<string>();
  for (const item of topCandidates) {
    idsToResolve.add(item.targetId);
    idsToResolve.add(item.statement.propertyId);
    for (const q of item.mergedQualifiers) {
      if (RELEVANT_QUALIFIER_PROPS.has(q.propertyId)) {
        idsToResolve.add(q.propertyId);
        if (q.entityId) idsToResolve.add(q.entityId);
      }
    }
  }

  const labelOutcome = await wikidataProvider.getLabelsBatchDetailed(
    Array.from(idsToResolve),
    signal,
    options?.trace
  );
  const labelsMap = labelOutcome.values;
  const incomplete = labelOutcome.unresolved.length > 0;

  const resolved: KnowledgeRelationship[] = [];

  for (const {
    statement,
    additionalStatementIds,
    mergedQualifiers,
    mergedReferences,
    targetId,
    score,
  } of topCandidates) {
    const targetInfo = labelsMap.get(targetId);
    const propInfo = labelsMap.get(statement.propertyId);

    // Handle missing labels gracefully: never fabricate a relationship without readable labels
    if (!targetInfo?.label || !propInfo?.label) continue;

    const enrichedQualifiers: KnowledgeQualifier[] = mergedQualifiers
      .filter((q) => RELEVANT_QUALIFIER_PROPS.has(q.propertyId))
      .map((q) => ({
        propertyId: q.propertyId,
        propertyLabel: labelsMap.get(q.propertyId)?.label,
        value: q.entityId
          ? (labelsMap.get(q.entityId)?.label ?? q.value)
          : q.value,
        entityId: q.entityId,
      }));

    resolved.push({
      id: `rel:${entity.id}:${statement.propertyId}:${targetId}`,
      sourceId: entity.id,
      targetId,
      targetLabel: targetInfo.label,
      targetDescription: targetInfo.description,
      propertyId: statement.propertyId,
      label: propInfo.label,
      direction: 'outbound',
      statementId: statement.statementId,
      additionalStatementIds:
        additionalStatementIds.length > 0 ? additionalStatementIds : undefined,
      rank: statement.rank,
      provenance: entity.source,
      relevanceScore: score,
      classification,
      qualifiers:
        enrichedQualifiers.length > 0 ? enrichedQualifiers : undefined,
      references: mergedReferences.length > 0 ? mergedReferences : undefined,
    });
  }

  return {
    relationships: selectDiverseRelationships(
      resolved,
      limit,
      softPerPropertyLimit
    ),
    incomplete,
  };
}
