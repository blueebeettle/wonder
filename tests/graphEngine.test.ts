import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRelationshipEdgeId,
  CURATED_TO_WIKIDATA_ALIAS,
  resolveCanonicalNodeId,
} from '../src/services/knowledge/graphIdentity.ts';
import {
  DEFAULT_GRAPH_LIMITS,
  mergeRelationshipsIntoGraph,
} from '../src/services/knowledge/graphAdapter.ts';
import { selectDiverseRelationships } from '../src/services/knowledge/relationshipExtractor.ts';
import type { KnowledgeRelationship, KnowledgeSource } from '../src/types/knowledge.ts';
import type { GraphConceptNode } from '../src/types/graph.ts';

const MOCK_SOURCE: KnowledgeSource = {
  id: 'wikidata:Q7251',
  provider: 'wikidata',
  title: 'Alan Turing',
  url: 'https://www.wikidata.org/wiki/Q7251',
  retrievedAt: '2026-12-10T00:00:00.000Z',
  license: 'CC0 1.0',
};

function makeRel(
  overrides: Partial<KnowledgeRelationship> & {
    targetId: string;
    propertyId: string;
  }
): KnowledgeRelationship {
  return {
    id: `rel:Q7251:${overrides.propertyId}:${overrides.targetId}`,
    sourceId: 'Q7251',
    targetId: overrides.targetId,
    targetLabel: overrides.targetLabel ?? `Entity ${overrides.targetId}`,
    propertyId: overrides.propertyId,
    label: overrides.label ?? `prop ${overrides.propertyId}`,
    direction: 'outbound',
    statementId: `stmt-${overrides.propertyId}-${overrides.targetId}`,
    rank: 'normal',
    provenance: MOCK_SOURCE,
    relevanceScore: overrides.relevanceScore ?? 80,
    classification: 'real-world',
    ...overrides,
  };
}

test('canonical identity prefers Wikidata Q-ID for retrieved topics and preserves curated IDs', () => {
  assert.equal(
    resolveCanonicalNodeId({
      wikidataId: 'Q7251',
      topicId: 'wiki:Alan_Turing',
      provenance: 'wikipedia',
    }),
    'Q7251'
  );
  assert.equal(
    resolveCanonicalNodeId({
      wikidataId: undefined,
      topicId: 'wiki:Custom_Page',
      provenance: 'wikipedia',
    }),
    'wiki:Custom_Page'
  );
  assert.equal(
    resolveCanonicalNodeId({
      wikidataId: 'Q589',
      topicId: 'black-holes',
      provenance: 'curated-local',
    }),
    'black-holes'
  );
  assert.equal(CURATED_TO_WIKIDATA_ALIAS['black-holes'], 'Q589');
});

test('selectDiverseRelationships enforces soft per-property cap and falls back cleanly', () => {
  const candidates = [
    makeRel({ targetId: 'Q1', propertyId: 'P101', relevanceScore: 95 }),
    makeRel({ targetId: 'Q2', propertyId: 'P101', relevanceScore: 94 }),
    makeRel({ targetId: 'Q3', propertyId: 'P101', relevanceScore: 93 }),
    makeRel({ targetId: 'Q4', propertyId: 'P101', relevanceScore: 92 }),
    makeRel({ targetId: 'Q5', propertyId: 'P106', relevanceScore: 88 }),
    makeRel({ targetId: 'Q6', propertyId: 'P69', relevanceScore: 85 }),
    makeRel({ targetId: 'Q7', propertyId: 'P737', relevanceScore: 84 }),
  ];

  const selected = selectDiverseRelationships(candidates, 6, 2);
  assert.equal(selected.length, 6);

  const p101Count = selected.filter((r) => r.propertyId === 'P101').length;
  // Pass 1 takes 2 of P101 + Q5, Q6, Q7 (5 total); Pass 2 fills remaining 1 slot with 3rd P101
  assert.equal(p101Count, 3);
  assert.ok(selected.some((r) => r.targetId === 'Q5'));
  assert.ok(selected.some((r) => r.targetId === 'Q6'));
  assert.ok(selected.some((r) => r.targetId === 'Q7'));
});

test('mergeRelationshipsIntoGraph prevents duplicate nodes, self-loops, and preserves distinct edges', () => {
  const root: GraphConceptNode = {
    id: 'Q7251',
    title: 'Alan Turing',
    category: 'Real-World Entity',
    summary: 'Mathematician and computer scientist.',
    mode: 'real-world',
    isCentral: true,
  };

  const rels = [
    makeRel({ targetId: 'Q7251', propertyId: 'P737' }), // self-loop -> ignored
    makeRel({ targetId: 'Q100', propertyId: 'P101', label: 'field of work' }),
    makeRel({ targetId: 'Q100', propertyId: 'P101', label: 'field of work' }), // exact duplicate -> ignored
    makeRel({ targetId: 'Q100', propertyId: 'P921', label: 'main subject' }), // distinct property -> kept!
  ];

  const merged = mergeRelationshipsIntoGraph({
    currentNodes: [root],
    currentEdges: [],
    sourceNodeId: 'Q7251',
    relationships: rels,
    maxNewNodes: 8,
  });

  assert.equal(merged.nodes.length, 2);
  assert.equal(merged.addedNodeCount, 1);
  assert.equal(merged.edges.length, 2);
  assert.equal(
    merged.edges[0].id,
    buildRelationshipEdgeId({
      sourceId: 'Q7251',
      propertyId: 'P101',
      targetId: 'Q100',
    })
  );
  assert.equal(
    merged.edges[1].id,
    buildRelationshipEdgeId({
      sourceId: 'Q7251',
      propertyId: 'P921',
      targetId: 'Q100',
    })
  );
});

test('mergeRelationshipsIntoGraph enforces soft warning and hard max node limits', () => {
  const initialNodes: GraphConceptNode[] = Array.from({ length: 58 }, (_, i) => ({
    id: `Q${i + 1}`,
    title: `Node ${i + 1}`,
    category: 'Concept',
    summary: 'Test node',
    mode: 'real-world',
  }));

  const rels = Array.from({ length: 5 }, (_, i) =>
    makeRel({ targetId: `Q${100 + i}`, propertyId: 'P101' })
  );

  const merged = mergeRelationshipsIntoGraph({
    currentNodes: initialNodes,
    currentEdges: [],
    sourceNodeId: 'Q1',
    relationships: rels,
    maxNewNodes: DEFAULT_GRAPH_LIMITS.perExpansion,
    limits: DEFAULT_GRAPH_LIMITS,
  });

  assert.equal(merged.nodes.length, DEFAULT_GRAPH_LIMITS.hardMaxNodes);
  assert.equal(merged.addedNodeCount, 2);
  assert.equal(merged.hitHardLimit, true);
  assert.equal(merged.softWarningReached, true);
});
