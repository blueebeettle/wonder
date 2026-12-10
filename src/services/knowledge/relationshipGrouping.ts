import type { GraphRelationshipEdge } from '../../types/graph.ts';
import { mergeSpoilerStatus } from './knowledgeMerger.ts';

/**
 * Properties that state the same fact when they connect the same two entities in the same direction.
 * Anything not listed here is never merged with a different property — only byte-identical claims
 * (same source, property, target and continuity) collapse, so distinct facts are never conflated.
 *
 * Keep each set narrow: adding a property here asserts that, between one source and one target, they cannot
 * express two different facts.
 */
const EQUIVALENT_PROPERTY_SETS: Array<{ id: string; propertyIds: string[] }> = [
  {
    id: 'creator',
    // "created by" (lore pack), "author" (Wikidata P50) and "creator" (Wikidata P170) all say that the
    // target made the source work.
    propertyIds: ['lore:created_by', 'P50', 'P170'],
  },
];

const EQUIVALENCE_BY_PROPERTY = new Map<string, string>();
for (const set of EQUIVALENT_PROPERTY_SETS) {
  for (const propertyId of set.propertyIds) {
    EQUIVALENCE_BY_PROPERTY.set(propertyId, set.id);
  }
}

function normalizeContinuity(value?: string): string {
  return value?.trim().toLowerCase().replace(/\s+/g, '-') ?? '';
}

function equivalenceKey(edge: GraphRelationshipEdge): string {
  if (edge.propertyId) {
    const setId = EQUIVALENCE_BY_PROPERTY.get(edge.propertyId);
    if (setId) return `set:${setId}`;
    return `prop:${edge.propertyId}`;
  }
  // Curated edges carry no property: only an identical label counts as the same relationship.
  return `label:${edge.label.trim().toLowerCase()}`;
}

/** Original claims behind one visual relationship. Always at least the edge itself. */
export function getRelationshipEvidence(
  edge: GraphRelationshipEdge
): GraphRelationshipEdge[] {
  return edge.groupedEdges && edge.groupedEdges.length > 0
    ? edge.groupedEdges
    : [edge];
}

function pickPrimary(members: GraphRelationshipEdge[]): GraphRelationshipEdge {
  // The lore-pack claim is the most specific (continuity + explicit perspective + reviewed spoiler data),
  // so it supplies the visible label and id; otherwise the first claim wins.
  return (
    members.find((m) => m.propertyId?.startsWith('lore:')) ?? members[0]
  );
}

function combine(members: GraphRelationshipEdge[]): GraphRelationshipEdge {
  if (members.length === 1) return members[0];
  const primary = pickPrimary(members);
  const strictest = members.reduce<GraphRelationshipEdge['spoilerStatus']>(
    (acc, m) => mergeSpoilerStatus(acc, m.spoilerStatus),
    undefined
  );
  return {
    ...primary,
    // Never weaker than the strictest member: a spoiler flag on any claim protects the whole relationship.
    spoilerStatus: strictest,
    perspective:
      primary.perspective ?? members.find((m) => m.perspective)?.perspective,
    continuity:
      primary.continuity ?? members.find((m) => m.continuity)?.continuity,
    groupedEdges: [primary, ...members.filter((m) => m !== primary)],
  };
}

/**
 * Collapses duplicate presentation of the same fact into one visual relationship while keeping every
 * original claim as evidence. This is a derived display layer: stored nodes/edges are never modified,
 * qualifiers/references/statement IDs stay on the original claims, and direction is respected
 * (A→B is never merged with B→A).
 *
 * Context rule: two claims are the same fact only if their continuity matches. A claim with no continuity
 * (e.g. a Wikidata statement about the work itself) joins a continuity-scoped group only when that is the
 * single possible home; with several distinct continuities it stays separate rather than guessing.
 */
export function groupEquivalentRelationships(
  edges: GraphRelationshipEdge[]
): GraphRelationshipEdge[] {
  const buckets = new Map<string, GraphRelationshipEdge[]>();
  const bucketOrder: string[] = [];
  for (const edge of edges) {
    const key = `${edge.source}|${edge.target}|${equivalenceKey(edge)}`;
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.push(edge);
    } else {
      buckets.set(key, [edge]);
      bucketOrder.push(key);
    }
  }

  const grouped = new Map<GraphRelationshipEdge, GraphRelationshipEdge>();
  for (const key of bucketOrder) {
    const bucket = buckets.get(key) as GraphRelationshipEdge[];
    if (bucket.length === 1) continue;

    const byContext = new Map<string, GraphRelationshipEdge[]>();
    const unscoped: GraphRelationshipEdge[] = [];
    for (const edge of bucket) {
      const ctx = normalizeContinuity(edge.continuity);
      if (!ctx) {
        unscoped.push(edge);
        continue;
      }
      const list = byContext.get(ctx);
      if (list) list.push(edge);
      else byContext.set(ctx, [edge]);
    }

    const partitions: GraphRelationshipEdge[][] = [...byContext.values()];
    if (unscoped.length > 0) {
      if (partitions.length === 1) partitions[0].push(...unscoped);
      else partitions.push(unscoped);
    }

    for (const members of partitions) {
      // Identical claims (same property + continuity) and equivalent properties both fold here.
      if (members.length < 2) continue;
      const combined = combine(members);
      for (const m of members) grouped.set(m, combined);
    }
  }

  const result: GraphRelationshipEdge[] = [];
  const emitted = new Set<GraphRelationshipEdge>();
  for (const edge of edges) {
    const combined = grouped.get(edge);
    if (!combined) {
      result.push(edge);
      continue;
    }
    if (emitted.has(combined)) continue;
    emitted.add(combined);
    result.push(combined);
  }
  return result;
}
