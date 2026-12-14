import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { ONE_PIECE_LORE_PACK } from '../src/data/lorePacks/onePiecePack.ts';
import { getGraphDatasetForTopic } from '../src/data/graphs.ts';
import { SAMPLE_TOPICS } from '../src/data/topics.ts';
import {
  applyAsyncExpansionResult,
  buildUnifiedTopicDataset,
} from '../src/services/knowledge/exploreEngine.ts';
import {
  buildConnectedEntries,
  filterGraphByPerspectiveAndCategory,
} from '../src/services/knowledge/graphFilters.ts';
import { buildEdgeClaimKey } from '../src/services/knowledge/graphIdentity.ts';
import { KnowledgeProviderError } from '../src/services/knowledge/KnowledgeProvider.ts';
import { mergeSpoilerStatus } from '../src/services/knowledge/knowledgeMerger.ts';
import { localLoreProvider } from '../src/services/knowledge/localLoreProvider.ts';
import { validateLorePack } from '../src/services/knowledge/lorePackValidator.ts';
import {
  resolveEdgePerspective,
  resolveNodePerspective,
} from '../src/services/knowledge/perspectiveResolver.ts';
import {
  getRelationshipEvidence,
  groupEquivalentRelationships,
} from '../src/services/knowledge/relationshipGrouping.ts';
import {
  computeHiddenSpoilerIds,
  describeSpoilerStatus,
  selectSpoilerSafeSummary,
  shouldHideSpoiler,
} from '../src/services/knowledge/spoilerPolicy.ts';
import {
  classifyLookupError,
  findCuratedAlternatives,
  isTemporaryLookupFailure,
  lookupTopicWithRecovery,
} from '../src/services/knowledge/topicLookup.ts';
import { matchesExplorationPerspective } from '../src/services/knowledge/universeResolver.ts';
import {
  computeEdgeGeometry,
  estimateLabelSize,
  inflateRect,
  rectsOverlap,
  routeHitsObstacle,
  type Rect,
} from '../src/utils/edgeRouting.ts';
import {
  buildEdgeAccessibleLabels,
  buildNodeAccessibleLabel,
  HIDDEN_EDGE_ARIA_LABEL,
  HIDDEN_NODE_ARIA_LABEL,
} from '../src/utils/graphAccessibility.ts';
import {
  getEdgeLabelVisibility,
  initialZoomBand,
  nextZoomBand,
  type ZoomBand,
} from '../src/utils/zoomLabelPolicy.ts';
import type { GraphConceptNode, GraphRelationshipEdge } from '../src/types/graph.ts';
import type { LorePack } from '../src/types/lorePack.ts';
import type {
  KnowledgeEntity,
  KnowledgeRelationship,
  KnowledgeSearchResult,
  KnowledgeSource,
  KnowledgeTopic,
  WikidataEnrichmentResult,
} from '../src/types/knowledge.ts';

// ---------------------------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------------------------

const WD_SOURCE: KnowledgeSource = {
  id: 'wikidata:test',
  provider: 'wikidata',
  title: 'Wikidata',
  url: 'https://www.wikidata.org',
  retrievedAt: '2026-12-10T00:00:00.000Z',
  license: 'CC0 1.0',
};

function wikidataRelationship(
  propertyId: string,
  label: string,
  targetId: string,
  targetLabel: string
): KnowledgeRelationship {
  return {
    id: `${propertyId}:${targetId}`,
    sourceId: 'Q28667972',
    targetId,
    targetLabel,
    propertyId,
    label,
    direction: 'outbound',
    statementId: `Q28667972$${propertyId}-${targetId}`,
    rank: 'normal',
    provenance: WD_SOURCE,
    relevanceScore: 90,
    classification: 'unknown',
  };
}

/** Offline stand-in for the live One Piece Wikidata enrichment (author + characters). */
function onePieceEnrichment(): WikidataEnrichmentResult {
  const entity: KnowledgeEntity = {
    id: 'Q28667972',
    label: 'One Piece',
    entityTypeIds: [],
    sitelinks: {},
    statements: [],
    source: WD_SOURCE,
    retrievedAt: WD_SOURCE.retrievedAt,
  };
  return {
    entity,
    classification: 'fictional-work',
    contentMode: 'real-world',
    classificationLabel: 'Creative / Fictional Work',
    classificationNote: 'test',
    relationships: [
      wikidataRelationship('P50', 'author', 'Q2010', 'Eiichiro Oda'),
      wikidataRelationship('P674', 'characters', 'Q123160909', 'Charlotte Kanten'),
      wikidataRelationship('P674', 'characters', 'Q123219863', 'Oide'),
    ],
    partial: false,
  };
}

async function buildOnePieceDataset() {
  const topic = SAMPLE_TOPICS.find((t) => t.id === 'one-piece');
  assert.ok(topic, 'curated One Piece topic must exist');
  const loreBundle = await localLoreProvider.resolveEntityBundle('Q28667972');
  assert.ok(loreBundle, 'bundled One Piece lore pack must resolve offline');
  return buildUnifiedTopicDataset({
    curatedDataset: getGraphDatasetForTopic(topic),
    loreBundle,
    wikidataEnrichment: onePieceEnrichment(),
  });
}

function node(overrides: Partial<GraphConceptNode> & { id: string }): GraphConceptNode {
  return {
    title: overrides.id,
    category: 'Unknown',
    summary: '',
    mode: 'unknown',
    ...overrides,
  } as GraphConceptNode;
}

function edge(
  overrides: Partial<GraphRelationshipEdge> & {
    id: string;
    source: string;
    target: string;
  }
): GraphRelationshipEdge {
  return { label: 'rel', ...overrides };
}

let cachedComponents: {
  TopicInfoPanel: React.ComponentType<Record<string, unknown>>;
  SearchSuggestions: React.ComponentType<Record<string, unknown>>;
  TopicLookupRecovery: React.ComponentType<Record<string, unknown>>;
} | null = null;

async function loadUiComponents() {
  if (cachedComponents) return cachedComponents;
  const server = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const panel = await server.ssrLoadModule('/src/components/graph/TopicInfoPanel.tsx');
    const search = await server.ssrLoadModule('/src/components/SearchSuggestions.tsx');
    const recovery = await server.ssrLoadModule('/src/components/TopicLookupRecovery.tsx');
    cachedComponents = {
      TopicInfoPanel: panel.TopicInfoPanel,
      SearchSuggestions: search.SearchSuggestions,
      TopicLookupRecovery: recovery.TopicLookupRecovery,
    };
    return cachedComponents;
  } finally {
    await server.close();
  }
}

// ---------------------------------------------------------------------------------------------------------
// Task 1 — perspective filtering
// ---------------------------------------------------------------------------------------------------------

test('Real-World perspective no longer leaks curated in-universe edges (edges without property or perspective)', async () => {
  const dataset = await buildOnePieceDataset();
  const real = filterGraphByPerspectiveAndCategory({
    nodes: dataset.initialNodes,
    edges: dataset.initialEdges,
    rootTopicId: dataset.rootTopicId,
    perspective: 'real-world',
    categoryFilter: 'all',
    rootClassification: 'fictional-work',
  });

  const realTitles = real.visibleNodes.map((n) => n.title);
  // anchor + the creator, nothing in-universe
  assert.ok(realTitles.includes('One Piece'));
  assert.ok(realTitles.includes('Eiichiro Oda'));
  for (const inUniverse of [
    'Devil Fruits',
    'Haki',
    'Grand Line',
    'World Government',
    'Yonko',
    'Void Century',
    'Straw Hat Pirates',
    'Charlotte Kanten',
    'Oide',
  ]) {
    assert.equal(realTitles.includes(inUniverse), false, `${inUniverse} must not be Real-World`);
  }
  assert.ok(real.visibleEdges.every((e) => !e.id.startsWith('e-op-')));
  assert.ok(real.visibleEdges.every((e) => e.propertyId !== 'P674'));
});

test('In-Universe perspective keeps curated and dynamic in-universe topics and drops creator edges', async () => {
  const dataset = await buildOnePieceDataset();
  const inUniverse = filterGraphByPerspectiveAndCategory({
    nodes: dataset.initialNodes,
    edges: dataset.initialEdges,
    rootTopicId: dataset.rootTopicId,
    perspective: 'in-universe',
    categoryFilter: 'all',
    rootClassification: 'fictional-work',
  });
  const titles = inUniverse.visibleNodes.map((n) => n.title);
  for (const expected of ['One Piece', 'Devil Fruits', 'Haki', 'Grand Line', 'Straw Hat Pirates', 'Charlotte Kanten']) {
    assert.ok(titles.includes(expected), `${expected} should be In-Universe`);
  }
  assert.equal(titles.includes('Eiichiro Oda'), false);
  assert.ok(inUniverse.visibleEdges.every((e) => e.propertyId !== 'P50' && e.propertyId !== 'lore:created_by'));
});

test('unclassified edges and nodes are never silently treated as real-world', () => {
  const nodes = [
    node({ id: 'root', mode: 'unknown', classification: 'fictional-work' }),
    node({ id: 'mystery', mode: 'unknown' }),
  ];
  const edges = [edge({ id: 'e1', source: 'root', target: 'mystery' })]; // no property, no perspective

  assert.equal(resolveNodePerspective(nodes[1]), 'unknown');
  assert.equal(resolveEdgePerspective({ edge: edges[0], source: 'real-world', target: 'unknown' }), 'unknown');

  const base = { nodes, edges, rootTopicId: 'root', categoryFilter: 'all' as const };
  assert.deepEqual(filterGraphByPerspectiveAndCategory({ ...base, perspective: 'real-world' }).visibleEdges, []);
  assert.deepEqual(filterGraphByPerspectiveAndCategory({ ...base, perspective: 'in-universe' }).visibleEdges, []);
  // …but nothing is deleted: "All" still shows it.
  assert.equal(filterGraphByPerspectiveAndCategory({ ...base, perspective: 'all' }).visibleEdges.length, 1);
  assert.equal(matchesExplorationPerspective(undefined, 'real-world'), false);
  assert.equal(matchesExplorationPerspective(undefined, 'in-universe'), false);
});

test('curated, lore-pack and Wikidata nodes classify consistently', () => {
  // curated (no classification, fictional mode)
  assert.equal(resolveNodePerspective(node({ id: 'a', mode: 'fictional' })), 'in-universe');
  // curated with explicit metadata
  assert.equal(resolveNodePerspective(node({ id: 'b', classification: 'fictional-entity', fictionalCategory: 'Ability' })), 'in-universe');
  // lore pack creative work is a real publication
  assert.equal(resolveNodePerspective(node({ id: 'c', fictionalCategory: 'Creative Work', mode: 'real-world' })), 'real-world');
  assert.equal(resolveNodePerspective(node({ id: 'd', classification: 'fictional-work' })), 'real-world');
  // Wikidata-derived nodes are deliberately unclassified
  assert.equal(resolveNodePerspective(node({ id: 'e', classification: 'unknown', mode: 'unknown' })), 'unknown');
  assert.equal(resolveNodePerspective(node({ id: 'f', classification: 'mythological' })), 'mythological');

  // relationship context: P50/P170 real-world, P674/P1080 in-universe, explicit perspective wins
  assert.equal(resolveEdgePerspective({ edge: { propertyId: 'P50' } }), 'real-world');
  assert.equal(resolveEdgePerspective({ edge: { propertyId: 'P674' } }), 'in-universe');
  assert.equal(resolveEdgePerspective({ edge: { propertyId: 'P50', perspective: 'in-universe' } }), 'in-universe');
  // the same property is judged against its endpoints
  assert.equal(
    resolveEdgePerspective({ edge: { propertyId: 'P106' }, source: 'real-world', target: 'real-world' }),
    'real-world'
  );
});

test('combined perspective + category + spoiler filters stay consistent and non-destructive', async () => {
  const dataset = await buildOnePieceDataset();
  const nodesBefore = dataset.initialNodes.length;
  const edgesBefore = dataset.initialEdges.length;

  const filtered = filterGraphByPerspectiveAndCategory({
    nodes: dataset.initialNodes,
    edges: dataset.initialEdges,
    rootTopicId: dataset.rootTopicId,
    perspective: 'in-universe',
    categoryFilter: 'Faction',
    rootClassification: 'fictional-work',
  });
  const titles = filtered.visibleNodes.map((n) => n.title).sort();
  assert.deepEqual(titles, ['One Piece', 'Straw Hat Pirates', 'World Government', 'Yonko']);

  const cautious = computeHiddenSpoilerIds({
    nodes: filtered.visibleNodes,
    edges: filtered.visibleEdges,
    policy: 'cautious',
    isFictionalContext: true,
  });
  // The root is a reviewed entry; the unreviewed factions are protected, and so are their relationships.
  assert.equal(cautious.hiddenNodeIds.has(dataset.rootTopicId), false);
  assert.equal(cautious.hiddenNodeIds.has('yonko'), true);
  assert.equal(cautious.hiddenEdgeIds.has('e-op-yonko'), true);

  // Underlying data is untouched by any of the above.
  assert.equal(dataset.initialNodes.length, nodesBefore);
  assert.equal(dataset.initialEdges.length, edgesBefore);
});

test('connected-topic lists and edge lookup use the filtered view', async () => {
  const dataset = await buildOnePieceDataset();
  const real = filterGraphByPerspectiveAndCategory({
    nodes: dataset.initialNodes,
    edges: dataset.initialEdges,
    rootTopicId: dataset.rootTopicId,
    perspective: 'real-world',
    categoryFilter: 'all',
    rootClassification: 'fictional-work',
  });

  const filteredEntries = buildConnectedEntries(dataset.rootTopicId, real.visibleNodes, real.visibleEdges);
  const unfilteredEntries = buildConnectedEntries(dataset.rootTopicId, dataset.initialNodes, dataset.initialEdges);

  assert.ok(unfilteredEntries.length > filteredEntries.length);
  assert.ok(filteredEntries.every((e) => e.node.title === 'Eiichiro Oda'));
  // every listed relationship is one that is visible on the canvas
  const visibleIds = new Set(real.visibleEdges.map((e) => e.id));
  assert.ok(filteredEntries.every((entry) => visibleIds.has(entry.edgeId)));
});

// ---------------------------------------------------------------------------------------------------------
// Task 2 — duplicate relationships
// ---------------------------------------------------------------------------------------------------------

test('the same Wikidata statement is no longer merged twice under two root aliases (root cause of the duplicate "author" edges)', async () => {
  const dataset = await buildOnePieceDataset();
  const claimKeys = dataset.initialEdges.map((e) => buildEdgeClaimKey(e));
  assert.equal(new Set(claimKeys).size, claimKeys.length, 'no two edges may state the identical claim');

  const toOda = dataset.initialEdges.filter((e) => e.target === 'Q2010');
  assert.deepEqual(
    toOda.map((e) => e.propertyId).sort(),
    ['P50', 'lore:created_by']
  );
  assert.equal(dataset.initialEdges.filter((e) => e.propertyId === 'P674').length, 2);
});

test('equivalent creator claims group into ONE relationship with every original claim kept as evidence', async () => {
  const dataset = await buildOnePieceDataset();
  const grouped = groupEquivalentRelationships(dataset.initialEdges);
  const toOda = grouped.filter((e) => e.target === 'Q2010');
  assert.equal(toOda.length, 1);

  const [creator] = toOda;
  const evidence = getRelationshipEvidence(creator);
  assert.equal(evidence.length, 2);
  assert.deepEqual(evidence.map((e) => e.propertyId).sort(), ['P50', 'lore:created_by']);

  // the lore claim (continuity + explicit perspective) supplies the visible edge
  assert.equal(creator.label, 'created by');
  assert.equal(creator.propertyId, 'lore:created_by');
  assert.equal(creator.continuity, 'Manga');
  assert.equal(creator.perspective, 'real-world');
  // statement ids / provenance stay on the original claims
  assert.match(evidence.find((e) => e.propertyId === 'P50')?.statementId ?? '', /^Q28667972\$P50/);
  assert.equal(evidence.find((e) => e.propertyId === 'lore:created_by')?.statementId, 'op-rel-12');
  // the id is the continuity-safe id of the primary claim
  assert.equal(creator.id, evidence.find((e) => e.propertyId === 'lore:created_by')?.id);
  // inputs are not mutated
  assert.equal(dataset.initialEdges.filter((e) => e.target === 'Q2010').length, 2);
  assert.equal(dataset.initialEdges.some((e) => e.groupedEdges), false);
});

test('grouping never merges distinct facts: continuity, direction, target and property differences are preserved', () => {
  const manga = edge({ id: 'm', source: 'work', target: 'oda', label: 'created by', propertyId: 'lore:created_by', continuity: 'Manga' });
  const anime = edge({ id: 'a', source: 'work', target: 'oda', label: 'created by', propertyId: 'lore:created_by', continuity: 'Anime' });
  const unscoped = edge({ id: 'u', source: 'work', target: 'oda', label: 'author', propertyId: 'P50' });

  // two different adaptation-specific claims stay separate, and an unscoped statement does not guess a home
  assert.equal(groupEquivalentRelationships([manga, anime, unscoped]).length, 3);
  // with a single possible home the unscoped statement joins it
  assert.equal(groupEquivalentRelationships([manga, unscoped]).length, 1);

  const reverse = edge({ id: 'r', source: 'oda', target: 'work', label: 'author', propertyId: 'P50' });
  assert.equal(groupEquivalentRelationships([unscoped, reverse]).length, 2, 'direction is part of the claim');

  const otherTarget = edge({ id: 'o', source: 'work', target: 'someone-else', label: 'author', propertyId: 'P50' });
  assert.equal(groupEquivalentRelationships([unscoped, otherTarget]).length, 2);

  const genre = edge({ id: 'g', source: 'work', target: 'oda', label: 'genre', propertyId: 'P136' });
  assert.equal(groupEquivalentRelationships([unscoped, genre]).length, 2, 'only declared-equivalent properties merge');
});

test('identical claims collapse into one relationship with both claims retained; spoiler status never weakens', () => {
  const a = edge({ id: 'edge:one-piece:P50:oda', source: 'one-piece', target: 'oda', propertyId: 'P50', label: 'author', spoilerStatus: 'unknown', qualifiers: [{ propertyId: 'P580', value: '1997' }] });
  const b = edge({ id: 'edge:Q1:P50:oda', source: 'one-piece', target: 'oda', propertyId: 'P50', label: 'author', spoilerStatus: 'contains-spoilers', references: [] });
  const [only] = groupEquivalentRelationships([a, b]);
  assert.equal(getRelationshipEvidence(only).length, 2);
  assert.equal(only.spoilerStatus, 'contains-spoilers');
  // qualifiers stay on the claim they belong to
  assert.deepEqual(getRelationshipEvidence(only).find((e) => e.id === a.id)?.qualifiers, a.qualifiers);

  const reviewed = edge({ id: 'r', source: 's', target: 't', propertyId: 'lore:created_by', label: 'created by', spoilerStatus: 'reviewed-safe' });
  const silent = edge({ id: 's', source: 's', target: 't', propertyId: 'P50', label: 'author', spoilerStatus: 'unknown' });
  assert.equal(groupEquivalentRelationships([reviewed, silent])[0].spoilerStatus, 'reviewed-safe');
});

// ---------------------------------------------------------------------------------------------------------
// Task 3 — Cautious mode, reviewed-safe entry points
// ---------------------------------------------------------------------------------------------------------

test('reviewed-safe is visible in Cautious mode; unknown is not; explicit spoilers always are protected', () => {
  assert.equal(shouldHideSpoiler({ spoilerStatus: 'reviewed-safe', policy: 'cautious' }), false);
  assert.equal(shouldHideSpoiler({ spoilerStatus: 'unknown', policy: 'cautious' }), true);
  assert.equal(shouldHideSpoiler({ spoilerStatus: 'contains-spoilers', policy: 'cautious' }), true);
  assert.equal(shouldHideSpoiler({ spoilerStatus: 'contains-spoilers', policy: 'balanced' }), true);
  assert.equal(shouldHideSpoiler({ spoilerStatus: 'explicitly-marked', policy: 'balanced' }), true);
  // individual reveal still works
  assert.equal(
    shouldHideSpoiler({ spoilerStatus: 'unknown', policy: 'cautious', isIndividuallyRevealed: true }),
    false
  );
});

test('merging spoiler statuses: review outranks silence but never outranks a spoiler flag', () => {
  assert.equal(mergeSpoilerStatus('reviewed-safe', 'unknown'), 'reviewed-safe');
  assert.equal(mergeSpoilerStatus('unknown', 'reviewed-safe'), 'reviewed-safe');
  assert.equal(mergeSpoilerStatus('reviewed-safe', 'contains-spoilers'), 'contains-spoilers');
  assert.equal(mergeSpoilerStatus('explicitly-marked', 'reviewed-safe'), 'explicitly-marked');
  assert.equal(mergeSpoilerStatus(undefined, undefined), 'unknown');
});

test('lore validator accepts reviewed-safe only with a meaningful review note', () => {
  const pack = structuredClone(ONE_PIECE_LORE_PACK) as LorePack;
  assert.equal(validateLorePack(pack).valid, true);

  const manga = pack.entities.find((e) => e.id === 'one-piece-manga');
  assert.ok(manga);
  manga.spoilerMetadata = { status: 'reviewed-safe' };
  const bare = validateLorePack(pack);
  assert.equal(bare.valid, false);
  assert.ok(bare.errors.some((e) => e.code === 'INVALID_SPOILER_METADATA'));
});

test('One Piece pack: reviewed-safe entries are the narrow reviewed set; story-sensitive entries are untouched', () => {
  const reviewedEntities = ONE_PIECE_LORE_PACK.entities
    .filter((e) => e.spoilerMetadata.status === 'reviewed-safe')
    .map((e) => e.id)
    .sort();
  assert.deepEqual(reviewedEntities, ['devil-fruits', 'eiichiro-oda', 'grand-line', 'one-piece-manga']);
  for (const e of ONE_PIECE_LORE_PACK.entities.filter((x) => x.spoilerMetadata.status === 'reviewed-safe')) {
    assert.ok((e.spoilerMetadata.scopeNote ?? '').length >= 20, `${e.id} needs a review note`);
  }
  const reviewedRelationships = ONE_PIECE_LORE_PACK.relationships
    .filter((r) => r.spoilerMetadata.status === 'reviewed-safe')
    .map((r) => r.id);
  assert.deepEqual(reviewedRelationships, ['op-rel-12']);

  const status = (id: string) => ONE_PIECE_LORE_PACK.entities.find((e) => e.id === id)?.spoilerMetadata.status;
  // previously flagged: never downgraded
  for (const id of ['monkey-d-luffy', 'four-emperors', 'thousand-sunny', 'void-century']) {
    assert.equal(status(id), 'contains-spoilers', `${id} must stay protected`);
  }
  // not reviewed: stay unknown rather than being called safe for convenience
  for (const id of ['roronoa-zoro', 'nami', 'straw-hat-pirates', 'world-government', 'haki', 'gomu-gomu-no-mi']) {
    assert.equal(status(id), 'unknown', `${id} must stay unreviewed`);
  }
});

test('Cautious mode offers reviewed entry points and protects everything unreviewed (curated + lore + Wikidata)', async () => {
  const dataset = await buildOnePieceDataset();
  const hidden = computeHiddenSpoilerIds({
    nodes: dataset.initialNodes,
    edges: dataset.initialEdges,
    policy: 'cautious',
    isFictionalContext: true,
  });

  const byTitle = (title: string) => dataset.initialNodes.find((n) => n.title === title);
  for (const safe of ['One Piece', 'Devil Fruits', 'Grand Line', 'Eiichiro Oda']) {
    const n = byTitle(safe);
    assert.ok(n, safe);
    assert.equal(n.spoilerStatus, 'reviewed-safe', `${safe} is reviewed`);
    assert.equal(hidden.hiddenNodeIds.has(n.id), false, `${safe} stays visible in Cautious`);
  }
  for (const protectedTitle of ['Haki', 'World Government', 'Yonko', 'Void Century', 'Straw Hat Pirates', 'Charlotte Kanten', 'Oide']) {
    const n = byTitle(protectedTitle);
    assert.ok(n, protectedTitle);
    assert.equal(hidden.hiddenNodeIds.has(n.id), true, `${protectedTitle} stays protected in Cautious`);
  }
  // the creator relationship (reviewed lore claim + Wikidata claim, grouped) is visible; spoiler edges are not
  const grouped = groupEquivalentRelationships(dataset.initialEdges);
  const afterGrouping = computeHiddenSpoilerIds({
    nodes: dataset.initialNodes,
    edges: grouped,
    policy: 'cautious',
    isFictionalContext: true,
  });
  const creator = grouped.find((e) => e.target === 'Q2010');
  assert.ok(creator);
  assert.equal(afterGrouping.hiddenEdgeIds.has(creator.id), false);
  assert.equal(afterGrouping.hiddenEdgeIds.has('e-op-vc'), true);
  assert.equal(afterGrouping.hiddenEdgeIds.has('e-op-df'), false);
});

test('a relationship is hidden when EITHER endpoint is hidden (no label leakage from the source side)', () => {
  const nodes = [
    node({ id: 'secret', spoilerStatus: 'contains-spoilers' }),
    node({ id: 'public', spoilerStatus: 'reviewed-safe' }),
  ];
  const edges = [
    edge({ id: 'out', source: 'secret', target: 'public', spoilerStatus: 'reviewed-safe', label: 'captain of' }),
    edge({ id: 'in', source: 'public', target: 'secret', spoilerStatus: 'reviewed-safe', label: 'rival of' }),
  ];
  const { hiddenEdgeIds } = computeHiddenSpoilerIds({ nodes, edges, policy: 'balanced', isFictionalContext: true });
  assert.deepEqual([...hiddenEdgeIds].sort(), ['in', 'out']);
  // individually revealing the node reveals its relationships' endpoint state, not unrelated ones
  const revealed = computeHiddenSpoilerIds({ nodes, edges, policy: 'balanced', isFictionalContext: true, revealedIds: new Set(['secret']) });
  assert.equal(revealed.hiddenEdgeIds.size, 0);
});

test('accessible names never contain hidden titles, labels or raw ids', () => {
  assert.equal(buildNodeAccessibleLabel({ title: 'Secret Heir', category: 'Character' }, true), HIDDEN_NODE_ARIA_LABEL);
  assert.equal(buildNodeAccessibleLabel({ title: 'Grand Line', category: 'Location' }, false), 'Grand Line, Location');

  const hidden = buildEdgeAccessibleLabels({ edge: { label: 'secret sibling of' }, sourceTitle: 'Secret Heir', targetTitle: 'Hero', isSpoilerHidden: true });
  assert.equal(hidden.description, HIDDEN_EDGE_ARIA_LABEL);
  for (const text of [hidden.description, hidden.inspect]) {
    assert.equal(/secret|heir|hero/i.test(text), false);
  }
  const visible = buildEdgeAccessibleLabels({ edge: { label: 'created by', groupedEdges: [edge({ id: '1', source: 'a', target: 'b' }), edge({ id: '2', source: 'a', target: 'b' })] }, sourceTitle: 'One Piece', targetTitle: 'Eiichiro Oda', isSpoilerHidden: false });
  assert.equal(visible.description, 'Relationship: One Piece created by Eiichiro Oda, supported by 2 claims');
  assert.match(visible.inspect, /^Inspect relationship:/);
});

test('reviewed-safe status is distinguishable from unreviewed and from spoiler-marked', () => {
  const labels = (['reviewed-safe', 'unknown', 'contains-spoilers', 'explicitly-marked'] as const).map(
    (s) => describeSpoilerStatus(s).label
  );
  assert.equal(new Set(labels).size, 4);
  assert.equal(describeSpoilerStatus(undefined).tone, 'unreviewed');
  assert.equal(describeSpoilerStatus('reviewed-safe').tone, 'reviewed-safe');
  assert.equal(describeSpoilerStatus('contains-spoilers').tone, 'spoiler');
  assert.match(describeSpoilerStatus('unknown').description, /unknown/i);
});

test('Cautious mode shows reviewed wording instead of unreviewed live text; other policies show live text', () => {
  const base = { spoilerStatus: 'reviewed-safe' as const, summary: 'LIVE text with plot details', reviewedSummary: 'Reviewed premise text.' };
  assert.deepEqual(selectSpoilerSafeSummary({ ...base, policy: 'cautious' }), {
    text: 'Reviewed premise text.',
    isReviewedSubstitute: true,
  });
  assert.equal(selectSpoilerSafeSummary({ ...base, policy: 'balanced' }).text, 'LIVE text with plot details');
  assert.equal(selectSpoilerSafeSummary({ ...base, policy: 'unrestricted' }).text, 'LIVE text with plot details');
  // not a fictional context: nothing to substitute
  assert.equal(selectSpoilerSafeSummary({ ...base, policy: 'cautious', isFictionalContext: false }).text, 'LIVE text with plot details');
  // unreviewed status is never given a reviewed substitute
  assert.equal(selectSpoilerSafeSummary({ ...base, spoilerStatus: 'unknown', policy: 'cautious' }).isReviewedSubstitute, false);
});

test('expanding a reviewed node does not downgrade its review; spoiler flags are never downgraded', () => {
  const nodes = [node({ id: 'Q1', title: 'Root', spoilerStatus: 'reviewed-safe', mode: 'fictional' })];
  const expanded = applyAsyncExpansionResult({
    currentNodes: nodes,
    currentEdges: [],
    sourceNodeId: 'Q1',
    wikidataEnrichment: { ...onePieceEnrichment(), entity: { ...onePieceEnrichment().entity, id: 'Q1' } },
  });
  assert.equal(expanded.nodes.find((n) => n.id === 'Q1')?.spoilerStatus, 'reviewed-safe');

  const flagged = [node({ id: 'Q1', title: 'Root', spoilerStatus: 'contains-spoilers', mode: 'fictional' })];
  const expandedFlagged = applyAsyncExpansionResult({
    currentNodes: flagged,
    currentEdges: [],
    sourceNodeId: 'Q1',
    wikidataEnrichment: { ...onePieceEnrichment(), entity: { ...onePieceEnrichment().entity, id: 'Q1' } },
  });
  assert.equal(expandedFlagged.nodes.find((n) => n.id === 'Q1')?.spoilerStatus, 'contains-spoilers');
});

test('UI: Cautious info panel shows reviewed text only, labels the status and keeps live text out of the markup', async () => {
  const { TopicInfoPanel } = await loadUiComponents();
  const reviewedNode = node({
    id: 'Q1',
    title: 'Grand Line',
    category: 'Location',
    summary: 'LIVE WIKIPEDIA SUMMARY MENTIONING A PLOT TWIST',
    reviewedSummary: 'Equatorial ocean current with erratic weather.',
    spoilerStatus: 'reviewed-safe',
    spoilerReviewNote: 'Reviewed premise-level setting only.',
    fictionalCategory: 'Location',
    mode: 'fictional',
  });
  const render = (policy: string) =>
    renderToStaticMarkup(
      React.createElement(TopicInfoPanel, {
        selectedNode: reviewedNode,
        connectedEntries: [],
        canExpand: false,
        expansionStatus: 'unexpanded',
        onExpandNode: () => {},
        onSelectNode: () => {},
        spoilerPolicy: policy,
        isFictionalContext: true,
        onClose: () => {},
      })
    );

  const cautious = render('cautious');
  assert.ok(cautious.includes('Equatorial ocean current with erratic weather.'));
  assert.equal(cautious.includes('PLOT TWIST'), false);
  assert.ok(cautious.includes('Reviewed spoiler-safe'));
  assert.ok(cautious.includes('Reviewed premise-level setting only.'));

  const balanced = render('balanced');
  assert.ok(balanced.includes('PLOT TWIST'));
});

test('UI: relationship inspection lists every grouped claim and redacts a hidden source title', async () => {
  const { TopicInfoPanel } = await loadUiComponents();
  const dataset = await buildOnePieceDataset();
  const grouped = groupEquivalentRelationships(dataset.initialEdges);
  const creator = grouped.find((e) => e.target === 'Q2010');
  assert.ok(creator);
  const source = dataset.initialNodes.find((n) => n.id === creator.source);
  const target = dataset.initialNodes.find((n) => n.id === creator.target);
  assert.ok(source && target);

  const html = renderToStaticMarkup(
    React.createElement(TopicInfoPanel, {
      selectedNode: source,
      selectedEdge: creator,
      edgeSourceNode: source,
      edgeTargetNode: target,
      connectedEntries: [],
      canExpand: false,
      expansionStatus: 'unexpanded',
      onExpandNode: () => {},
      onSelectNode: () => {},
      hiddenSpoilerNodeIds: new Set<string>(),
      onClose: () => {},
    })
  );
  assert.ok(html.includes('Evidence &amp; Provenance · 2 claims'));
  assert.ok(html.includes('lore:created_by'));
  assert.ok(html.includes('P50'));
  assert.ok(html.includes('Continuity:'));

  const redacted = renderToStaticMarkup(
    React.createElement(TopicInfoPanel, {
      selectedNode: source,
      selectedEdge: creator,
      edgeSourceNode: source,
      edgeTargetNode: target,
      connectedEntries: [],
      canExpand: false,
      expansionStatus: 'unexpanded',
      onExpandNode: () => {},
      onSelectNode: () => {},
      hiddenSpoilerNodeIds: new Set<string>([source.id]),
      onClose: () => {},
    })
  );
  assert.equal(redacted.includes('>One Piece<'), false, 'hidden source title must not be rendered');
  assert.ok(redacted.includes('Spoiler hidden'));
});

test('UI: search suggestions mark reviewed entries, keep unreviewed ones protected in Cautious mode', async () => {
  const { SearchSuggestions } = await loadUiComponents();
  const results: KnowledgeSearchResult[] = [
    { id: 'lore:one-piece:grand-line', title: 'Grand Line', description: 'Reviewed premise description', provider: 'lore-pack', spoilerStatus: 'reviewed-safe' },
    { id: 'lore:one-piece:nami', title: 'Nami', description: 'Navigator of the crew', provider: 'lore-pack', spoilerStatus: 'unknown' },
  ];
  const html = renderToStaticMarkup(
    React.createElement(SearchSuggestions, {
      query: 'o', results, isLoading: false, error: null, activeIndex: -1,
      spoilerPolicy: 'cautious', isFictionalMode: true, onSelect: () => {}, onRetry: () => {},
    })
  );
  assert.ok(html.includes('Reviewed safe'));
  assert.ok(html.includes('Reviewed premise description'));
  assert.equal(html.includes('Navigator of the crew'), false);
  assert.ok(html.includes('Preview hidden by cautious spoiler policy'));
});

// ---------------------------------------------------------------------------------------------------------
// Task 4 — search recovery
// ---------------------------------------------------------------------------------------------------------

function topic(overrides: Partial<KnowledgeTopic> = {}): KnowledgeTopic {
  return {
    id: 'wiki:1',
    title: 'Example',
    summary: 's',
    category: 'c',
    mode: 'real-world',
    sources: [],
    ...overrides,
  } as KnowledgeTopic;
}

function fakeProvider(opts: {
  title?: () => Promise<KnowledgeTopic>;
  search?: () => Promise<KnowledgeSearchResult[]>;
}) {
  const calls = { title: 0, search: 0 };
  return {
    calls,
    provider: {
      getTopicByTitle: async () => {
        calls.title += 1;
        if (!opts.title) throw new Error('title lookup not expected');
        return opts.title();
      },
      searchTopics: async () => {
        calls.search += 1;
        if (!opts.search) throw new Error('search not expected');
        return opts.search();
      },
    },
  };
}

const notFound = () => Promise.reject(new KnowledgeProviderError('NOT_FOUND', 'nope', 404));
const result = (id: string, title: string, extra: Partial<KnowledgeSearchResult> = {}): KnowledgeSearchResult => ({
  id, title, provider: 'wikipedia', ...extra,
});

test('confirmed no-match: title 404 AND empty search → no-match, query preserved, not retryable', async () => {
  const { provider } = fakeProvider({ title: notFound, search: async () => [] });
  const outcome = await lookupTopicWithRecovery({ provider, query: 'zzzqx nonsense' });
  assert.equal(outcome.status, 'failed');
  if (outcome.status !== 'failed') return;
  assert.equal(outcome.failure.kind, 'no-match');
  assert.equal(outcome.failure.query, 'zzzqx nonsense');
  assert.equal(outcome.failure.retryable, false);
  assert.equal(isTemporaryLookupFailure(outcome.failure.kind), false);
  assert.match(outcome.failure.message, /zzzqx nonsense/);
});

test('no exact title but related results → suggestions (not a dead end)', async () => {
  const { provider } = fakeProvider({ title: notFound, search: async () => [result('wiki:2', 'One Piece')] });
  const outcome = await lookupTopicWithRecovery({ provider, query: 'one pice' });
  assert.equal(outcome.status, 'failed');
  if (outcome.status !== 'failed') return;
  assert.equal(outcome.failure.kind, 'suggestions');
  assert.equal(outcome.failure.suggestions[0].title, 'One Piece');
});

test('provider unavailability is never reported as proof the topic does not exist', async () => {
  // title 404, but the confirming search is offline → temporary, NOT no-match
  const offlineSearch = fakeProvider({ title: notFound, search: () => Promise.reject(new KnowledgeProviderError('OFFLINE', 'offline')) });
  const a = await lookupTopicWithRecovery({ provider: offlineSearch.provider, query: 'hades' });
  assert.equal(a.status === 'failed' && a.failure.kind, 'offline');
  assert.equal(a.status === 'failed' && a.failure.retryable, true);

  const cases: Array<[KnowledgeProviderError, string]> = [
    [new KnowledgeProviderError('OFFLINE', 'x'), 'offline'],
    [new KnowledgeProviderError('TIMEOUT', 'x'), 'timeout'],
    [new KnowledgeProviderError('RATE_LIMITED', 'x', 429), 'rate-limited'],
    [new KnowledgeProviderError('HTTP_ERROR', 'x', 503), 'upstream-error'],
    [new KnowledgeProviderError('INVALID_RESPONSE', 'x'), 'upstream-error'],
  ];
  for (const [error, expectedKind] of cases) {
    const { provider, calls } = fakeProvider({ title: () => Promise.reject(error) });
    const outcome = await lookupTopicWithRecovery({ provider, query: 'anything' });
    assert.equal(outcome.status === 'failed' && outcome.failure.kind, expectedKind);
    assert.equal(outcome.status === 'failed' && outcome.failure.retryable, true);
    assert.equal(calls.search, 0, 'a transport failure must not trigger a "no match" conclusion');
    assert.match(outcome.status === 'failed' ? outcome.failure.message : '', expectedKind === 'offline' || expectedKind === 'rate-limited' ? /./ : /does not mean/);
  }
});

test('disambiguation: real candidates are offered, the disambiguation page itself is excluded', async () => {
  const disambig = topic({ id: 'wiki:99', title: 'Mercury', isDisambiguation: true });
  const { provider } = fakeProvider({
    title: async () => disambig,
    search: async () => [result('wiki:99', 'Mercury', { isDisambiguation: true }), result('wiki:5', 'Mercury (planet)'), result('wiki:6', 'Mercury (element)')],
  });
  const outcome = await lookupTopicWithRecovery({ provider, query: 'Mercury' });
  assert.equal(outcome.status === 'failed' && outcome.failure.kind, 'disambiguation');
  assert.deepEqual(
    outcome.status === 'failed' ? outcome.failure.suggestions.map((s) => s.title) : [],
    ['Mercury (planet)', 'Mercury (element)']
  );

  // with no better candidates the disambiguation page is still usable
  const sole = fakeProvider({ title: async () => disambig, search: async () => [result('wiki:99', 'Mercury', { isDisambiguation: true })] });
  assert.equal((await lookupTopicWithRecovery({ provider: sole.provider, query: 'Mercury' })).status, 'found');
});

test('a normal hit is returned untouched; aborts propagate; id lookups classify 404 vs temporary', async () => {
  const hit = topic({ title: 'One Piece' });
  const { provider, calls } = fakeProvider({ title: async () => hit });
  const outcome = await lookupTopicWithRecovery({ provider, query: 'One Piece' });
  assert.equal(outcome.status === 'found' && outcome.topic.title, 'One Piece');
  assert.equal(calls.search, 0);

  const aborted = fakeProvider({ title: () => Promise.reject(new KnowledgeProviderError('ABORTED', 'aborted')) });
  await assert.rejects(() => lookupTopicWithRecovery({ provider: aborted.provider, query: 'x' }), /aborted/);

  assert.equal(classifyLookupError(new KnowledgeProviderError('NOT_FOUND', 'x', 404), '').kind, 'no-match');
  assert.equal(classifyLookupError(new KnowledgeProviderError('TIMEOUT', 'x'), '').kind, 'timeout');
  assert.equal(classifyLookupError(new Error('boom'), 'q').kind, 'upstream-error');
});

test('curated alternatives are relevant to the query, with an honest fallback', () => {
  const relevant = findCuratedAlternatives({ query: 'one piece pirates', topics: SAMPLE_TOPICS, mode: 'fictional' });
  assert.equal(relevant.isRelevant, true);
  assert.equal(relevant.topics[0].id, 'one-piece');
  assert.ok(relevant.topics.every((t) => t.mode === 'fictional'));

  const none = findCuratedAlternatives({ query: 'qqqq zzzz', topics: SAMPLE_TOPICS, mode: 'real-world' });
  assert.equal(none.isRelevant, false);
  assert.ok(none.topics.length > 0 && none.topics.every((t) => t.mode === 'real-world'));
});

test('UI: no-match recovery keeps the query editable, makes "Edit search" primary and offers no generic Retry', async () => {
  const { TopicLookupRecovery } = await loadUiComponents();
  const base = {
    curatedAlternatives: SAMPLE_TOPICS.slice(0, 2),
    curatedAreRelevant: false,
    spoilerPolicy: 'balanced',
    isFictionalMode: false,
    onSubmitSearch: () => {},
    onSelectSuggestion: () => {},
    onSelectCurated: () => {},
    onRetry: () => {},
  };
  const noMatch = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(TopicLookupRecovery, {
        ...base,
        failure: { kind: 'no-match', query: 'zzzqx "nonsense"', message: 'No match.', retryable: false, suggestions: [] },
      })
    )
  );
  assert.ok(noMatch.includes('No match found'));
  assert.ok(noMatch.includes('Edit search'));
  assert.equal(/>\s*Retry\s*</.test(noMatch.replace(/<[^>]+>/g, '>$&<')), false, 'no generic Retry for a confirmed no-match');
  assert.equal(noMatch.includes('Retry'), false);
  assert.ok(noMatch.includes('value="zzzqx &quot;nonsense&quot;"'), 'query is preserved in the editable field');
  assert.ok(noMatch.includes('Curated offline topics'));

  const temporary = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(TopicLookupRecovery, {
        ...base,
        failure: { kind: 'timeout', query: 'hades', message: 'Slow.', retryable: true, suggestions: [] },
      })
    )
  );
  assert.ok(temporary.includes('Retry'));
  assert.ok(temporary.indexOf('Retry') < temporary.indexOf('Edit search'), 'Retry leads for temporary failures');
  assert.ok(temporary.includes('value="hades"'));
});

// ---------------------------------------------------------------------------------------------------------
// Tasks 5 & 6 — edge routing and semantic zoom
// ---------------------------------------------------------------------------------------------------------

const rect = (x: number, y: number, width = 200, height = 76): Rect => ({ x, y, width, height });

test('a lone edge with a clear path stays straight with its label at the midpoint', () => {
  const g = computeEdgeGeometry({
    sourceRect: rect(0, -38),
    targetRect: rect(800, -38),
    obstacles: [],
    parallelIndex: 0,
    parallelCount: 1,
    isReversed: false,
    labelSize: estimateLabelSize('created by'),
  });
  assert.equal(g.control, null);
  assert.equal(g.detoured, false);
  assert.match(g.path, / L /);
  assert.ok(Math.abs(g.label.x - (g.start.x + g.end.x) / 2) < 0.001);
  assert.ok(Math.abs(g.label.y) < 0.001);
});

test('an unrelated node on the line bends the route around it; the arrow still lands on the target', () => {
  const blocker = rect(450, -38, 100, 76);
  const input = {
    sourceRect: rect(0, -38),
    targetRect: rect(800, -38),
    obstacles: [blocker],
    parallelIndex: 0,
    parallelCount: 1,
    isReversed: false,
    labelSize: estimateLabelSize('powered by'),
  };
  const straight = computeEdgeGeometry({ ...input, obstacles: [] });
  assert.equal(routeHitsObstacle(straight.start, straight.end, null, [blocker]), true, 'precondition: straight line crosses');

  const routed = computeEdgeGeometry(input);
  assert.equal(routed.detoured, true);
  assert.ok(routed.control);
  assert.equal(routeHitsObstacle(routed.start, routed.end, routed.control, [blocker]), false);
  assert.match(routed.path, / Q /);
  // arrowhead tip is exactly the path end (direction preserved)
  assert.ok(routed.arrowPoints.startsWith(`${routed.end.x},${routed.end.y} `));
  // the label sits on the bent path, clear of the blocker
  assert.equal(rectsOverlap(inflateRect({ x: routed.label.x - 20, y: routed.label.y - 10, width: 40, height: 20 }, 0), blocker), false);
});

test('labels slide off unrelated nodes instead of rendering underneath them', () => {
  // Routes keep 10px clear of nodes, but a label chip reaches ~13px from the line: a node 12px away leaves the
  // line alone yet would sit under the chip at the midpoint.
  const blocker = rect(540, -90, 120, 78); // spans the midpoint (x≈600); bottom edge 12px above the line
  const input = {
    sourceRect: rect(0, -38),
    targetRect: rect(1000, -38),
    obstacles: [blocker],
    parallelIndex: 0,
    parallelCount: 1,
    isReversed: false,
    labelSize: estimateLabelSize('created by'),
  };
  const g = computeEdgeGeometry(input);
  assert.equal(g.control, null, 'the line did not need to bend');
  const mid = (g.start.x + g.end.x) / 2;
  const chip: Rect = { x: g.label.x - input.labelSize.width / 2, y: g.label.y - input.labelSize.height / 2, width: input.labelSize.width, height: input.labelSize.height };
  assert.notEqual(Math.round(g.label.x), Math.round(mid), 'label moved off the midpoint');
  assert.equal(rectsOverlap(chip, blocker), false);
});

test('parallel edges keep their fan-out and incremental behaviour (no obstacle logic applied to them)', () => {
  const base = {
    sourceRect: rect(0, -38),
    targetRect: rect(600, -38),
    obstacles: [rect(250, -38, 100, 76)],
    parallelCount: 3,
    isReversed: false,
    labelSize: estimateLabelSize('x'),
  };
  const geometries = [0, 1, 2].map((parallelIndex) => computeEdgeGeometry({ ...base, parallelIndex }));
  const controls = geometries.map((g) => g.control);
  assert.ok(controls.every(Boolean));
  assert.ok(geometries.every((g) => !g.detoured));
  // 58px spacing between neighbours, symmetric about the centre line
  const ys = controls.map((c) => (c as { y: number }).y);
  assert.ok(Math.abs(Math.abs(ys[1] - ys[0]) - 58) < 0.001);
  assert.ok(Math.abs(Math.abs(ys[2] - ys[1]) - 58) < 0.001);
  assert.ok(Math.abs(ys[1]) < 0.001);
});

// Node rectangles captured from the running app (Artificial Intelligence graph after four expansions, 27 nodes).
const CROWDED_LAYOUT: Record<string, Rect> = {
  core: rect(363, 353, 228, 86), turing: rect(160, 97), attention: rect(659, 242), alignment: rect(600, 565),
  philosophy: rect(444, 681), psychology: rect(99, 241), cs: rect(223, 534), maths: rect(206, 661),
  ml: rect(541, 129), connectionism: rect(400, 13), reasoning: rect(681, 415), emerging: rect(50, 416),
  compSci: rect(-95, 102), crypto: rect(-55, -41), cryptography: rect(126, -156), logic: rect(401, -150),
  newman: rect(361, -289), encoder: rect(660, -13), decoder: rect(892, 139), dlm: rect(910, 285),
  ann: rect(965, 400), swArch: rect(967, 549), humanities: rect(694, 729), philMaths: rect(626, 860, 200, 87),
  philMind: rect(355, 920), knowledge: rect(115, 786), discipline: rect(85, 927),
};

function routeFor(source: string, target: string, withObstacles = true) {
  const obstacles = withObstacles
    ? Object.entries(CROWDED_LAYOUT).filter(([id]) => id !== source && id !== target).map(([, r]) => r)
    : [];
  const g = computeEdgeGeometry({
    sourceRect: CROWDED_LAYOUT[source], targetRect: CROWDED_LAYOUT[target], obstacles,
    parallelIndex: 0, parallelCount: 1, isReversed: false, labelSize: estimateLabelSize('has part(s)'),
  });
  const all = Object.entries(CROWDED_LAYOUT).filter(([id]) => id !== source && id !== target).map(([, r]) => r);
  return { g, crossesBody: routeHitsObstacle(g.start, g.end, g.control, all, 0) };
}

test('crowded real layout: a route that can be cleared is cleared; the rest are never made worse', () => {
  const straight = routeFor('attention', 'ann', false);
  assert.equal(straight.crossesBody, true, 'precondition: the straight line crosses a node body');
  const routed = routeFor('attention', 'ann');
  assert.equal(routed.g.detoured, true);
  assert.equal(routed.crossesBody, false);

  for (const [s, t] of [['turing', 'newman'], ['turing', 'maths'], ['philosophy', 'logic']] as const) {
    const before = routeFor(s, t, false);
    const after = routeFor(s, t);
    // never introduces a crossing that the straight line did not have
    assert.ok(!(after.crossesBody && !before.crossesBody), `${s}→${t} must not get worse`);
  }
});

test('routing never makes a route worse: a body-clear straight line stays body-clear (seeded layouts)', () => {
  let seed = 20260612;
  const rand = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  let detours = 0;
  for (let i = 0; i < 400; i++) {
    const source = rect(0, 0);
    const target = rect(300 + rand() * 700, (rand() - 0.5) * 600);
    const obstacles = Array.from({ length: 1 + Math.floor(rand() * 7) }, () =>
      rect(100 + rand() * 900, (rand() - 0.5) * 700, 100 + rand() * 120, 60 + rand() * 40)
    ).filter((o) => !rectsOverlap(o, source) && !rectsOverlap(o, target));
    const input = { sourceRect: source, targetRect: target, obstacles, parallelIndex: 0, parallelCount: 1, isReversed: false, labelSize: estimateLabelSize('x') };
    const straight = computeEdgeGeometry({ ...input, obstacles: [] });
    const routed = computeEdgeGeometry(input);
    const straightCrosses = routeHitsObstacle(straight.start, straight.end, null, obstacles, 0);
    const routedCrosses = routeHitsObstacle(routed.start, routed.end, routed.control, obstacles, 0);
    if (!straightCrosses) assert.equal(routedCrosses, false, `layout ${i}: a clear line must stay clear`);
    if (routed.detoured) {
      detours += 1;
      // gentle bends only: peak deflection never exceeds the larger of 132px or 40% of the edge length
      const dist = Math.hypot(target.x - source.x, target.y - source.y);
      const mid = { x: (source.x + target.x) / 2 + 100, y: (source.y + target.y) / 2 + 38 };
      const control = routed.control as { x: number; y: number };
      assert.ok(Math.hypot(control.x - mid.x, control.y - mid.y) / 2 <= Math.max(132, dist * 0.4) + 1);
    }
  }
  assert.ok(detours > 20, 'the layouts must actually exercise detouring');
});

test('zoom bands: thresholds at 50% and 80% with hysteresis (no flicker)', () => {
  assert.equal(initialZoomBand(0.35), 'low');
  assert.equal(initialZoomBand(0.49), 'low');
  assert.equal(initialZoomBand(0.5), 'mid');
  assert.equal(initialZoomBand(0.79), 'mid');
  assert.equal(initialZoomBand(0.8), 'high');
  assert.equal(initialZoomBand(1.75), 'high');

  // hovering around the 50% threshold changes the band at most once
  let band: ZoomBand = 'low';
  const changes: ZoomBand[] = [];
  for (const zoom of [0.49, 0.5, 0.51, 0.49, 0.5, 0.51, 0.505, 0.495, 0.5]) {
    const next = nextZoomBand(band, zoom);
    if (next !== band) changes.push(next);
    band = next;
  }
  assert.deepEqual(changes, [], 'stays low until clearly past the threshold');
  assert.equal(nextZoomBand('low', 0.53), 'mid');
  assert.equal(nextZoomBand('mid', 0.49), 'mid');
  assert.equal(nextZoomBand('mid', 0.47), 'low');
  assert.equal(nextZoomBand('mid', 0.81), 'mid');
  assert.equal(nextZoomBand('mid', 0.83), 'high');
  assert.equal(nextZoomBand('high', 0.79), 'high');
  assert.equal(nextZoomBand('high', 0.77), 'mid');
  // large jumps (fit-to-view, reset) cross several bands at once
  assert.equal(nextZoomBand('low', 1), 'high');
  assert.equal(nextZoomBand('high', 0.35), 'low');
});

test('label visibility: <50% hides ordinary & highlighted labels, 50–80% shows active/highlighted only, >80% shows all; selected is always inspectable', () => {
  const inactive = { isSelected: false, isHighlighted: false, isHovered: false, isFocused: false };
  assert.equal(getEdgeLabelVisibility({ band: 'low', ...inactive }), 'hidden');
  assert.equal(getEdgeLabelVisibility({ band: 'mid', ...inactive }), 'hidden');
  assert.equal(getEdgeLabelVisibility({ band: 'high', ...inactive }), 'full');

  // connected to the selection: hidden in overview (<50%), full in normal exploration (50–80%)
  assert.equal(getEdgeLabelVisibility({ band: 'low', ...inactive, isHighlighted: true }), 'hidden');
  assert.equal(getEdgeLabelVisibility({ band: 'mid', ...inactive, isHighlighted: true }), 'full');

  // spoiler placeholders drop out when zoomed out or ordinary mid-zoom — unless selected or focused
  assert.equal(getEdgeLabelVisibility({ band: 'low', ...inactive, isHighlighted: true, isPlaceholder: true }), 'hidden');
  assert.equal(getEdgeLabelVisibility({ band: 'low', ...inactive, isHighlighted: true, isPlaceholder: true, isSelected: true }), 'full');
  assert.equal(getEdgeLabelVisibility({ band: 'low', ...inactive, isPlaceholder: true, isFocused: true }), 'full');
  assert.equal(getEdgeLabelVisibility({ band: 'mid', ...inactive, isHighlighted: true, isPlaceholder: true }), 'hidden');
  assert.equal(getEdgeLabelVisibility({ band: 'mid', ...inactive, isPlaceholder: true, isSelected: true }), 'full');

  for (const band of ['low', 'mid', 'high'] as const) {
    assert.equal(getEdgeLabelVisibility({ band, ...inactive, isSelected: true }), 'full');
    assert.equal(getEdgeLabelVisibility({ band, ...inactive, isHovered: true }), 'full');
    // keyboard focus reveals a hidden label, so it stays reachable without a pointer
    assert.equal(getEdgeLabelVisibility({ band, ...inactive, isFocused: true }), 'full');
  }
});
