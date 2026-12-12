/**
 * Stage 3G.7 — Network Clarity & Visual Organization tests:
 * deterministic grouping, ambiguous fallbacks, canonical uniqueness, spoiler-safe headings,
 * layout determinism, and root/exploration-path presentation.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  assignGraphNodeGroups,
  computeGroupedNetworkLayout,
} from '../src/utils/groupedGraphLayout.ts';
import type {
  GraphConceptNode,
  GraphRelationshipEdge,
} from '../src/types/graph.ts';

const BH_NODES: GraphConceptNode[] = [
  {
    id: 'bh',
    title: 'Black Holes',
    category: 'Astrophysics',
    summary: 'Extreme gravity.',
    mode: 'real-world',
    isCentral: true,
  },
  {
    id: 'eh',
    title: 'Event Horizon',
    category: 'Structure',
    summary: 'Boundary of no return.',
    mode: 'real-world',
  },
  {
    id: 'hr',
    title: 'Hawking Radiation',
    category: 'Theory',
    summary: 'Quantum emission.',
    mode: 'real-world',
  },
  {
    id: 'gr',
    title: 'General Relativity',
    category: 'Theory',
    summary: 'Spacetime curvature.',
    mode: 'real-world',
  },
  {
    id: 'ambig',
    title: 'Mystery Signal',
    category: 'Unknown',
    summary: 'Unclassified topic.',
    mode: 'real-world',
  },
];

const BH_EDGES: GraphRelationshipEdge[] = [
  { id: 'e1', source: 'bh', target: 'eh', label: 'has part(s)', propertyId: 'P527' },
  { id: 'e2', source: 'bh', target: 'hr', label: 'theoretical basis' },
  { id: 'e3', source: 'bh', target: 'gr', label: 'described by' },
  { id: 'e4', source: 'bh', target: 'ambig', label: 'associated with' },
];

test('computeGroupedNetworkLayout is deterministic and preserves canonical node uniqueness', () => {
  const first = computeGroupedNetworkLayout({
    nodes: BH_NODES,
    edges: BH_EDGES,
    rootTopicId: 'bh',
    isFictionalContext: false,
  });
  const second = computeGroupedNetworkLayout({
    nodes: BH_NODES,
    edges: BH_EDGES,
    rootTopicId: 'bh',
    isFictionalContext: false,
  });

  assert.deepEqual([...first.positions.entries()], [...second.positions.entries()]);
  assert.deepEqual(first.regions, second.regions);
  assert.deepEqual(first.positions.get('bh'), { x: 0, y: 0 });
  assert.equal(first.positions.size, BH_NODES.length);

  // Every non-root node appears in at most one region
  const seenInRegions = new Set<string>();
  for (const r of first.regions) {
    assert.ok(r.nodeIds.length > 0);
    for (const id of r.nodeIds) {
      assert.equal(seenInRegions.has(id), false, `Duplicate node ${id} in regions`);
      seenInRegions.add(id);
    }
  }
  assert.equal(seenInRegions.size, BH_NODES.length - 1);
});

test('assignGraphNodeGroups uses neutral Related topics fallback for ambiguous classifications', () => {
  const groups = assignGraphNodeGroups({
    nodes: BH_NODES,
    edges: BH_EDGES,
    rootTopicId: 'bh',
    isFictionalContext: false,
  });
  assert.deepEqual(groups.get('bh'), { id: 'root', label: 'Starting topic' });
  assert.deepEqual(groups.get('eh'), {
    id: 'structure',
    label: 'Structure and components',
  });
  assert.deepEqual(groups.get('hr'), {
    id: 'theories',
    label: 'Related theories',
  });
  assert.deepEqual(groups.get('ambig'), {
    id: 'related',
    label: 'Related topics',
  });
});

test('Spoiler-hidden nodes always group into Protected topics without leaking relationship headings', () => {
  const opNodes: GraphConceptNode[] = [
    {
      id: 'op',
      title: 'One Piece',
      category: 'Manga',
      summary: 'Adventure.',
      mode: 'fictional',
      isCentral: true,
    },
    {
      id: 'secret',
      title: 'Imu',
      category: 'Character',
      summary: 'Secret ruler.',
      mode: 'fictional',
      spoilerStatus: 'contains-spoilers',
    },
  ];
  const opEdges: GraphRelationshipEdge[] = [
    {
      id: 's1',
      source: 'op',
      target: 'secret',
      label: 'characters',
      propertyId: 'P674',
      perspective: 'in-universe',
    },
  ];

  const layout = computeGroupedNetworkLayout({
    nodes: opNodes,
    edges: opEdges,
    rootTopicId: 'op',
    isFictionalContext: true,
    hiddenSpoilerNodeIds: new Set(['secret']),
    hiddenSpoilerEdgeIds: new Set(['s1']),
  });

  assert.deepEqual(layout.nodeGroups.get('secret'), {
    id: 'protected',
    label: 'Protected topics',
  });
  assert.equal(layout.regions.length, 1);
  assert.equal(layout.regions[0].label, 'Protected topics');
});

test('Visual hierarchy & orientation guards: no Full-Network dimming, Start/Visited badges, and trail gating', () => {
  const canvasSrc = readFileSync(
    'src/components/graph/KnowledgeGraphCanvas.tsx',
    'utf8'
  );
  // Unrelated nodes are only dimmed when inspecting an edge, not in ordinary Full Network selection.
  assert.match(canvasSrc, /Boolean\(selectedEdgeId\)/);
  assert.match(canvasSrc, /trail\.length > 1 \? new Set\(trail\) : new Set<string>\(\)/);
  assert.match(canvasSrc, /Organize network/);
  assert.match(canvasSrc, /Locate new \(/);

  const nodeSrc = readFileSync(
    'src/components/graph/TopicGraphNode.tsx',
    'utf8'
  );
  assert.match(nodeSrc, /Start/);
  assert.match(nodeSrc, /Visited/);
});
