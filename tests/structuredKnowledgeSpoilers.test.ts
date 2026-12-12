/**
 * The info panel's "Structured Knowledge" list is built from the Wikidata enrichment, not from the graph, so it
 * must apply the same spoiler protection as the graph and "Connected in Graph". These tests pin that: a target
 * or relationship the graph redacts is not named in the list under any attribute, and the policy matrix,
 * reveals and fictional/mythological context behave the same way.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { createServer } from 'vite';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  computeHiddenSpoilerIds,
  resolveStructuredRelationshipRedaction,
} from '../src/services/knowledge/spoilerPolicy.ts';
import type { GraphConceptNode, GraphRelationshipEdge } from '../src/types/graph.ts';
import type {
  KnowledgeRelationship,
  SpoilerPolicy,
  SpoilerStatus,
} from '../src/types/knowledge.ts';

// ---------------------------------------------------------------------------------------------------------
// Fixture: a fictional series whose graph has a reviewed-safe creator, an unreviewed character, a flagged
// character, and a relationship target that is in the enrichment but not in the graph.
// ---------------------------------------------------------------------------------------------------------

const ISO = '2026-01-01T00:00:00.000Z';

const node = (
  id: string,
  title: string,
  spoilerStatus?: SpoilerStatus,
  extra: Partial<GraphConceptNode> = {}
): GraphConceptNode => ({
  id,
  title,
  category: 'Test',
  summary: `${title} summary`,
  mode: 'fictional',
  wikidataId: id,
  spoilerStatus,
  ...extra,
});

const CENTRAL = node('Q900000', 'Test Series', 'reviewed-safe', { isCentral: true });
const CREATOR = node('Q900001', 'Reviewed Creator', 'reviewed-safe');
const CHARACTER = node('Q900002', 'Unreviewed Character');
const FLAGGED = node('Q900003', 'Flagged Character', 'contains-spoilers');
const NOT_IN_GRAPH_TITLE = 'Offstage Person';

const nodes = [CENTRAL, CREATOR, CHARACTER, FLAGGED];
const edge = (
  id: string,
  target: GraphConceptNode,
  label: string,
  spoilerStatus?: SpoilerStatus
): GraphRelationshipEdge =>
  ({ id, source: CENTRAL.id, target: target.id, label, spoilerStatus }) as GraphRelationshipEdge;
const edges = [
  edge('e-creator', CREATOR, 'created by', 'reviewed-safe'),
  edge('e-character', CHARACTER, 'characters'),
  edge('e-flagged', FLAGGED, 'characters'),
];

const relationship = (
  target: { id: string; title: string },
  label: string,
  propertyId: string
): KnowledgeRelationship =>
  ({
    id: `rel-${target.id}`,
    sourceId: CENTRAL.id,
    targetId: target.id,
    targetLabel: target.title,
    propertyId,
    label,
    direction: 'outbound',
    statementId: `${CENTRAL.id}$${propertyId}`,
    rank: 'normal',
    provenance: { id: 'wikidata:Q900000', provider: 'wikidata', title: 'Test Series', retrievedAt: ISO },
    relevanceScore: 1,
    classification: 'unknown',
  }) as KnowledgeRelationship;

const relationships = [
  relationship(CREATOR, 'created by', 'P50'),
  relationship(CHARACTER, 'characters', 'P674'),
  relationship(FLAGGED, 'characters', 'P674'),
  relationship({ id: 'Q900004', title: NOT_IN_GRAPH_TITLE }, 'characters', 'P674'),
];

const connected = edges.map((e) => ({
  node: nodes.find((n) => n.id === e.target)!,
  relation: e.label,
  edgeId: e.id,
}));

function hiddenFor(policy: SpoilerPolicy, options: { revealed?: string[]; mythological?: boolean; fictional?: boolean } = {}) {
  return computeHiddenSpoilerIds({
    nodes,
    edges,
    policy,
    isMythological: options.mythological ?? false,
    revealedIds: new Set(options.revealed ?? []),
    isFictionalContext: options.fictional ?? true,
  });
}

// ---------------------------------------------------------------------------------------------------------
// The rule, on its own
// ---------------------------------------------------------------------------------------------------------

function redact(
  targetId: string,
  relationLabel: string,
  policy: SpoilerPolicy,
  options: { revealed?: string[]; mythological?: boolean; fictional?: boolean } = {}
) {
  const hidden = hiddenFor(policy, options);
  return resolveStructuredRelationshipRedaction({
    targetId,
    relationLabel,
    connected,
    hiddenNodeIds: hidden.hiddenNodeIds,
    hiddenEdgeIds: hidden.hiddenEdgeIds,
    policy,
    isMythological: options.mythological ?? false,
    isFictionalContext: options.fictional ?? true,
  });
}

test('a target the graph hides is hidden here, with its relationship; a reviewed-safe one is not', () => {
  assert.deepEqual(redact('Q900001', 'created by', 'cautious'), { hideTarget: false, hideRelation: false });
  assert.deepEqual(redact('Q900002', 'characters', 'cautious'), { hideTarget: true, hideRelation: true });
  assert.deepEqual(redact('Q900003', 'characters', 'cautious'), { hideTarget: true, hideRelation: true });
});

test('the policy matrix matches the graph: balanced hides only flagged spoilers, unrestricted hides nothing', () => {
  assert.deepEqual(redact('Q900002', 'characters', 'balanced'), { hideTarget: false, hideRelation: false });
  assert.deepEqual(redact('Q900003', 'characters', 'balanced'), { hideTarget: true, hideRelation: true });
  for (const id of ['Q900001', 'Q900002', 'Q900003']) {
    assert.deepEqual(redact(id, 'characters', 'unrestricted'), { hideTarget: false, hideRelation: false });
  }
});

test('a target that is not in the graph is judged as unreviewed: hidden in Cautious only', () => {
  assert.deepEqual(redact('Q900004', 'characters', 'cautious'), { hideTarget: true, hideRelation: true });
  assert.deepEqual(redact('Q900004', 'characters', 'balanced'), { hideTarget: false, hideRelation: false });
  assert.deepEqual(redact('Q900004', 'characters', 'unrestricted'), { hideTarget: false, hideRelation: false });
  // Mythology does not hide unreviewed content as plot spoilers.
  assert.deepEqual(redact('Q900004', 'characters', 'cautious', { mythological: true }), { hideTarget: false, hideRelation: false });
});

test('nothing is hidden outside a fictional context, whatever the policy', () => {
  for (const policy of ['cautious', 'balanced', 'unrestricted'] as SpoilerPolicy[]) {
    for (const id of ['Q900001', 'Q900002', 'Q900003', 'Q900004']) {
      assert.deepEqual(redact(id, 'characters', policy, { fictional: false }), { hideTarget: false, hideRelation: false });
    }
  }
});

test('a Reveal in the graph carries over: revealing the node shows its name, and the edge stays hidden until it is revealed too', () => {
  assert.deepEqual(
    redact('Q900002', 'characters', 'cautious', { revealed: ['Q900002'] }),
    { hideTarget: false, hideRelation: true },
    'the title is back; the relationship is still redacted exactly as in "Connected in Graph"'
  );
  assert.deepEqual(
    redact('Q900002', 'characters', 'cautious', { revealed: ['Q900002', 'e-character'] }),
    { hideTarget: false, hideRelation: false }
  );
});

test('a target with several relationships follows the edge with the same label', () => {
  const twoEdges = [
    { node: CREATOR, relation: 'created by', edgeId: 'e-a' },
    { node: CREATOR, relation: 'cast member', edgeId: 'e-b' },
  ];
  const result = resolveStructuredRelationshipRedaction({
    targetId: CREATOR.id,
    relationLabel: 'cast member',
    connected: twoEdges,
    hiddenNodeIds: new Set(),
    hiddenEdgeIds: new Set(['e-b']),
    policy: 'balanced',
    isFictionalContext: true,
  });
  assert.deepEqual(result, { hideTarget: false, hideRelation: true });
  const other = resolveStructuredRelationshipRedaction({
    targetId: CREATOR.id,
    relationLabel: 'created by',
    connected: twoEdges,
    hiddenNodeIds: new Set(),
    hiddenEdgeIds: new Set(['e-b']),
    policy: 'balanced',
    isFictionalContext: true,
  });
  assert.deepEqual(other, { hideTarget: false, hideRelation: false });
});

test('a graph node is matched by its Wikidata id as well as its node id', () => {
  const curated = { id: 'op-curated-character', wikidataId: 'Q900002' } as GraphConceptNode;
  const result = resolveStructuredRelationshipRedaction({
    targetId: 'Q900002',
    relationLabel: 'characters',
    connected: [{ node: curated, relation: 'characters', edgeId: 'e-curated' }],
    hiddenNodeIds: new Set(['op-curated-character']),
    hiddenEdgeIds: new Set(['e-curated']),
    // Balanced, so that falling back to the policy for an unmatched target (not hidden) differs from the graph's decision (hidden).
    policy: 'balanced',
    isFictionalContext: true,
  });
  assert.deepEqual(result, { hideTarget: true, hideRelation: true });
});

// ---------------------------------------------------------------------------------------------------------
// The rendered panel
// ---------------------------------------------------------------------------------------------------------

async function renderPanel(
  policy: SpoilerPolicy,
  options: { revealed?: string[]; fictional?: boolean; classification?: string } = {}
) {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const mod = await server.ssrLoadModule('/src/components/graph/TopicInfoPanel.tsx');
    const fictional = options.fictional ?? true;
    const hidden = hiddenFor(policy, { revealed: options.revealed, fictional });
    return renderToStaticMarkup(
      React.createElement(mod.TopicInfoPanel as React.ComponentType<Record<string, unknown>>, {
        selectedNode: CENTRAL,
        knowledgeTopic: {
          id: CENTRAL.id,
          title: CENTRAL.title,
          description: 'd',
          summary: 's',
          mode: 'fictional',
          wikidataId: CENTRAL.id,
          retrievedAt: ISO,
          provenance: 'wikipedia',
          sources: [{ id: 'wikipedia:1', provider: 'wikipedia', title: CENTRAL.title, retrievedAt: ISO }],
        },
        wikidataState: {
          status: 'ready',
          error: null,
          data: {
            entity: {
              id: CENTRAL.id,
              label: CENTRAL.title,
              entityTypeIds: [],
              sitelinks: {},
              statements: [],
              retrievedAt: ISO,
              source: { id: 'wikidata:Q900000', provider: 'wikidata', title: CENTRAL.title, retrievedAt: ISO, license: 'CC0 1.0' },
            },
            classification: options.classification ?? 'fictional',
            contentMode: 'fictional',
            classificationLabel: 'Fictional',
            classificationNote: 'n',
            relationships,
            partial: false,
          },
        },
        connectedEntries: connected,
        canExpand: false,
        expansionStatus: 'unexpanded',
        hiddenSpoilerNodeIds: hidden.hiddenNodeIds,
        hiddenSpoilerEdgeIds: hidden.hiddenEdgeIds,
        spoilerPolicy: policy,
        isFictionalContext: fictional,
        onExpandNode: () => {},
        onSelectNode: () => {},
        onClose: () => {},
      })
    );
  } finally {
    await server.close();
  }
}

/** Just the Structured Knowledge section, so the assertions cannot be satisfied by the graph-connected list. */
function structuredSection(html: string): string {
  const start = html.indexOf('aria-label="Structured Knowledge"');
  assert.ok(start >= 0, 'the Structured Knowledge section is rendered');
  const end = html.indexOf('</section>', start);
  return html.slice(start, end);
}

test('UI: under Cautious the list names only what the graph shows', async () => {
  const section = structuredSection(await renderPanel('cautious'));
  assert.ok(section.includes('Reviewed Creator'), 'a reviewed-safe target stays visible');
  assert.ok(section.includes('created by') && section.includes('P50'));
  for (const hidden of ['Unreviewed Character', 'Flagged Character', NOT_IN_GRAPH_TITLE]) {
    assert.equal(section.includes(hidden), false, `${hidden} is not named`);
  }
  assert.equal((section.match(/Spoiler hidden/g) ?? []).length, 3);
  assert.equal((section.match(/Hidden relationship/g) ?? []).length, 3);
  assert.equal(section.includes('P674'), false, 'the property id would reveal the relationship type');
  assert.equal((section.match(/data-spoiler-hidden="true"/g) ?? []).length, 3);
});

test('UI: Balanced hides only the flagged target, Unrestricted hides nothing', async () => {
  const balanced = structuredSection(await renderPanel('balanced'));
  assert.equal(balanced.includes('Flagged Character'), false);
  for (const shown of ['Reviewed Creator', 'Unreviewed Character', NOT_IN_GRAPH_TITLE]) {
    assert.ok(balanced.includes(shown), `${shown} is shown under Balanced`);
  }
  assert.equal((balanced.match(/Spoiler hidden/g) ?? []).length, 1);

  const open = structuredSection(await renderPanel('unrestricted'));
  for (const shown of ['Reviewed Creator', 'Unreviewed Character', 'Flagged Character', NOT_IN_GRAPH_TITLE]) {
    assert.ok(open.includes(shown));
  }
  assert.equal(open.includes('Spoiler hidden'), false);
});

test('UI: outside a fictional context nothing is redacted, even in Cautious', async () => {
  const section = structuredSection(await renderPanel('cautious', { fictional: false }));
  for (const shown of ['Reviewed Creator', 'Unreviewed Character', 'Flagged Character', NOT_IN_GRAPH_TITLE]) {
    assert.ok(section.includes(shown));
  }
  assert.equal(section.includes('Spoiler hidden'), false);
});

test('UI: a revealed target is named again, with its relationship still redacted until that is revealed', async () => {
  const section = structuredSection(await renderPanel('cautious', { revealed: ['Q900002'] }));
  assert.ok(section.includes('Unreviewed Character'), 'the revealed target is named again');
  for (const hidden of ['Flagged Character', NOT_IN_GRAPH_TITLE]) {
    assert.equal(section.includes(hidden), false, `${hidden} is still hidden`);
  }
  assert.equal((section.match(/Spoiler hidden/g) ?? []).length, 2, 'two targets remain hidden');
  assert.equal(
    (section.match(/Hidden relationship/g) ?? []).length,
    3,
    "the revealed target's relationship is still redacted, as in Connected in Graph"
  );
  assert.equal(section.includes('P674'), false);

  const everything = structuredSection(await renderPanel('cautious', { revealed: ['Q900002', 'e-character'] }));
  assert.ok(everything.includes('Unreviewed Character') && everything.includes('P674'), 'once the edge is revealed too, the row is whole');
});
