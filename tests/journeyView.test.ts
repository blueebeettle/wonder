/**
 * Stage 3F.2 — the Journey view's data model and rendering.
 *
 * The Journey view is a second *presentation* of the workspace's shared state. These tests run it through the same
 * pure pipeline the workspace uses (relationship grouping → perspective/category filter → spoiler hiding) and
 * check that:
 *   - its cards agree with the graph's "Connected in Graph" list for the same state,
 *   - it never exposes a hidden title, summary, category, relationship label, id or aria-label,
 *   - reveals made anywhere apply to it, and filters hide the same things,
 *   - partial / loading / failed / filtered / unexplored states are described honestly,
 *   - it reads freshness and summary rules from the same resolver as the info panel.
 *
 * Rendering is server-side (`renderToStaticMarkup`); the real workspace's behaviour while the view switches is
 * verified in a browser, not here.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { createServer } from 'vite';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  HIDDEN_RELATIONSHIP_LABEL,
  HIDDEN_TOPIC_TITLE,
  PARTIAL_CONNECTIONS_MESSAGE,
  buildJourneyBreadcrumbs,
  buildJourneyConnections,
  describeJourneyConnections,
} from '../src/services/knowledge/journeyModel.ts';
import {
  buildConnectedEntries,
  filterGraphByPerspectiveAndCategory,
  type GraphCategoryFilter,
} from '../src/services/knowledge/graphFilters.ts';
import { groupEquivalentRelationships } from '../src/services/knowledge/relationshipGrouping.ts';
import { computeHiddenSpoilerIds } from '../src/services/knowledge/spoilerPolicy.ts';
import { resolveTopicPresentation } from '../src/services/knowledge/topicPresentation.ts';
import type { WikidataPanelState } from '../src/types/explore.ts';
import type { GraphConceptNode, GraphRelationshipEdge } from '../src/types/graph.ts';
import type {
  ExplorationPerspective,
  KnowledgeTopic,
  SpoilerPolicy,
  WikidataEnrichmentResult,
} from '../src/types/knowledge.ts';

// ---------------------------------------------------------------------------------------------------------
// Fixtures: a small fictional universe with one safe, one spoiler-marked and one unreviewed topic
// ---------------------------------------------------------------------------------------------------------

const SECRET_TITLE = 'Secret Traitor';
const SECRET_SUMMARY = 'He betrays the whole crew in the finale.';
const SECRET_CATEGORY = 'Hidden-Category-Marker';
const SECRET_RELATION = 'betrayed-by-marker';
const UNREVIEWED_TITLE = 'Unreviewed Crew';

function node(overrides: Partial<GraphConceptNode> & { id: string }): GraphConceptNode {
  return {
    title: overrides.id,
    category: 'Unknown',
    summary: '',
    mode: 'fictional',
    ...overrides,
  } as GraphConceptNode;
}

function edge(
  overrides: Partial<GraphRelationshipEdge> & { id: string; source: string; target: string }
): GraphRelationshipEdge {
  return { label: 'rel', ...overrides };
}

const NODES: GraphConceptNode[] = [
  node({
    id: 'root',
    title: 'Root Saga',
    category: 'Core Topic',
    summary: 'The saga everything starts from.',
    spoilerStatus: 'reviewed-safe',
    fictionalCategory: 'Creative Work',
    classification: 'fictional-work',
  }),
  node({
    id: 'safe',
    title: 'Safe Island',
    category: 'Location',
    summary: 'A quiet harbour town.',
    spoilerStatus: 'reviewed-safe',
    fictionalCategory: 'Location',
  }),
  node({
    id: 'spoil',
    title: SECRET_TITLE,
    category: SECRET_CATEGORY,
    summary: SECRET_SUMMARY,
    spoilerStatus: 'contains-spoilers',
    fictionalCategory: 'Character',
  }),
  node({
    id: 'unk',
    title: UNREVIEWED_TITLE,
    category: 'Faction',
    summary: 'Unreviewed live text.',
    // No spoilerStatus: unknown. Hidden under Cautious only.
    fictionalCategory: 'Faction',
  }),
];

const EDGES: GraphRelationshipEdge[] = [
  edge({ id: 'e-root-safe-1', source: 'root', target: 'safe', label: 'set in' }),
  edge({ id: 'e-root-safe-2', source: 'root', target: 'safe', label: 'features' }),
  edge({ id: 'e-root-spoil', source: 'root', target: 'spoil', label: SECRET_RELATION }),
  edge({ id: 'e-unk-root', source: 'unk', target: 'root', label: 'crew of' }),
  edge({ id: 'e-safe-spoil', source: 'safe', target: 'spoil', label: 'home of' }),
];

interface DerivedState {
  nodes: GraphConceptNode[];
  allEdges: GraphRelationshipEdge[];
  visibleNodes: GraphConceptNode[];
  visibleEdges: GraphRelationshipEdge[];
  hiddenSpoilerNodeIds: Set<string>;
  hiddenSpoilerEdgeIds: Set<string>;
  spoilerPolicy: SpoilerPolicy;
}

/** The same derivation the workspace performs, from the shared state the two views read. */
function derive(
  params: {
    policy?: SpoilerPolicy;
    revealed?: string[];
    perspective?: ExplorationPerspective;
    category?: GraphCategoryFilter;
    nodes?: GraphConceptNode[];
    edges?: GraphRelationshipEdge[];
  } = {}
): DerivedState {
  const nodes = params.nodes ?? NODES;
  const policy = params.policy ?? 'balanced';
  const allEdges = groupEquivalentRelationships(params.edges ?? EDGES);
  const { visibleNodes, visibleEdges } = filterGraphByPerspectiveAndCategory({
    nodes,
    edges: allEdges,
    rootTopicId: 'root',
    perspective: params.perspective ?? 'all',
    categoryFilter: params.category ?? 'all',
    rootClassification: 'fictional-work',
  });
  const { hiddenNodeIds, hiddenEdgeIds } = computeHiddenSpoilerIds({
    nodes,
    edges: allEdges,
    policy,
    revealedIds: new Set(params.revealed ?? []),
    isFictionalContext: true,
  });
  return {
    nodes,
    allEdges,
    visibleNodes,
    visibleEdges,
    hiddenSpoilerNodeIds: hiddenNodeIds,
    hiddenSpoilerEdgeIds: hiddenEdgeIds,
    spoilerPolicy: policy,
  };
}

function connectionsFor(state: DerivedState, topicId = 'root') {
  return buildJourneyConnections({
    topicId,
    visibleNodes: state.visibleNodes,
    visibleEdges: state.visibleEdges,
    hiddenNodeIds: state.hiddenSpoilerNodeIds,
    hiddenEdgeIds: state.hiddenSpoilerEdgeIds,
    spoilerPolicy: state.spoilerPolicy,
    isFictionalContext: true,
  });
}

// ---------------------------------------------------------------------------------------------------------
// Journey cards vs the graph's connected list (one shared state, two presentations)
// ---------------------------------------------------------------------------------------------------------

test('cards are grouped per connected topic: several relationships to one topic make one card', () => {
  const cards = connectionsFor(derive());
  const safe = cards.find((c) => c.nodeId === 'safe');
  assert.ok(safe);
  assert.deepEqual(
    safe.relations.map((r) => r.label).sort(),
    ['features', 'set in']
  );
  assert.equal(cards.filter((c) => c.nodeId === 'safe').length, 1);
});

test('the Journey card set equals the topics in the graph "Connected in Graph" list for the same state', () => {
  for (const policy of ['cautious', 'balanced', 'unrestricted'] as const) {
    const state = derive({ policy });
    const graphTopicIds = new Set(
      buildConnectedEntries('root', state.visibleNodes, state.visibleEdges).map((e) => e.node.id)
    );
    const journeyTopicIds = new Set(connectionsFor(state).map((c) => c.nodeId));
    assert.deepEqual([...journeyTopicIds].sort(), [...graphTopicIds].sort(), `policy ${policy}`);
    // Every relationship the graph list has is on exactly one card.
    const graphEdgeIds = buildConnectedEntries('root', state.visibleNodes, state.visibleEdges)
      .map((e) => e.edgeId)
      .sort();
    const journeyEdgeIds = connectionsFor(state)
      .flatMap((c) => c.relations.map((r) => r.edgeId))
      .sort();
    assert.deepEqual(journeyEdgeIds, graphEdgeIds, `policy ${policy}`);
  }
});

test('direction is read from the current topic: outgoing for "root → x", incoming for "x → root"', () => {
  const cards = connectionsFor(derive({ policy: 'unrestricted' }));
  assert.equal(cards.find((c) => c.nodeId === 'safe')?.relations[0].direction, 'outgoing');
  assert.equal(cards.find((c) => c.nodeId === 'unk')?.relations[0].direction, 'incoming');
  // The same edge seen from the other end flips direction.
  const fromSafe = connectionsFor(derive({ policy: 'unrestricted' }), 'safe');
  assert.equal(fromSafe.find((c) => c.nodeId === 'root')?.relations[0].direction, 'incoming');
});

test('grouped equivalent claims become one relation that still counts every original claim', () => {
  const nodes = [NODES[0], node({ id: 'author', title: 'The Author', category: 'Person', summary: 'Writes.', spoilerStatus: 'reviewed-safe', fictionalCategory: 'Character' })];
  const edges = [
    edge({ id: 'lore-claim', source: 'root', target: 'author', label: 'created by', propertyId: 'lore:created_by', spoilerStatus: 'reviewed-safe' }),
    edge({ id: 'wd-claim', source: 'root', target: 'author', label: 'author', propertyId: 'P50', spoilerStatus: 'reviewed-safe' }),
  ];
  const state = derive({ nodes, edges, policy: 'unrestricted' });
  assert.equal(state.allEdges.length, 1, 'the two equivalent claims are grouped for display');
  const card = connectionsFor(state).find((c) => c.nodeId === 'author');
  assert.ok(card);
  assert.equal(card.relations.length, 1);
  assert.equal(card.relations[0].evidenceCount, 2, 'both original claims stand behind the one relation');
  assert.equal(card.relations[0].label, 'created by', 'the lore-pack claim supplies the label');
});

test('a spoiler flag on any grouped claim protects the whole relation', () => {
  const nodes = [NODES[0], node({ id: 'author', title: 'The Author', category: 'Person', summary: 'Writes.', spoilerStatus: 'reviewed-safe', fictionalCategory: 'Character' })];
  const edges = [
    edge({ id: 'lore-claim', source: 'root', target: 'author', label: 'created by', propertyId: 'lore:created_by', spoilerStatus: 'reviewed-safe' }),
    edge({ id: 'wd-claim', source: 'root', target: 'author', label: 'author', propertyId: 'P50', spoilerStatus: 'contains-spoilers' }),
  ];
  const card = connectionsFor(derive({ nodes, edges, policy: 'balanced' })).find((c) => c.nodeId === 'author');
  assert.ok(card);
  assert.equal(card.topicHidden, false);
  assert.equal(card.relations[0].hidden, true);
  assert.equal(card.relations[0].label, HIDDEN_RELATIONSHIP_LABEL);
  assert.equal(card.relations[0].evidenceCount >= 1, true);
});

// ---------------------------------------------------------------------------------------------------------
// Spoiler protection and reveals
// ---------------------------------------------------------------------------------------------------------

test('a spoiler-marked topic is redacted in every card field under Cautious and Balanced', () => {
  for (const policy of ['cautious', 'balanced'] as const) {
    const cards = connectionsFor(derive({ policy }));
    const spoil = cards.find((c) => c.nodeId === 'spoil');
    assert.ok(spoil, `${policy}: the card exists`);
    assert.equal(spoil.topicHidden, true);
    assert.equal(spoil.title, HIDDEN_TOPIC_TITLE);
    assert.equal(spoil.category, null);
    assert.equal(spoil.snippet, null);
    assert.deepEqual(spoil.revealIds, ['spoil']);
    for (const relation of spoil.relations) {
      assert.equal(relation.hidden, true);
      assert.equal(relation.label, HIDDEN_RELATIONSHIP_LABEL);
      assert.equal(relation.evidenceCount >= 1, true);
    }
    const everything = JSON.stringify(spoil);
    for (const secret of [SECRET_TITLE, SECRET_SUMMARY, SECRET_CATEGORY, SECRET_RELATION]) {
      assert.equal(everything.includes(secret), false, `${policy}: card must not contain "${secret}"`);
    }
  }
});

test('an unreviewed topic is protected by Cautious only; Balanced and Unrestricted show it', () => {
  const cautious = connectionsFor(derive({ policy: 'cautious' })).find((c) => c.nodeId === 'unk');
  assert.equal(cautious?.topicHidden, true);
  assert.equal(cautious?.title, HIDDEN_TOPIC_TITLE);
  for (const policy of ['balanced', 'unrestricted'] as const) {
    const card = connectionsFor(derive({ policy })).find((c) => c.nodeId === 'unk');
    assert.equal(card?.topicHidden, false, policy);
    assert.equal(card?.title, UNREVIEWED_TITLE, policy);
  }
});

test('Unrestricted hides nothing; a reviewed-safe topic is never hidden', () => {
  const unrestricted = connectionsFor(derive({ policy: 'unrestricted' }));
  assert.equal(unrestricted.some((c) => c.topicHidden || c.relations.some((r) => r.hidden)), false);
  const safe = connectionsFor(derive({ policy: 'cautious' })).find((c) => c.nodeId === 'safe');
  assert.equal(safe?.topicHidden, false);
  assert.equal(safe?.title, 'Safe Island');
});

test('a reveal made in the shared state shows the same topic in Journey, with real title and label', () => {
  const hiddenCard = connectionsFor(derive({ policy: 'balanced' })).find((c) => c.nodeId === 'spoil');
  assert.deepEqual(hiddenCard?.revealIds, ['spoil']);
  // The workspace adds the id to its revealed set (the Graph's Reveal button does the same); Journey follows.
  const revealed = derive({ policy: 'balanced', revealed: ['spoil'] });
  const card = connectionsFor(revealed).find((c) => c.nodeId === 'spoil');
  assert.ok(card);
  assert.equal(card.topicHidden, false);
  assert.equal(card.title, SECRET_TITLE);
  assert.equal(card.category, SECRET_CATEGORY);
  assert.equal(card.snippet, SECRET_SUMMARY);
  assert.deepEqual(card.revealIds, []);
  assert.equal(card.relations.some((r) => r.label === SECRET_RELATION), true);
  // Other hidden topics stay hidden: a reveal is per item, not a policy change.
  assert.equal(
    connectionsFor(derive({ policy: 'cautious', revealed: ['spoil'] })).find((c) => c.nodeId === 'unk')
      ?.topicHidden,
    true
  );
});

test('a relationship that is itself protected is revealed on its own, keeping the visible topic visible', () => {
  const nodes = [
    NODES[0],
    node({ id: 'plain', title: 'Plain Town', category: 'Location', summary: 'Fine.', spoilerStatus: 'reviewed-safe', fictionalCategory: 'Location' }),
  ];
  const edges = [
    edge({ id: 'e-plain', source: 'root', target: 'plain', label: 'twist-label', spoilerStatus: 'contains-spoilers' }),
  ];
  const protectedEdge = connectionsFor(derive({ nodes, edges, policy: 'balanced' })).find((c) => c.nodeId === 'plain');
  assert.ok(protectedEdge);
  assert.equal(protectedEdge.topicHidden, false);
  assert.equal(protectedEdge.title, 'Plain Town');
  assert.equal(protectedEdge.relations[0].hidden, true);
  assert.equal(protectedEdge.relations[0].label, HIDDEN_RELATIONSHIP_LABEL);
  assert.deepEqual(protectedEdge.revealIds, ['e-plain']);

  const revealedEdge = connectionsFor(
    derive({ nodes, edges, policy: 'balanced', revealed: ['e-plain'] })
  ).find((c) => c.nodeId === 'plain');
  assert.equal(revealedEdge?.relations[0].label, 'twist-label');
  assert.deepEqual(revealedEdge?.revealIds, []);
});

test('in a real-world (non-fictional) context nothing is hidden', () => {
  const state = derive();
  const cards = buildJourneyConnections({
    topicId: 'root',
    visibleNodes: state.visibleNodes,
    visibleEdges: state.visibleEdges,
    hiddenNodeIds: new Set(),
    hiddenEdgeIds: new Set(),
    spoilerPolicy: 'cautious',
    isFictionalContext: false,
  });
  assert.equal(cards.some((c) => c.topicHidden), false);
  assert.equal(cards.find((c) => c.nodeId === 'spoil')?.title, SECRET_TITLE);
});

test('breadcrumbs redact a hidden topic and keep root / current flags', () => {
  const state = derive({ policy: 'cautious' });
  const crumbs = buildJourneyBreadcrumbs({
    trail: ['root', 'safe', 'spoil'],
    nodes: state.nodes,
    hiddenNodeIds: state.hiddenSpoilerNodeIds,
    rootTopicId: 'root',
  });
  assert.deepEqual(
    crumbs.map((c) => c.label),
    ['Root Saga', 'Safe Island', HIDDEN_TOPIC_TITLE]
  );
  assert.deepEqual(crumbs.map((c) => c.hidden), [false, false, true]);
  assert.deepEqual(crumbs.map((c) => c.isRoot), [true, false, false]);
  assert.deepEqual(crumbs.map((c) => c.isCurrent), [false, false, true]);
  assert.deepEqual(crumbs.map((c) => c.index), [0, 1, 2]);
  assert.equal(JSON.stringify(crumbs).includes(SECRET_TITLE), false);

  // Once revealed, the crumb shows the title.
  const revealed = derive({ policy: 'cautious', revealed: ['spoil'] });
  const after = buildJourneyBreadcrumbs({
    trail: ['root', 'spoil'],
    nodes: revealed.nodes,
    hiddenNodeIds: revealed.hiddenSpoilerNodeIds,
    rootTopicId: 'root',
  });
  assert.equal(after[1].label, SECRET_TITLE);
});

// ---------------------------------------------------------------------------------------------------------
// Filters: hidden by the filter means absent from Journey, exactly as on the graph
// ---------------------------------------------------------------------------------------------------------

test('category filters remove the same topics from Journey and from the graph list', () => {
  const state = derive({ policy: 'unrestricted', category: 'Location' });
  const journeyIds = connectionsFor(state).map((c) => c.nodeId).sort();
  const graphIds = [
    ...new Set(buildConnectedEntries('root', state.visibleNodes, state.visibleEdges).map((e) => e.node.id)),
  ].sort();
  assert.deepEqual(journeyIds, ['safe']);
  assert.deepEqual(journeyIds, graphIds);
  // A topic filtered out never reaches a card, whatever the spoiler state.
  assert.equal(connectionsFor(state).some((c) => c.nodeId === 'spoil' || c.nodeId === 'unk'), false);
});

test('a filter that hides every connection is "filtered", not "no connections"', () => {
  const state = derive({ policy: 'unrestricted', category: 'Species' });
  const cards = connectionsFor(state);
  assert.equal(cards.length, 0);
  const total = state.allEdges.filter((e) => e.source === 'root' || e.target === 'root').length;
  const description = describeJourneyConnections({
    isRoot: true,
    expansionStatus: 'expanded',
    totalConnectionCount: total,
    visibleConnectionCount: cards.length,
    canExpand: true,
  });
  assert.equal(description.kind, 'filtered');
  assert.match(description.message ?? '', /filters hide all of them/);
});

// ---------------------------------------------------------------------------------------------------------
// describeJourneyConnections: partial, loading, failed, empty and exhausted states
// ---------------------------------------------------------------------------------------------------------

const readyWikidata = (partial = false, reasons: Array<'relationships' | 'relationship-labels'> = []): WikidataPanelState => ({
  status: 'ready',
  error: null,
  data: {
    entity: {
      id: 'Q1',
      label: 'Root',
      entityTypeIds: [],
      sitelinks: {},
      statements: [],
      retrievedAt: '2026-12-10T00:00:00.000Z',
      source: { id: 'wikidata:Q1', provider: 'wikidata', title: 'Root', retrievedAt: '2026-12-10T00:00:00.000Z', license: 'CC0 1.0' },
    },
    classification: 'fictional-work',
    contentMode: 'fictional',
    classificationLabel: 'Creative / Fictional Work',
    classificationNote: 'n',
    relationships: [],
    partial,
    incompleteReasons: reasons,
  } as WikidataEnrichmentResult,
});

const base = {
  isRoot: true,
  expansionStatus: 'unexpanded' as const,
  totalConnectionCount: 0,
  visibleConnectionCount: 0,
  canExpand: true,
};

test('cards with a complete result carry no note', () => {
  const d = describeJourneyConnections({ ...base, wikidataState: readyWikidata(), totalConnectionCount: 3, visibleConnectionCount: 3 });
  assert.deepEqual(d, { kind: 'cards', message: null, incomplete: false });
});

test('a partial Wikidata result marks the list incomplete, with or without cards', () => {
  const withCards = describeJourneyConnections({
    ...base,
    wikidataState: readyWikidata(true, ['relationship-labels']),
    totalConnectionCount: 2,
    visibleConnectionCount: 2,
  });
  assert.equal(withCards.kind, 'cards');
  assert.equal(withCards.incomplete, true);
  assert.match(withCards.message ?? '', /may be incomplete/);

  // Partial AND empty: never reported as "nothing found".
  const empty = describeJourneyConnections({ ...base, wikidataState: readyWikidata(true, ['relationships']) });
  assert.equal(empty.kind, 'unavailable');
  assert.equal(empty.incomplete, true);
  assert.notEqual(empty.kind, 'none-found');
  assert.notEqual(empty.kind, 'exhausted');
});

test('a partial expansion note keeps the list marked incomplete and is shown with the cards', () => {
  const d = describeJourneyConnections({
    ...base,
    isRoot: false,
    expansionStatus: 'expanded',
    expansionNote: PARTIAL_CONNECTIONS_MESSAGE,
    totalConnectionCount: 1,
    visibleConnectionCount: 1,
  });
  assert.equal(d.kind, 'cards');
  assert.equal(d.incomplete, true);
  assert.equal(d.message, PARTIAL_CONNECTIONS_MESSAGE);
  // And with nothing to show, a partial expansion is still not "no connections".
  const none = describeJourneyConnections({ ...base, isRoot: false, expansionStatus: 'expanded', expansionNote: PARTIAL_CONNECTIONS_MESSAGE });
  assert.equal(none.kind, 'unavailable');
  assert.equal(none.incomplete, true);
});

test('loading: cards still arriving are flagged incomplete; an empty list says it is loading', () => {
  const loadingWithCards = describeJourneyConnections({
    ...base,
    wikidataState: { status: 'loading', data: null, error: null },
    totalConnectionCount: 2,
    visibleConnectionCount: 2,
  });
  assert.equal(loadingWithCards.kind, 'cards');
  assert.equal(loadingWithCards.incomplete, true);
  assert.match(loadingWithCards.message ?? '', /Still loading/);

  const loadingEmpty = describeJourneyConnections({ ...base, wikidataState: { status: 'loading', data: null, error: null } });
  assert.equal(loadingEmpty.kind, 'loading');
  assert.equal(loadingEmpty.incomplete, true);

  const expanding = describeJourneyConnections({ ...base, isRoot: false, expansionStatus: 'loading' });
  assert.equal(expanding.kind, 'loading');
});

test('failure: an error is "unavailable" when empty and a caution when some cards exist', () => {
  const emptyError = describeJourneyConnections({
    ...base,
    wikidataState: { status: 'error', data: null, error: 'Network down' },
  });
  assert.equal(emptyError.kind, 'unavailable');
  assert.equal(emptyError.message, 'Network down');
  assert.equal(emptyError.incomplete, true);

  const someError = describeJourneyConnections({
    ...base,
    wikidataState: { status: 'error', data: null, error: 'Network down' },
    totalConnectionCount: 2,
    visibleConnectionCount: 2,
  });
  assert.equal(someError.kind, 'cards');
  assert.equal(someError.incomplete, true);

  const failedExpansion = describeJourneyConnections({
    ...base,
    isRoot: false,
    expansionStatus: 'failed',
    expansionError: 'Could not expand',
  });
  assert.equal(failedExpansion.kind, 'unavailable');
  assert.equal(failedExpansion.message, 'Could not expand');
});

test('empty states are told apart: unexplored, exhausted, no source, none found', () => {
  assert.equal(describeJourneyConnections({ ...base, isRoot: false, expansionStatus: 'unexpanded' }).kind, 'unexplored');
  const unexplored = describeJourneyConnections({ ...base, isRoot: false, expansionStatus: 'unexpanded' });
  assert.match(unexplored.message ?? '', /have not been explored yet/);
  assert.equal(unexplored.incomplete, false);
  assert.equal(describeJourneyConnections({ ...base, isRoot: false, expansionStatus: 'unexpanded', canExpand: false }).message, 'Connections for this topic have not been explored.');
  assert.equal(describeJourneyConnections({ ...base, isRoot: false, expansionStatus: 'exhausted' }).kind, 'exhausted');
  assert.equal(
    describeJourneyConnections({ ...base, wikidataState: { status: 'unavailable', data: null, error: null } }).kind,
    'no-source'
  );
  assert.equal(describeJourneyConnections({ ...base, wikidataState: readyWikidata() }).kind, 'none-found');
});

// ---------------------------------------------------------------------------------------------------------
// Rendering: the Journey view itself
// ---------------------------------------------------------------------------------------------------------

type Props = Record<string, unknown>;
let JourneyView: React.ComponentType<Props>;
let TopicInfoPanel: React.ComponentType<Props>;

async function loadComponents() {
  if (JourneyView && TopicInfoPanel) return;
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    JourneyView = (await server.ssrLoadModule('/src/components/journey/JourneyView.tsx')).JourneyView;
    TopicInfoPanel = (await server.ssrLoadModule('/src/components/graph/TopicInfoPanel.tsx')).TopicInfoPanel;
  } finally {
    await server.close();
  }
}

const idleWikidata: WikidataPanelState = { status: 'idle', data: null, error: null };

function journeyProps(state: DerivedState, overrides: Props = {}): Props {
  return {
    nodes: state.nodes,
    visibleNodes: state.visibleNodes,
    visibleEdges: state.visibleEdges,
    allEdges: state.allEdges,
    rootTopicId: 'root',
    topicId: 'root',
    trail: ['root'],
    knowledgeTopic: null,
    wikidataState: idleWikidata,
    lazyNodeDetails: null,
    spoilerPolicy: state.spoilerPolicy,
    isFictionalContext: true,
    hiddenSpoilerNodeIds: state.hiddenSpoilerNodeIds,
    hiddenSpoilerEdgeIds: state.hiddenSpoilerEdgeIds,
    expandedNodeIds: [],
    canExpand: true,
    expansionStatus: 'unexpanded',
    graphLimitReached: false,
    filtersActive: false,
    onSelectTopic: () => {},
    onBack: () => {},
    onJumpTo: () => {},
    onReturnToRoot: () => {},
    onExpand: () => {},
    onReveal: () => {},
    onRetryDetails: () => {},
    onClearFilters: () => {},
    ...overrides,
  };
}

async function renderJourney(state: DerivedState, overrides: Props = {}): Promise<string> {
  await loadComponents();
  return renderToStaticMarkup(React.createElement(JourneyView, journeyProps(state, overrides)));
}

function ariaLabels(html: string): string[] {
  return [...html.matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1]);
}

test('UI: Cautious Journey never renders a hidden topic, summary, category, label or id', async () => {
  const state = derive({ policy: 'cautious' });
  const html = await renderJourney(state);
  for (const secret of [SECRET_TITLE, SECRET_SUMMARY, SECRET_CATEGORY, SECRET_RELATION, UNREVIEWED_TITLE, 'Unreviewed live text']) {
    assert.equal(html.includes(secret), false, `markup must not contain "${secret}"`);
  }
  // Hidden node ids are not rendered either (ids can themselves spoil, e.g. "lore:series:the-traitor").
  assert.equal(/\bspoil\b/.test(html.replace(/data-spoiler-hidden/g, '')), false);
  assert.ok(html.includes(HIDDEN_TOPIC_TITLE));
  assert.ok(html.includes(HIDDEN_RELATIONSHIP_LABEL));
  assert.ok(html.includes('aria-label="Open protected topic"'));
  assert.ok(html.includes('aria-label="Reveal hidden connection"'));
  for (const label of ariaLabels(html)) {
    for (const secret of [SECRET_TITLE, SECRET_RELATION, UNREVIEWED_TITLE]) {
      assert.equal(label.includes(secret), false, `aria-label "${label}" leaks "${secret}"`);
    }
  }
  // Visible, reviewed content is still there.
  assert.ok(html.includes('Safe Island'));
  assert.ok(html.includes('A quiet harbour town.'));
});

test('UI: Balanced hides the spoiler-marked topic but shows the unreviewed one; Unrestricted shows both', async () => {
  const balanced = await renderJourney(derive({ policy: 'balanced' }));
  assert.equal(balanced.includes(SECRET_TITLE), false);
  assert.equal(balanced.includes(SECRET_RELATION), false);
  assert.ok(balanced.includes(UNREVIEWED_TITLE));

  const unrestricted = await renderJourney(derive({ policy: 'unrestricted' }));
  assert.ok(unrestricted.includes(SECRET_TITLE));
  assert.ok(unrestricted.includes(SECRET_RELATION));
  assert.ok(unrestricted.includes(UNREVIEWED_TITLE));
  assert.equal(unrestricted.includes(HIDDEN_TOPIC_TITLE), false);
});

test('UI: an individual reveal in shared state appears in Journey, one item at a time', async () => {
  // Revealing the topic shows its title; under Cautious its relationship (unreviewed, so also protected) stays
  // hidden until that relationship is revealed too — the same per-item rule the graph applies.
  const topicOnly = await renderJourney(derive({ policy: 'cautious', revealed: ['spoil'] }));
  assert.ok(topicOnly.includes(SECRET_TITLE));
  assert.equal(topicOnly.includes(SECRET_RELATION), false);
  assert.equal(topicOnly.includes(UNREVIEWED_TITLE), false, 'other hidden topics stay hidden');
  assert.ok(topicOnly.includes('aria-label="Open protected topic"'));
  assert.ok(topicOnly.includes('aria-label="Reveal hidden connection"'), 'the relationship still offers its own Reveal');

  const both = await renderJourney(derive({ policy: 'cautious', revealed: ['spoil', 'e-root-spoil'] }));
  assert.ok(both.includes(SECRET_TITLE));
  assert.ok(both.includes(SECRET_RELATION));

  // Under Balanced the relationship is not protected, so revealing the topic is enough.
  const balanced = await renderJourney(derive({ policy: 'balanced', revealed: ['spoil'] }));
  assert.ok(balanced.includes(SECRET_TITLE));
  assert.ok(balanced.includes(SECRET_RELATION));
});

test('UI: opening a hidden topic shows only the placeholder and a reveal control', async () => {
  const state = derive({ policy: 'cautious' });
  const html = await renderJourney(state, { topicId: 'spoil', trail: ['root', 'spoil'] });
  assert.ok(html.includes('Reveal this topic'));
  assert.ok(html.includes('This topic is hidden under your active spoiler policy.'));
  for (const secret of [SECRET_TITLE, SECRET_SUMMARY, SECRET_CATEGORY, SECRET_RELATION]) {
    assert.equal(html.includes(secret), false, `markup must not contain "${secret}"`);
  }
  // No connections section (its cards would describe the hidden topic), no source block for it.
  assert.equal(html.includes('aria-label="Connected topics"'), false);
  assert.equal(html.includes('Source &amp; Attribution'), false);
  // Breadcrumb for the hidden step is redacted and the trail is exposed as a navigation landmark.
  assert.ok(html.includes('aria-label="Exploration path"'));
  assert.ok(html.includes('Root Saga'));
});

test('UI: breadcrumbs, Back and Start reflect the trail', async () => {
  const state = derive({ policy: 'unrestricted' });
  const atRoot = await renderJourney(state);
  assert.match(atRoot, /<button[^>]*disabled=""[^>]*aria-label="Back to previous topic"|aria-label="Back to previous topic"[^>]*disabled=""/);
  assert.match(atRoot, /<button[^>]*disabled=""[^>]*aria-label="Return to the first topic"|aria-label="Return to the first topic"[^>]*disabled=""/);

  const deeper = await renderJourney(state, { topicId: 'safe', trail: ['root', 'safe'] });
  assert.equal(/aria-label="Back to previous topic"[^>]*disabled=""|disabled=""[^>]*aria-label="Back to previous topic"/.test(deeper), false);
  assert.equal(/aria-label="Return to the first topic"[^>]*disabled=""|disabled=""[^>]*aria-label="Return to the first topic"/.test(deeper), false);
  // The current step is marked, and earlier steps are buttons that jump back to them.
  assert.match(deeper, /aria-current="location"[^>]*>Safe Island</);
  assert.match(deeper, /<button[^>]*>Root Saga<\/button>/);
});

test('UI: the discovered count is the shared node list, with the filtered count when filters apply', async () => {
  const none = await renderJourney(derive({ policy: 'unrestricted' }));
  assert.match(none, /4 topics discovered/);
  assert.equal(none.includes('shown with current filters'), false);

  const filtered = await renderJourney(derive({ policy: 'unrestricted', category: 'Location' }), { filtersActive: true });
  assert.match(filtered, /4 topics discovered · 2 shown with current filters/);
  // Only the filter-matching topic is a card; the others are absent, not merely hidden.
  assert.ok(filtered.includes('Safe Island'));
  assert.equal(filtered.includes(UNREVIEWED_TITLE), false);
  assert.equal(filtered.includes(SECRET_TITLE), false);

  const single = await renderJourney(derive({ nodes: [NODES[0]], edges: [], policy: 'unrestricted' }));
  assert.match(single, /1 topic discovered/);
});

test('UI: a filter that hides every connection offers Clear filters instead of saying "no connections"', async () => {
  const html = await renderJourney(derive({ policy: 'unrestricted', category: 'Species' }), { filtersActive: true });
  assert.ok(html.includes('data-journey-connections="filtered"'));
  assert.ok(html.includes('Clear filters'));
  assert.ok(html.includes('Connected topics (0)'));
  assert.equal(html.includes('No further connections'), false);
});

test('UI: partial, loading and error states render a status, never an empty "no connections"', async () => {
  const state = derive({ nodes: [NODES[0]], edges: [], policy: 'unrestricted' });

  const partial = await renderJourney(state, { wikidataState: readyWikidata(true, ['relationships']) });
  assert.ok(partial.includes('data-journey-connections="unavailable"'));
  assert.ok(partial.includes('data-knowledge-partial="true"'));
  assert.ok(partial.includes('may be incomplete'));

  const loading = await renderJourney(state, { wikidataState: { status: 'loading', data: null, error: null } });
  assert.ok(loading.includes('data-journey-connections="loading"'));
  assert.ok(loading.includes('Loading connections…'));

  const failed = await renderJourney(state, { wikidataState: { status: 'error', data: null, error: 'Wikidata is unreachable' } });
  assert.ok(failed.includes('data-journey-connections="unavailable"'));
  assert.ok(failed.includes('Wikidata is unreachable'));
  assert.ok(failed.includes('data-knowledge-partial="true"'));

  const cleanEmpty = await renderJourney(state, { wikidataState: readyWikidata() });
  assert.ok(cleanEmpty.includes('data-journey-connections="none-found"'));
  assert.equal(cleanEmpty.includes('data-knowledge-partial'), false);
});

test('UI: a partial list with cards shows the cards together with the incomplete note', async () => {
  const state = derive({ policy: 'unrestricted' });
  const html = await renderJourney(state, { wikidataState: readyWikidata(true, ['relationship-labels']) });
  assert.ok(html.includes('data-knowledge-partial="true"'));
  assert.ok(html.includes('Safe Island'));
  assert.ok(html.includes('may be incomplete'));
});

test('UI: an unexplored topic offers Expand Connections; a loading one cannot be expanded again', async () => {
  // A discovered topic with no known connections yet (e.g. just reached from a card and not expanded).
  const nodes = [NODES[0], NODES[1]];
  const state = derive({ nodes, edges: [], policy: 'unrestricted' });
  const leaf = { topicId: 'safe', trail: ['root', 'safe'] };

  const unexplored = await renderJourney(state, { ...leaf, expansionStatus: 'unexpanded' });
  assert.ok(unexplored.includes('Expand Connections'));
  assert.ok(unexplored.includes('data-journey-connections="unexplored"'));
  assert.ok(unexplored.includes('have not been explored yet'));
  assert.ok(unexplored.includes('Connected topics (0)'));

  const expanding = await renderJourney(state, { ...leaf, expansionStatus: 'loading' });
  assert.ok(expanding.includes('Expanding Connections'));
  assert.ok(expanding.includes('data-journey-connections="loading"'));

  const failed = await renderJourney(state, { ...leaf, expansionStatus: 'failed', expansionError: 'Could not expand' });
  assert.ok(failed.includes('data-journey-connections="unavailable"'));
  assert.ok(failed.includes('Could not expand'));
  assert.ok(failed.includes('data-knowledge-partial="true"'));

  const exhausted = await renderJourney(state, { ...leaf, expansionStatus: 'exhausted' });
  assert.ok(exhausted.includes('data-journey-connections="exhausted"'));
  assert.ok(exhausted.includes('No further connections were found for this topic.'));
  assert.equal(exhausted.includes('data-knowledge-partial'), false);

  const notExpandable = await renderJourney(state, { ...leaf, canExpand: false });
  assert.equal(notExpandable.includes('Expand Connections'), false);

  // A topic that already has cards and has been explored is marked on the card that leads to it.
  const explored = await renderJourney(derive({ policy: 'unrestricted' }), { expandedNodeIds: ['safe'] });
  assert.ok(explored.includes('Explored'));
  const unexploredCards = await renderJourney(derive({ policy: 'unrestricted' }));
  assert.equal(unexploredCards.includes('Explored'), false);
});

test('UI: grouped claims are counted on the card without hiding any of them', async () => {
  const nodes = [NODES[0], node({ id: 'author', title: 'The Author', category: 'Person', summary: 'Writes.', spoilerStatus: 'reviewed-safe', fictionalCategory: 'Character' })];
  const edges = [
    edge({ id: 'lore-claim', source: 'root', target: 'author', label: 'created by', propertyId: 'lore:created_by' }),
    edge({ id: 'wd-claim', source: 'root', target: 'author', label: 'author', propertyId: 'P50' }),
  ];
  const html = await renderJourney(derive({ nodes, edges, policy: 'unrestricted' }));
  assert.ok(html.includes('The Author'));
  assert.match(html, /Sources &amp; evidence \(2\)/);
  assert.ok(html.includes('Connected topics (1)'));
});

test('UI: Journey and the graph info panel list the same connected topics for the same state', async () => {
  await loadComponents();
  for (const policy of ['cautious', 'balanced', 'unrestricted'] as const) {
    const state = derive({ policy });
    const root = state.nodes[0];
    const connectedEntries = buildConnectedEntries('root', state.visibleNodes, state.visibleEdges);
    const panelHtml = renderToStaticMarkup(
      React.createElement(TopicInfoPanel, {
        selectedNode: root,
        connectedEntries,
        canExpand: true,
        expansionStatus: 'unexpanded',
        onExpandNode: () => {},
        onSelectNode: () => {},
        spoilerPolicy: policy,
        isFictionalContext: true,
        hiddenSpoilerNodeIds: state.hiddenSpoilerNodeIds,
        hiddenSpoilerEdgeIds: state.hiddenSpoilerEdgeIds,
        onClose: () => {},
      })
    );
    const journeyHtml = await renderJourney(state);
    for (const title of ['Safe Island', UNREVIEWED_TITLE, SECRET_TITLE, SECRET_RELATION]) {
      assert.equal(
        journeyHtml.includes(title),
        panelHtml.includes(title),
        `${policy}: "${title}" is shown by both views or by neither`
      );
    }
  }
});

// ---------------------------------------------------------------------------------------------------------
// Summary, image and freshness: one resolver for both views
// ---------------------------------------------------------------------------------------------------------

const REVIEWED_NODE = node({
  id: 'root',
  title: 'Reviewed Root',
  category: 'Core Topic',
  summary: 'LIVE SUMMARY MENTIONING A PLOT TWIST',
  reviewedSummary: 'Premise-level reviewed summary.',
  spoilerStatus: 'reviewed-safe',
  spoilerReviewNote: 'Reviewed premise only.',
  fictionalCategory: 'Creative Work',
});

test('summary rule parity: Cautious shows the reviewed wording in Journey and in the panel, others show live text', async () => {
  await loadComponents();
  for (const policy of ['cautious', 'balanced'] as const) {
    const resolved = resolveTopicPresentation({
      selectedNode: REVIEWED_NODE,
      spoilerPolicy: policy,
      isFictionalContext: true,
    });
    const state = derive({ nodes: [REVIEWED_NODE], edges: [], policy });
    const journey = await renderJourney(state);
    const panel = renderToStaticMarkup(
      React.createElement(TopicInfoPanel, {
        selectedNode: REVIEWED_NODE,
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
    assert.ok(journey.includes(resolved.summary.text), `${policy}: Journey shows the resolved summary`);
    assert.ok(panel.includes(resolved.summary.text), `${policy}: the panel shows the resolved summary`);
    if (policy === 'cautious') {
      assert.equal(journey.includes('PLOT TWIST'), false);
      assert.ok(journey.includes('Premise-level reviewed summary.'));
      assert.ok(journey.includes('Showing the reviewed summary because Cautious mode'));
    } else {
      assert.ok(journey.includes('PLOT TWIST'));
    }
  }
});

const STALE_ISO = '2026-12-10T00:00:00.000Z';
const STALE_TOPIC: KnowledgeTopic = {
  id: 'Q7259',
  title: 'Ada Lovelace',
  description: 'd',
  summary: 'An early programmer.',
  mode: 'real-world',
  wikidataId: 'Q7259',
  retrievedAt: STALE_ISO,
  provenance: 'wikipedia',
  sources: [{ id: 'wikipedia:1', provider: 'wikipedia', title: 'Ada Lovelace', url: 'https://en.wikipedia.org/wiki/Ada_Lovelace', retrievedAt: STALE_ISO, license: 'CC BY-SA 4.0' }],
};

function staleWikidata(): WikidataPanelState {
  return {
    status: 'ready',
    error: null,
    data: {
      entity: {
        id: 'Q7259',
        label: 'Ada Lovelace',
        entityTypeIds: [],
        sitelinks: {},
        statements: [],
        retrievedAt: STALE_ISO,
        delivery: { origin: 'cache', retrievedAt: STALE_ISO },
        source: { id: 'wikidata:Q7259', provider: 'wikidata', title: 'Ada Lovelace', retrievedAt: STALE_ISO, license: 'CC0 1.0' },
      },
      classification: 'real-world',
      contentMode: 'real-world',
      classificationLabel: 'Real-World Entity',
      classificationNote: 'n',
      relationships: [],
      partial: false,
      delivery: { origin: 'stale-cache', retrievedAt: STALE_ISO },
    } as WikidataEnrichmentResult,
  };
}

test('cached knowledge: an expired saved copy is announced in Journey exactly as in the panel', async () => {
  await loadComponents();
  const adaNode = node({ id: 'Q7259', title: 'Ada Lovelace', category: 'Person', summary: 'An early programmer.', mode: 'real-world', wikidataId: 'Q7259' });
  const wikidataState = staleWikidata();
  const journey = renderToStaticMarkup(
    React.createElement(
      JourneyView,
      journeyProps(derive({ nodes: [adaNode], edges: [] }), {
        nodes: [adaNode],
        visibleNodes: [adaNode],
        rootTopicId: 'Q7259',
        topicId: 'Q7259',
        trail: ['Q7259'],
        isFictionalContext: false,
        spoilerPolicy: 'balanced',
        knowledgeTopic: STALE_TOPIC,
        wikidataState,
        hiddenSpoilerNodeIds: new Set(),
        hiddenSpoilerEdgeIds: new Set(),
      })
    )
  );
  const panel = renderToStaticMarkup(
    React.createElement(TopicInfoPanel, {
      selectedNode: adaNode,
      knowledgeTopic: STALE_TOPIC,
      wikidataState,
      connectedEntries: [],
      canExpand: false,
      expansionStatus: 'unexpanded',
      onExpandNode: () => {},
      onSelectNode: () => {},
      onClose: () => {},
    })
  );
  for (const html of [journey, panel]) {
    assert.ok(html.includes('data-knowledge-freshness="stale"'));
    assert.ok(html.includes('Wikidata could not be reached to check for updates'));
    assert.equal(html.includes('data-knowledge-partial'), false, 'a stale copy is not a partial result');
  }
  // Licensing and attribution come along with the page.
  assert.ok(journey.includes('Source &amp; Attribution'));
  assert.ok(journey.includes('CC BY-SA 4.0'));
});
