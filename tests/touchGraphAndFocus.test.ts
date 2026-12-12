/**
 * Stage 3F.3 — Focus Mode, touch-friendly graph guards, mobile bottom sheet, and Journey evidence inspection.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { computeFocusGraph } from '../src/utils/graphFocus.ts';
import { buildJourneyConnections } from '../src/services/knowledge/journeyModel.ts';
import { groupEquivalentRelationships } from '../src/services/knowledge/relationshipGrouping.ts';
import { computeHiddenSpoilerIds } from '../src/services/knowledge/spoilerPolicy.ts';
import type {
  GraphConceptNode,
  GraphRelationshipEdge,
} from '../src/types/graph.ts';

const NODES: GraphConceptNode[] = [
  {
    id: 'root',
    title: 'Black Holes',
    category: 'Astrophysics',
    summary: 'Regions of spacetime with extreme gravity.',
    mode: 'real-world',
    isCentral: true,
  },
  {
    id: 'eh',
    title: 'Event Horizon',
    category: 'Phenomenon',
    summary: 'Boundary beyond which nothing escapes.',
    mode: 'real-world',
  },
  {
    id: 'hr',
    title: 'Hawking Radiation',
    category: 'Theory',
    summary: 'Thermal radiation predicted near event horizons.',
    mode: 'real-world',
  },
  {
    id: 'gr',
    title: 'General Relativity',
    category: 'Theory',
    summary: 'Geometric theory of gravitation.',
    mode: 'real-world',
  },
  {
    id: 'far',
    title: 'Quantum Field Theory',
    category: 'Theory',
    summary: 'Framework combining quantum mechanics and special relativity.',
    mode: 'real-world',
  },
];

const EDGES: GraphRelationshipEdge[] = [
  {
    id: 'e1',
    source: 'root',
    target: 'eh',
    label: 'has boundary',
    propertyId: 'P1',
    provenance: {
      id: 'src-1',
      provider: 'curated',
      title: 'Astrophysics Seed',
      retrievedAt: '2026-01-01T00:00:00Z',
    },
  },
  {
    id: 'e2',
    source: 'eh',
    target: 'hr',
    label: 'emits',
    propertyId: 'P2',
  },
  {
    id: 'e3',
    source: 'root',
    target: 'gr',
    label: 'predicted by',
    propertyId: 'P3',
  },
  {
    id: 'e4',
    source: 'hr',
    target: 'far',
    label: 'derived from',
    propertyId: 'P4',
  },
];

test('computeFocusGraph returns all visible items when focusMode is off', () => {
  const res = computeFocusGraph({
    focusMode: false,
    selectedNodeId: 'eh',
    selectedEdgeId: null,
    rootTopicId: 'root',
    visibleNodes: NODES,
    visibleEdges: EDGES,
  });
  assert.equal(res.active, false);
  assert.equal(res.focusedNodeIds.size, NODES.length);
  assert.equal(res.focusedEdgeIds.size, EDGES.length);
});

test('computeFocusGraph emphasizes selected node and immediate visible neighbours only', () => {
  const res = computeFocusGraph({
    focusMode: true,
    selectedNodeId: 'eh',
    selectedEdgeId: null,
    rootTopicId: 'root',
    visibleNodes: NODES,
    visibleEdges: EDGES,
  });
  assert.equal(res.active, true);
  assert.equal(res.targetNodeId, 'eh');
  assert.deepEqual([...res.focusedNodeIds].sort(), ['eh', 'hr', 'root']);
  assert.deepEqual([...res.focusedEdgeIds].sort(), ['e1', 'e2']);
});

test('computeFocusGraph respects active filters and never includes filtered-out nodes', () => {
  const visibleNodes = NODES.filter((n) => n.id !== 'hr');
  const visibleEdges = EDGES.filter((e) => e.source !== 'hr' && e.target !== 'hr');

  const res = computeFocusGraph({
    focusMode: true,
    selectedNodeId: 'eh',
    selectedEdgeId: null,
    rootTopicId: 'root',
    visibleNodes,
    visibleEdges,
  });
  assert.deepEqual([...res.focusedNodeIds].sort(), ['eh', 'root']);
  assert.deepEqual([...res.focusedEdgeIds], ['e1']);
});

test('computeFocusGraph focuses on selected edge endpoints when an edge is selected', () => {
  const res = computeFocusGraph({
    focusMode: true,
    selectedNodeId: 'root',
    selectedEdgeId: 'e4',
    rootTopicId: 'root',
    visibleNodes: NODES,
    visibleEdges: EDGES,
  });
  assert.equal(res.active, true);
  assert.deepEqual([...res.focusedNodeIds].sort(), ['far', 'hr']);
  assert.deepEqual([...res.focusedEdgeIds], ['e4']);
});

test('computeFocusGraph falls back to root when selection is cleared or filtered out', () => {
  const res = computeFocusGraph({
    focusMode: true,
    selectedNodeId: '',
    selectedEdgeId: null,
    rootTopicId: 'root',
    visibleNodes: NODES,
    visibleEdges: EDGES,
  });
  assert.equal(res.active, true);
  assert.equal(res.targetNodeId, 'root');
  assert.deepEqual([...res.focusedNodeIds].sort(), ['eh', 'gr', 'root']);
  assert.deepEqual([...res.focusedEdgeIds].sort(), ['e1', 'e3']);
});

test('Journey model preserves grouped claims for visible relations and withholds claims when spoiler-hidden', () => {
  const opNodes: GraphConceptNode[] = [
    {
      id: 'op',
      title: 'One Piece',
      category: 'Manga',
      summary: 'Adventure series.',
      mode: 'fictional',
      spoilerStatus: 'reviewed-safe',
      spoilerReviewNote: 'Premise-level entry.',
      isCentral: true,
    },
    {
      id: 'oda',
      title: 'Eiichiro Oda',
      category: 'Creator',
      summary: 'Japanese manga artist.',
      mode: 'real-world',
      spoilerStatus: 'reviewed-safe',
      spoilerReviewNote: 'Creator credit.',
    },
    {
      id: 'secret',
      title: 'Void Century',
      category: 'Lore',
      summary: 'Hidden history.',
      mode: 'fictional',
      spoilerStatus: 'contains-spoilers',
    },
  ];
  const rawEdges: GraphRelationshipEdge[] = [
    {
      id: 'c1',
      source: 'op',
      target: 'oda',
      label: 'created by',
      propertyId: 'lore:created_by',
      statementId: 'stmt-1',
      provenance: {
        id: 'lore-op',
        provider: 'lore-pack',
        title: 'One Piece Lore Pack',
        retrievedAt: '2026-01-01T00:00:00Z',
      },
    },
    {
      id: 'c2',
      source: 'op',
      target: 'oda',
      label: 'author',
      propertyId: 'P50',
      statementId: 'stmt-2',
      provenance: {
        id: 'wd-op',
        provider: 'wikidata',
        title: 'Wikidata Q477948',
        retrievedAt: '2026-01-01T00:00:00Z',
      },
    },
    {
      id: 's1',
      source: 'op',
      target: 'secret',
      label: 'reveals secret',
      propertyId: 'lore:reveals',
      statementId: 'stmt-secret',
      spoilerStatus: 'contains-spoilers',
    },
  ];

  const grouped = groupEquivalentRelationships(rawEdges);
  const { hiddenNodeIds, hiddenEdgeIds } = computeHiddenSpoilerIds({
    nodes: opNodes,
    edges: grouped,
    policy: 'balanced',
    isMythological: false,
    revealedIds: new Set(),
    isFictionalContext: true,
  });

  const cards = buildJourneyConnections({
    topicId: 'op',
    visibleNodes: opNodes,
    visibleEdges: grouped,
    hiddenNodeIds,
    hiddenEdgeIds,
    spoilerPolicy: 'balanced',
    isFictionalContext: true,
  });

  const odaCard = cards.find((c) => c.nodeId === 'oda');
  assert.ok(odaCard);
  assert.equal(odaCard.relations[0].evidenceCount, 2);
  assert.equal(odaCard.relations[0].claims.length, 2);
  assert.deepEqual(
    odaCard.relations[0].claims.map((c) => c.statementId),
    ['stmt-1', 'stmt-2']
  );

  const secretCard = cards.find((c) => c.nodeId === 'secret');
  assert.ok(secretCard);
  assert.equal(secretCard.topicHidden, true);
  assert.equal(secretCard.relations[0].hidden, true);
  assert.deepEqual(secretCard.relations[0].claims, []);
});

test('UI: TopicInfoPanel supports collapsed/expanded mobile bottom sheet and JourneyView renders evidence controls', async () => {
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { TopicInfoPanel } = await vite.ssrLoadModule(
      '/src/components/graph/TopicInfoPanel.tsx'
    );
    const { JourneyView } = await vite.ssrLoadModule(
      '/src/components/journey/JourneyView.tsx'
    );

    const collapsedHtml = renderToStaticMarkup(
      React.createElement(TopicInfoPanel, {
        selectedNode: NODES[0],
        connectedEntries: [
          { node: NODES[1], relation: 'has boundary', edgeId: 'e1' },
        ],
        canExpand: true,
        expansionStatus: 'unexpanded',
        onExpandNode: () => {},
        onSelectNode: () => {},
        onClose: () => {},
        isMobileSheetExpanded: false,
        onToggleMobileSheet: () => {},
      })
    );
    assert.match(collapsedHtml, /data-mobile-sheet="collapsed"/);
    assert.match(collapsedHtml, /aria-label="Expand topic details"/);
    assert.match(collapsedHtml, /aria-expanded="false"/);
    assert.match(collapsedHtml, /1 connection/);

    const expandedHtml = renderToStaticMarkup(
      React.createElement(TopicInfoPanel, {
        selectedNode: NODES[0],
        connectedEntries: [
          { node: NODES[1], relation: 'has boundary', edgeId: 'e1' },
        ],
        canExpand: true,
        expansionStatus: 'unexpanded',
        onExpandNode: () => {},
        onSelectNode: () => {},
        onClose: () => {},
        isMobileSheetExpanded: true,
        onToggleMobileSheet: () => {},
      })
    );
    assert.match(expandedHtml, /data-mobile-sheet="expanded"/);
    assert.match(expandedHtml, /aria-label="Collapse topic details"/);
    assert.match(expandedHtml, /aria-expanded="true"/);

    const journeyHtml = renderToStaticMarkup(
      React.createElement(JourneyView, {
        nodes: NODES,
        visibleNodes: NODES,
        visibleEdges: EDGES,
        allEdges: EDGES,
        rootTopicId: 'root',
        topicId: 'root',
        trail: ['root'],
        wikidataState: { status: 'idle', data: null, error: null },
        lazyNodeDetails: null,
        spoilerPolicy: 'balanced',
        isFictionalContext: false,
        hiddenSpoilerNodeIds: new Set<string>(),
        hiddenSpoilerEdgeIds: new Set<string>(),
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
      })
    );
    assert.match(journeyHtml, /Sources &amp; evidence/);
    assert.match(journeyHtml, /Event Horizon/);
  } finally {
    await vite.close();
  }
});

test('Structural guards: single edge focus stop and parked-graph fit guard', () => {
  const canvasSrc = readFileSync(
    'src/components/graph/KnowledgeGraphCanvas.tsx',
    'utf8'
  );
  assert.match(canvasSrc, /edgesFocusable=\{false\}/);
  assert.match(canvasSrc, /focusable:\s*false/);
  assert.match(canvasSrc, /if \(isParked \|\| !nodesInitialized \|\| nodes\.length === 0\) return;/);
});
