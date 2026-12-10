import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRelationshipEdgeId,
  CURATED_TO_WIKIDATA_ALIAS,
  resolveCanonicalNodeId,
} from '../src/services/knowledge/graphIdentity.ts';
import {
  buildCentralTopicNode,
  DEFAULT_GRAPH_LIMITS,
  mergeRelationshipsIntoGraph,
} from '../src/services/knowledge/graphAdapter.ts';
import { selectDiverseRelationships } from '../src/services/knowledge/relationshipExtractor.ts';
import {
  boxesOverlap,
  placeIncrementalNodes,
  type LayoutNodeBox,
} from '../src/utils/incrementalLayout.ts';
import type {
  KnowledgeRelationship,
  KnowledgeSource,
  KnowledgeTopic,
  WikidataEnrichmentResult,
} from '../src/types/knowledge.ts';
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

test('buildCentralTopicNode preserves both Wikipedia summarySource and Wikidata entitySource', () => {
  const wikiTopic: KnowledgeTopic = {
    id: 'wiki:Alan_Turing',
    title: 'Alan Turing',
    description: 'English mathematician and computer scientist',
    summary: 'Alan Mathison Turing was an English mathematician...',
    mode: 'real-world',
    wikidataId: 'Q7251',
    retrievedAt: '2026-12-10T00:00:00.000Z',
    provenance: 'wikipedia',
    sources: [
      {
        id: 'wikipedia:1208',
        provider: 'wikipedia',
        title: 'Alan Turing',
        url: 'https://en.wikipedia.org/wiki/Alan_Turing',
        retrievedAt: '2026-12-10T00:00:00.000Z',
        revisionId: '123456',
        license: 'CC BY-SA 4.0',
      },
    ],
  };

  const enrichment: WikidataEnrichmentResult = {
    entity: {
      id: 'Q7251',
      label: 'Alan Turing',
      entityTypeIds: ['Q5'],
      sitelinks: {},
      statements: [],
      retrievedAt: '2026-12-10T00:00:00.000Z',
      source: MOCK_SOURCE,
    },
    classification: 'real-world',
    contentMode: 'real-world',
    classificationLabel: 'Real-World Entity',
    classificationNote: 'Classified via Wikidata.',
    relationships: [],
    partial: false,
  };

  const node = buildCentralTopicNode(wikiTopic, enrichment);
  assert.equal(node.summarySource?.provider, 'wikipedia');
  assert.equal(node.summarySource?.revisionId, '123456');
  assert.equal(node.entitySource?.provider, 'wikidata');
  assert.equal(node.entitySource?.id, 'wikidata:Q7251');
});

test('connected nodes default to unknown classification rather than guessing from property', () => {
  const root: GraphConceptNode = {
    id: 'Q7251',
    title: 'Alan Turing',
    category: 'Real-World Entity',
    summary: 'Summary',
    mode: 'real-world',
    isCentral: true,
  };

  const merged = mergeRelationshipsIntoGraph({
    currentNodes: [root],
    currentEdges: [],
    sourceNodeId: 'Q7251',
    relationships: [
      makeRel({ targetId: 'Q1080_TARGET', propertyId: 'P1080', label: 'from narrative universe' }),
      makeRel({ targetId: 'Q170_TARGET', propertyId: 'P170', label: 'creator' }),
    ],
  });

  const added = merged.nodes.filter((n) => n.id !== 'Q7251');
  assert.equal(added.length, 2);
  assert.equal(added[0].mode, 'unknown');
  assert.equal(added[1].mode, 'unknown');
});

test('placeIncrementalNodes grows outward on opposite sides without colliding with existing nodes', () => {
  const existing: LayoutNodeBox[] = [
    { id: 'root', position: { x: 0, y: 0 }, width: 228, height: 86 },
    { id: 'left', position: { x: -320, y: 0 }, width: 200, height: 76 },
    { id: 'right', position: { x: 320, y: 0 }, width: 200, height: 76 },
  ];

  const rightPlacements = placeIncrementalNodes({
    existingNodes: existing,
    newNodeIds: ['r1', 'r2', 'r3'],
    parentNodeId: 'right',
    rootNodeId: 'root',
  });

  const withRight: LayoutNodeBox[] = [
    ...existing,
    ...Array.from(rightPlacements.entries()).map(([id, position]) => ({
      id,
      position,
      width: 200,
      height: 76,
    })),
  ];

  const leftPlacements = placeIncrementalNodes({
    existingNodes: withRight,
    newNodeIds: ['l1', 'l2', 'l3'],
    parentNodeId: 'left',
    rootNodeId: 'root',
  });

  // Right branch grows rightward (x > 320), left branch grows leftward (x < -320)
  for (const pos of rightPlacements.values()) {
    assert.ok(pos.x > 320, `Expected right branch x > 320, got ${pos.x}`);
  }
  for (const pos of leftPlacements.values()) {
    assert.ok(pos.x < -320, `Expected left branch x < -320, got ${pos.x}`);
  }

  // Zero AABB overlaps across all 9 boxes
  const allBoxes: LayoutNodeBox[] = [
    ...withRight,
    ...Array.from(leftPlacements.entries()).map(([id, position]) => ({
      id,
      position,
      width: 200,
      height: 76,
    })),
  ];

  for (let i = 0; i < allBoxes.length; i++) {
    for (let j = i + 1; j < allBoxes.length; j++) {
      assert.equal(
        boxesOverlap(
          { ...allBoxes[i].position, width: allBoxes[i].width, height: allBoxes[i].height },
          { ...allBoxes[j].position, width: allBoxes[j].width, height: allBoxes[j].height },
          16
        ),
        false,
        `Collision detected between ${allBoxes[i].id} and ${allBoxes[j].id}`
      );
    }
  }
});
