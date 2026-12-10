import type {
  EntityClassification,
  KnowledgeEntity,
  KnowledgeQualifier,
  KnowledgeRelationship,
  KnowledgeStatement,
} from '../../types/knowledge';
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
};

const FICTIONAL_PROPERTY_BOOST: Record<string, number> = {
  P1080: 15,
  P1441: 15,
  P170: 12,
  P50: 12,
  P136: 10,
};

const WORK_PROPERTY_BOOST: Record<string, number> = {
  P50: 15,
  P170: 15,
  P136: 12,
  P921: 10,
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
  if (classification === 'disambiguation') {
    return [];
  }

  const limit = options?.limit ?? DEFAULT_MAX_RELATIONSHIPS;
  const softPerPropertyLimit =
    options?.softPerPropertyLimit ?? DEFAULT_SOFT_PER_PROPERTY_LIMIT;

  const seenPairs = new Set<string>();
  const candidates: Array<{
    statement: KnowledgeStatement;
    targetId: string;
    score: number;
  }> = [];

  for (const statement of entity.statements) {
    if (statement.rank === 'deprecated') continue;
    if (!statement.objectEntityId) continue;

    const targetId = statement.objectEntityId;
    if (targetId === entity.id) continue; // Prevent self-referential edges
    if (NOISE_TARGET_QIDS.has(targetId)) continue;

    const score = scoreStatement(statement, classification);
    if (score <= 0) continue;

    const dedupeKey = `${statement.propertyId}::${targetId}`;
    if (seenPairs.has(dedupeKey)) continue;
    seenPairs.add(dedupeKey);

    candidates.push({ statement, targetId, score });
  }

  if (candidates.length === 0) return [];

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
    for (const q of item.statement.qualifiers) {
      if (RELEVANT_QUALIFIER_PROPS.has(q.propertyId)) {
        idsToResolve.add(q.propertyId);
        if (q.entityId) idsToResolve.add(q.entityId);
      }
    }
  }

  const labelsMap = await wikidataProvider.getLabelsBatch(
    Array.from(idsToResolve),
    signal
  );

  const resolved: KnowledgeRelationship[] = [];

  for (const { statement, targetId, score } of topCandidates) {
    const targetInfo = labelsMap.get(targetId);
    const propInfo = labelsMap.get(statement.propertyId);

    // Handle missing labels gracefully: never fabricate a relationship without readable labels
    if (!targetInfo?.label || !propInfo?.label) continue;

    const enrichedQualifiers: KnowledgeQualifier[] = statement.qualifiers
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
      rank: statement.rank,
      provenance: entity.source,
      relevanceScore: score,
      classification,
      qualifiers:
        enrichedQualifiers.length > 0 ? enrichedQualifiers : undefined,
      references:
        statement.references.length > 0 ? statement.references : undefined,
    });
  }

  return selectDiverseRelationships(resolved, limit, softPerPropertyLimit);
}
