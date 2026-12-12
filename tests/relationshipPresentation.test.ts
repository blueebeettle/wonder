/**
 * Stage 3G.3 & 3G.4 — Deterministic Relationship Presentation Engine, contextual grouping,
 * consolidated Journey cards, and spoiler-safe presentation.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import {
  formatMaterialQualifiers,
  presentRelationship,
  groupJourneyConnections,
} from '../src/services/knowledge/relationshipPresentation.ts';
import { buildJourneyConnections } from '../src/services/knowledge/journeyModel.ts';
import { groupEquivalentRelationships } from '../src/services/knowledge/relationshipGrouping.ts';
import { computeHiddenSpoilerIds } from '../src/services/knowledge/spoilerPolicy.ts';
import type {
  GraphConceptNode,
  GraphRelationshipEdge,
} from '../src/types/graph.ts';

test('presentRelationship handles forward and inverse directions accurately with qualifiers', () => {
  const forwardEdu = presentRelationship({
    sourceTitle: 'Alan Turing',
    targetTitle: 'University of Cambridge',
    relationLabel: 'educated at',
    direction: 'outgoing',
    propertyId: 'P69',
    qualifiers: [
      { propertyId: 'P580', propertyLabel: 'start time', value: '1931' },
    ],
  });
  assert.equal(forwardEdu.label, 'Educated at');
  assert.equal(
    forwardEdu.sentence,
    'Alan Turing studied at University of Cambridge (start time: 1931).'
  );

  const inverseEdu = presentRelationship({
    sourceTitle: 'University of Cambridge',
    targetTitle: 'Alan Turing',
    relationLabel: 'educated at',
    direction: 'incoming',
    propertyId: 'P69',
  });
  assert.equal(inverseEdu.label, 'Alumni');
  assert.equal(
    inverseEdu.sentence,
    'Alan Turing studied at University of Cambridge.'
  );

  const creatorOut = presentRelationship({
    sourceTitle: 'One Piece',
    targetTitle: 'Eiichiro Oda',
    relationLabel: 'author',
    direction: 'outgoing',
    propertyId: 'P50',
  });
  assert.equal(creatorOut.label, 'Created by');
  assert.equal(creatorOut.sentence, 'Created by Eiichiro Oda.');

  const creatorIn = presentRelationship({
    sourceTitle: 'Eiichiro Oda',
    targetTitle: 'One Piece',
    relationLabel: 'author',
    direction: 'incoming',
    propertyId: 'P50',
  });
  assert.equal(creatorIn.label, 'Created');
  assert.equal(creatorIn.sentence, 'Eiichiro Oda created One Piece.');

  const hasPartOut = presentRelationship({
    sourceTitle: 'Black Holes',
    targetTitle: 'Event Horizon',
    relationLabel: 'has part(s)',
    direction: 'outgoing',
    propertyId: 'P527',
  });
  assert.equal(hasPartOut.label, 'Components and structure');
  assert.equal(
    hasPartOut.sentence,
    'Event Horizon is a part of Black Holes.'
  );

  const subclassOut = presentRelationship({
    sourceTitle: 'Black Holes',
    targetTitle: 'Compact star',
    relationLabel: 'subclass of',
    direction: 'outgoing',
    propertyId: 'P279',
  });
  assert.equal(subclassOut.label, 'Broader concept');
  assert.equal(
    subclassOut.sentence,
    'Black Holes is a type of Compact star.'
  );
});

test('presentRelationship uses conservative fallback for unknown/ambiguous properties', () => {
  const unknown = presentRelationship({
    sourceTitle: 'Ancient Egypt',
    targetTitle: 'Nile River',
    relationLabel: 'shaped by geography',
    direction: 'outgoing',
    propertyId: 'P999999',
  });
  assert.equal(unknown.label, 'shaped by geography');
  assert.equal(unknown.sentence, null);

  const noProp = presentRelationship({
    sourceTitle: 'Topic A',
    targetTitle: 'Topic B',
    relationLabel: 'connected to',
    direction: 'incoming',
  });
  assert.equal(noProp.label, 'connected to');
  assert.equal(noProp.sentence, null);
});

test('formatMaterialQualifiers preserves temporal/role qualifiers and skips empty values', () => {
  assert.equal(
    formatMaterialQualifiers([
      { propertyId: 'P580', propertyLabel: 'start time', value: '1951-03-15' },
      { propertyId: 'P3831', propertyLabel: 'role', value: 'Fellow' },
    ]),
    'start time: 1951-03-15 · role: Fellow'
  );
  assert.equal(formatMaterialQualifiers([]), null);
});

test('groupJourneyConnections groups by supported semantics without empty groups or card duplication', () => {
  const turingNodes: GraphConceptNode[] = [
    {
      id: 'turing',
      title: 'Alan Turing',
      category: 'Person',
      summary: 'Mathematician and computer scientist.',
      mode: 'real-world',
      classification: 'real-world',
      isCentral: true,
    },
    {
      id: 'cambridge',
      title: 'University of Cambridge',
      category: 'Institution',
      summary: 'Collegiate research university.',
      mode: 'real-world',
      classification: 'real-world',
    },
    {
      id: 'bombe',
      title: 'Bombe',
      category: 'Machine',
      summary: 'Electromechanical device used by British cryptologists.',
      mode: 'real-world',
      classification: 'real-world',
    },
    {
      id: 'bletchley',
      title: 'Bletchley Park',
      category: 'Organization',
      summary: 'Codebreaking centre.',
      mode: 'real-world',
      classification: 'real-world',
    },
    {
      id: 'mystery',
      title: 'Unclassified Concept',
      category: 'Concept',
      summary: 'General related concept.',
      mode: 'real-world',
    },
  ];
  const turingEdges: GraphRelationshipEdge[] = [
    { id: 'e1', source: 'turing', target: 'cambridge', label: 'educated at', propertyId: 'P69' },
    { id: 'e2', source: 'turing', target: 'bombe', label: 'notable work', propertyId: 'P800' },
    { id: 'e3', source: 'turing', target: 'bletchley', label: 'employer', propertyId: 'P108' },
    { id: 'e4', source: 'turing', target: 'mystery', label: 'related to' },
  ];

  const cards = buildJourneyConnections({
    topicId: 'turing',
    visibleNodes: turingNodes,
    visibleEdges: turingEdges,
    hiddenNodeIds: new Set(),
    hiddenEdgeIds: new Set(),
    spoilerPolicy: 'balanced',
    isFictionalContext: false,
  });

  const groups = groupJourneyConnections({
    connections: cards,
    sourceClassification: 'real-world',
    sourceCategory: 'Person',
    isFictionalContext: false,
  });

  assert.deepEqual(
    groups.map((g) => g.label),
    [
      'Education and background',
      'Contributions and achievements',
      'Organizations',
      'Related topics',
    ]
  );
  // Every group is non-empty and total cards equal input cards (no duplication).
  for (const g of groups) assert.ok(g.cards.length > 0);
  assert.equal(
    groups.reduce((sum, g) => sum + g.cards.length, 0),
    cards.length
  );
});

test('Spoiler-safe presentation: hidden titles never leak into sentences, headings, or claims', () => {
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
      classification: 'real-world',
      spoilerStatus: 'reviewed-safe',
      spoilerReviewNote: 'Creator credit.',
    },
    {
      id: 'void',
      title: 'Void Century',
      category: 'Lore',
      summary: 'Secret century.',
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
      perspective: 'real-world',
      statementId: 's-1',
    },
    {
      id: 'c2',
      source: 'op',
      target: 'oda',
      label: 'author',
      propertyId: 'P50',
      perspective: 'real-world',
      statementId: 's-2',
    },
    {
      id: 's1',
      source: 'op',
      target: 'void',
      label: 'reveals Void Century',
      propertyId: 'P674',
      perspective: 'in-universe',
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

  const groups = groupJourneyConnections({
    connections: cards,
    sourceClassification: 'fictional-work',
    sourceCategory: 'Manga',
    isFictionalContext: true,
  });

  assert.deepEqual(
    groups.map((g) => g.label),
    ['Creators and real-world connections', 'Protected topics']
  );

  const protectedCard = groups[1].cards[0];
  assert.equal(protectedCard.title, 'Spoiler hidden topic');
  assert.equal(protectedCard.relations[0].label, 'Hidden relationship');
  assert.equal(protectedCard.relations[0].presentation.sentence, null);
  assert.deepEqual(protectedCard.relations[0].claims, []);

  // Multi-claim card keeps one card and all 2 claims
  const odaCard = groups[0].cards[0];
  assert.equal(odaCard.relations[0].claims.length, 2);
  assert.equal(odaCard.relations[0].presentation.sentence, 'Created by Eiichiro Oda.');
});

test('UI: JourneyView renders summary preview toggle, contextual groups, and single consolidated Sources & evidence disclosure', async () => {
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { JourneyView } = await vite.ssrLoadModule(
      '/src/components/journey/JourneyView.tsx'
    );

    const longSummary =
      'Alan Mathison Turing was an English mathematician, computer scientist, logician, cryptanalyst, philosopher and theoretical biologist who pioneered theoretical computer science and artificial intelligence.';
    const nodes: GraphConceptNode[] = [
      {
        id: 'turing',
        title: 'Alan Turing',
        category: 'Person',
        summary: longSummary,
        mode: 'real-world',
        classification: 'real-world',
        isCentral: true,
      },
      {
        id: 'cambridge',
        title: 'University of Cambridge',
        category: 'Institution',
        summary: 'Research university in England.',
        mode: 'real-world',
        classification: 'real-world',
      },
    ];
    const edges: GraphRelationshipEdge[] = [
      {
        id: 'e1',
        source: 'turing',
        target: 'cambridge',
        label: 'educated at',
        propertyId: 'P69',
        statementId: 'Q7251$1',
      },
      {
        id: 'e2',
        source: 'turing',
        target: 'cambridge',
        label: 'employer',
        propertyId: 'P108',
        statementId: 'Q7251$2',
      },
    ];

    const html = renderToStaticMarkup(
      React.createElement(JourneyView, {
        nodes,
        visibleNodes: nodes,
        visibleEdges: edges,
        allEdges: edges,
        rootTopicId: 'turing',
        topicId: 'turing',
        trail: ['turing'],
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

    assert.match(html, /Read full summary/);
    assert.match(html, /Education and background/);
    assert.match(html, /Alan Turing studied at University of Cambridge\./);
    assert.match(html, /Alan Turing worked at University of Cambridge\./);
    // Consolidated into ONE disclosure for the 2 claims on the same connected-topic card
    const matches = html.match(/Sources &amp; evidence \(2\)/g) ?? [];
    assert.equal(matches.length, 1);
  } finally {
    await vite.close();
  }
});
