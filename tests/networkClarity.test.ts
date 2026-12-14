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
  placeIncrementalOrganizedNodes,
} from '../src/utils/groupedGraphLayout.ts';
import { presentRelationship } from '../src/services/knowledge/relationshipPresentation.ts';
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

test('Stage 3G.7.1: Core Topic root delegates to scientific target categories without producing a single Related topics bucket', () => {
  const nodes: GraphConceptNode[] = [
    {
      id: 'root',
      title: 'Neutron Star',
      category: 'Core Topic',
      summary: 'Dense stellar remnant.',
      mode: 'real-world',
      isCentral: true,
    },
    {
      id: 'crust',
      title: 'Nuclear Pasta',
      category: 'Structure',
      summary: 'Degenerate matter structure.',
      mode: 'real-world',
    },
    {
      id: 'pulsar',
      title: 'Pulsar Timing',
      category: 'Phenomenon',
      summary: 'Periodic pulses.',
      mode: 'real-world',
    },
    {
      id: 'gr',
      title: 'General Relativity',
      category: 'Theory',
      summary: 'Metric theory of gravitation.',
      mode: 'real-world',
    },
    {
      id: 'astro',
      title: 'Compact Star',
      category: 'Astrophysics',
      summary: 'Stellar remnant.',
      mode: 'real-world',
    },
  ];
  const edges: GraphRelationshipEdge[] = [
    { id: 'e1', source: 'root', target: 'crust', label: 'has part', propertyId: 'P527' },
    { id: 'e2', source: 'root', target: 'pulsar', label: 'related', propertyId: 'P1542' },
    { id: 'e3', source: 'root', target: 'gr', label: 'described by', propertyId: 'P1343' },
    { id: 'e4', source: 'root', target: 'astro', label: 'subclass of', propertyId: 'P279' },
  ];

  const groups = assignGraphNodeGroups({
    nodes,
    edges,
    rootTopicId: 'root',
    isFictionalContext: false,
  });

  assert.equal(groups.get('crust')?.id, 'structure');
  assert.equal(groups.get('pulsar')?.id, 'phenomena');
  assert.equal(groups.get('gr')?.id, 'theories');
  assert.equal(groups.get('astro')?.id, 'broader');
});

test('Stage 3G.7.1: edge labels stay distinct from group headings and preserve direction', () => {
  const p527Out = presentRelationship({
    sourceTitle: 'Black Holes',
    targetTitle: 'Event Horizon',
    relationLabel: 'has part',
    direction: 'outgoing',
    propertyId: 'P527',
  });
  const p527In = presentRelationship({
    sourceTitle: 'Black Holes',
    targetTitle: 'Event Horizon',
    relationLabel: 'has part',
    direction: 'incoming',
    propertyId: 'P527',
  });
  assert.equal(p527Out.label, 'Has part');
  assert.equal(p527In.label, 'Part of');
  assert.notEqual(p527Out.label, 'Structure and components');

  const p279Out = presentRelationship({
    sourceTitle: 'Black Holes',
    targetTitle: 'Compact star',
    relationLabel: 'subclass of',
    direction: 'outgoing',
    propertyId: 'P279',
  });
  const p279In = presentRelationship({
    sourceTitle: 'Black Holes',
    targetTitle: 'Stellar black hole',
    relationLabel: 'subclass of',
    direction: 'incoming',
    propertyId: 'P279',
  });
  assert.equal(p279Out.label, 'Subclass of');
  assert.equal(p279In.label, 'Has subclass');
  assert.notEqual(p279Out.label, 'Broader concepts');
});

test('Stage 3G.7.1: root dimensions match across layout engines and TopicGraphNode', () => {
  const nodeSrc = readFileSync('src/components/graph/TopicGraphNode.tsx', 'utf8');
  const elkSrc = readFileSync('src/utils/elkLayout.ts', 'utf8');
  const groupedSrc = readFileSync('src/utils/groupedGraphLayout.ts', 'utf8');
  assert.match(nodeSrc, /w-\[244px\] min-h-\[92px\]/);
  assert.match(elkSrc, /CENTRAL_NODE_WIDTH = 244/);
  assert.match(elkSrc, /CENTRAL_NODE_HEIGHT = 92/);
  assert.match(groupedSrc, /GROUPED_CENTRAL_WIDTH = 244/);
  assert.match(groupedSrc, /GROUPED_CENTRAL_HEIGHT = 92/);
});

test('Stage 3G.7.1: computeGroupedNetworkLayout guarantees zero node-node overlaps across dense groups', () => {
  const denseNodes: GraphConceptNode[] = [
    {
      id: 'root',
      title: 'Black Holes',
      category: 'Core Topic',
      summary: 'Root',
      mode: 'real-world',
      isCentral: true,
    },
    ...Array.from({ length: 10 }, (_, i) => ({
      id: `s${i}`,
      title: `Structure Node ${i}`,
      category: 'Structure',
      summary: 'Component',
      mode: 'real-world' as const,
    })),
    ...Array.from({ length: 4 }, (_, i) => ({
      id: `p${i}`,
      title: `Phenomenon ${i}`,
      category: 'Phenomenon',
      summary: 'Phenomenon',
      mode: 'real-world' as const,
    })),
  ];
  const denseEdges: GraphRelationshipEdge[] = denseNodes
    .filter((n) => n.id !== 'root')
    .map((n, i) => ({
      id: `e${i}`,
      source: 'root',
      target: n.id,
      label: 'has part',
      propertyId: 'P527',
    }));

  const layout = computeGroupedNetworkLayout({
    nodes: denseNodes,
    edges: denseEdges,
    rootTopicId: 'root',
    isFictionalContext: false,
  });

  const boxes = denseNodes.map((n) => {
    const pos = layout.positions.get(n.id)!;
    return {
      id: n.id,
      x: pos.x,
      y: pos.y,
      w: n.isCentral ? 244 : 200,
      h: n.isCentral ? 92 : 76,
    };
  });

  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const overlapX = a.x < b.x + b.w && a.x + a.w > b.x;
      const overlapY = a.y < b.y + b.h && a.y + a.h > b.y;
      assert.equal(
        overlapX && overlapY,
        false,
        `Nodes ${a.id} and ${b.id} overlap`
      );
    }
  }
});

test('Persistent Organized Layout: incremental expansion places new nodes into existing & new groups without moving existing or dragged nodes', () => {
  const initialLayout = computeGroupedNetworkLayout({
    nodes: BH_NODES,
    edges: BH_EDGES,
    rootTopicId: 'bh',
    isFictionalContext: false,
  });

  // Simulate user manually dragging 'eh' to a custom position
  const draggedPositions = new Map(initialLayout.positions);
  draggedPositions.set('eh', { x: -500, y: -120 });

  // Expansion 1: add a new Structure node and a brand-new Researchers node (Person)
  const nodesAfterExp1: GraphConceptNode[] = [
    ...BH_NODES,
    {
      id: 'photon-sphere',
      title: 'Photon Sphere',
      category: 'Structure',
      summary: 'Unstable light orbit.',
      mode: 'real-world',
    },
    {
      id: 'schwarzschild',
      title: 'Karl Schwarzschild',
      category: 'Person',
      summary: 'Found exact solution.',
      mode: 'real-world',
    },
  ];
  const edgesAfterExp1: GraphRelationshipEdge[] = [
    ...BH_EDGES,
    { id: 'e-ps', source: 'eh', target: 'photon-sphere', label: 'adjacent to', propertyId: 'P527' },
    { id: 'e-ks', source: 'eh', target: 'schwarzschild', label: 'discoverer', propertyId: 'P61' },
  ];

  const exp1 = placeIncrementalOrganizedNodes({
    nodes: nodesAfterExp1,
    edges: edgesAfterExp1,
    existingPositions: draggedPositions,
    newNodeIds: ['photon-sphere', 'schwarzschild'],
    parentNodeId: 'eh',
    rootTopicId: 'bh',
    isFictionalContext: false,
  });

  // Existing and manually dragged positions are untouched
  assert.deepEqual(draggedPositions.get('eh'), { x: -500, y: -120 });
  assert.equal(exp1.placements.has('eh'), false);
  assert.equal(exp1.placements.has('bh'), false);

  // New nodes are classified and placed into their contextual groups
  assert.equal(exp1.nodeGroups.get('photon-sphere')?.id, 'structure');
  assert.equal(exp1.nodeGroups.get('schwarzschild')?.id, 'researchers');
  assert.ok(exp1.regions.some((r) => r.id === 'researchers' && r.nodeIds.includes('schwarzschild')));
  assert.ok(exp1.regions.some((r) => r.id === 'structure' && r.nodeIds.includes('photon-sphere')));

  // Expansion 2 (consecutive): add another Theory node without re-running full Organize network
  const posAfterExp1 = new Map(draggedPositions);
  for (const [id, pos] of exp1.placements.entries()) posAfterExp1.set(id, pos);

  const nodesAfterExp2: GraphConceptNode[] = [
    ...nodesAfterExp1,
    {
      id: 'hawking-rad',
      title: 'Hawking Radiation',
      category: 'Phenomenon',
      summary: 'Quantum thermal emission.',
      mode: 'real-world',
    },
  ];
  const edgesAfterExp2: GraphRelationshipEdge[] = [
    ...edgesAfterExp1,
    { id: 'e-hr', source: 'bh', target: 'hawking-rad', label: 'evaporates via', propertyId: 'P1542' },
  ];

  const exp2 = placeIncrementalOrganizedNodes({
    nodes: nodesAfterExp2,
    edges: edgesAfterExp2,
    existingPositions: posAfterExp1,
    newNodeIds: ['hawking-rad'],
    parentNodeId: 'bh',
    rootTopicId: 'bh',
    isFictionalContext: false,
  });

  assert.equal(exp2.nodeGroups.get('hawking-rad')?.id, 'phenomena');
  assert.ok(exp2.regions.some((r) => r.id === 'phenomena' && r.nodeIds.includes('hawking-rad')));

  // Zero node-node overlaps across all nodes after consecutive incremental expansions
  const allPos = new Map(posAfterExp1);
  for (const [id, pos] of exp2.placements.entries()) allPos.set(id, pos);
  const boxes = nodesAfterExp2.map((n) => {
    const p = allPos.get(n.id)!;
    return { id: n.id, x: p.x, y: p.y, w: n.isCentral ? 244 : 200, h: n.isCentral ? 92 : 76 };
  });
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const overlapX = a.x < b.x + b.w && a.x + a.w > b.x;
      const overlapY = a.y < b.y + b.h && a.y + a.h > b.y;
      assert.equal(overlapX && overlapY, false, `Nodes ${a.id} and ${b.id} overlap`);
    }
  }
});

test('Persistent Organized Layout: spoiler-hidden expanded nodes stay in Protected topics and layoutMode is persisted', () => {
  const initialNodes: GraphConceptNode[] = [
    { id: 'op', title: 'One Piece', category: 'Core Topic', summary: 'Series', mode: 'fictional', isCentral: true },
    { id: 'luffy', title: 'Monkey D. Luffy', category: 'Character', summary: 'Captain', mode: 'fictional' },
  ];
  const initialEdges: GraphRelationshipEdge[] = [
    { id: 'e1', source: 'op', target: 'luffy', label: 'character', propertyId: 'P674' },
  ];
  const base = computeGroupedNetworkLayout({
    nodes: initialNodes,
    edges: initialEdges,
    rootTopicId: 'op',
    isFictionalContext: true,
  });

  const expandedNodes: GraphConceptNode[] = [
    ...initialNodes,
    { id: 'imu', title: 'Imu', category: 'Character', summary: 'Secret ruler', mode: 'fictional', spoilerStatus: 'contains-spoilers' },
  ];
  const expandedEdges: GraphRelationshipEdge[] = [
    ...initialEdges,
    { id: 'e2', source: 'luffy', target: 'imu', label: 'opposes', propertyId: 'P674' },
  ];

  const inc = placeIncrementalOrganizedNodes({
    nodes: expandedNodes,
    edges: expandedEdges,
    existingPositions: base.positions,
    newNodeIds: ['imu'],
    parentNodeId: 'luffy',
    rootTopicId: 'op',
    isFictionalContext: true,
    hiddenSpoilerNodeIds: new Set(['imu']),
    hiddenSpoilerEdgeIds: new Set(['e2']),
  });

  assert.deepEqual(inc.nodeGroups.get('imu'), { id: 'protected', label: 'Protected topics' });
  assert.ok(inc.regions.some((r) => r.id === 'protected' && r.label === 'Protected topics'));

  const sessionSrc = readFileSync('src/hooks/useExplorationSession.ts', 'utf8');
  const exploreSrc = readFileSync('src/pages/ExplorePage.tsx', 'utf8');
  const canvasSrc = readFileSync('src/components/graph/KnowledgeGraphCanvas.tsx', 'utf8');
  assert.match(sessionSrc, /layoutMode:\s*GraphLayoutMode/);
  assert.match(exploreSrc, /layoutMode={layoutMode}/);
  assert.match(canvasSrc, /placeIncrementalOrganizedNodes\(/);
});
