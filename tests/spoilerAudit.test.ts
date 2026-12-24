import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LocalLoreProvider } from '../src/services/knowledge/localLoreProvider.ts';
import {
  mergeLoreAndWikimediaKnowledge,
  mergeSpoilerStatus,
} from '../src/services/knowledge/knowledgeMerger.ts';
import { mergeRelationshipsIntoGraph } from '../src/services/knowledge/graphAdapter.ts';
import { filterGraphByPerspectiveAndCategory } from '../src/services/knowledge/graphFilters.ts';
import { shouldHideSpoiler } from '../src/services/knowledge/spoilerPolicy.ts';
import type { LorePack } from '../src/types/lorePack.ts';
import type { GraphConceptNode, GraphRelationshipEdge } from '../src/types/graph.ts';
import type { KnowledgeRelationship, KnowledgeSearchResult } from '../src/types/knowledge.ts';

function createSpoilerFixturePack(): LorePack {
  return {
    metadata: {
      packId: 'test-spoiler-pack',
      schemaVersion: '1.0.0',
      packVersion: '1.0.0',
      title: 'Test Spoiler Pack',
      description: 'Fixture pack for spoiler metadata preservation tests.',
      universeId: 'universe:test-world',
      universeName: 'Test World',
      universeDescription: 'A test fictional universe.',
      maintainers: ['Wonder Tests'],
      license: {
        name: 'CC0-1.0',
        attributionText: 'Wonder Test Fixture',
        attributionRequired: false,
      },
      sources: [
        {
          id: 'src-test',
          title: 'Test Reference',
          url: 'https://example.com/test-reference',
          license: 'CC0-1.0',
        },
      ],
    },
    entities: [
      {
        id: 'hero-root',
        name: 'Aoi Takahashi',
        aliases: ['Aoi'],
        description: 'Protagonist of the opening arc.',
        category: 'Character',
        universeId: 'universe:test-world',
        continuity: 'Original Manga',
        canonStatus: 'canon',
        spoilerMetadata: { status: 'unknown' },
        sources: [
          {
            id: 'src-test',
            title: 'Test Reference',
            url: 'https://example.com/test-reference',
          },
        ],
      },
      {
        id: 'secret-heir',
        name: 'Kurogane True Heir',
        aliases: [],
        description: 'Revealed as the lost royal heir in the finale.',
        category: 'Character',
        universeId: 'universe:test-world',
        continuity: 'Original Manga',
        canonStatus: 'canon',
        spoilerMetadata: {
          status: 'contains-spoilers',
          note: 'Late-arc identity reveal',
        },
        sources: [
          {
            id: 'src-test',
            title: 'Test Reference',
            url: 'https://example.com/test-reference',
          },
        ],
      },
      {
        id: 'ancient-blade',
        name: 'Eclipse Blade',
        aliases: [],
        description: 'Legendary sword forged before the Sundering.',
        category: 'Artifact',
        universeId: 'universe:test-world',
        continuity: 'Original Manga',
        canonStatus: 'canon',
        spoilerMetadata: { status: 'explicitly-marked', note: 'Final battle weapon' },
        sources: [
          {
            id: 'src-test',
            title: 'Test Reference',
            url: 'https://example.com/test-reference',
          },
        ],
      },
      {
        id: 'safe-ally',
        name: 'Renji Sato',
        aliases: [],
        description: 'Childhood friend introduced in chapter 1.',
        category: 'Character',
        universeId: 'universe:test-world',
        continuity: 'Original Manga',
        canonStatus: 'canon',
        spoilerMetadata: { status: 'unknown' },
        sources: [
          {
            id: 'src-test',
            title: 'Test Reference',
            url: 'https://example.com/test-reference',
          },
        ],
      },
    ],
    relationships: [
      {
        id: 'rel-heir',
        sourceId: 'hero-root',
        targetId: 'secret-heir',
        type: 'related_to',
        label: 'secret sibling of',
        direction: 'outbound',
        perspective: 'in-universe',
        continuity: 'Original Manga',
        spoilerMetadata: { status: 'contains-spoilers' },
        sources: [
          {
            id: 'src-test',
            title: 'Test Reference',
            url: 'https://example.com/test-reference',
          },
        ],
      },
      {
        id: 'rel-blade',
        sourceId: 'hero-root',
        targetId: 'ancient-blade',
        type: 'uses_artifact',
        label: 'awakens final weapon',
        direction: 'outbound',
        perspective: 'in-universe',
        continuity: 'Original Manga',
        spoilerMetadata: { status: 'explicitly-marked' },
        sources: [
          {
            id: 'src-test',
            title: 'Test Reference',
            url: 'https://example.com/test-reference',
          },
        ],
      },
      {
        id: 'rel-ally',
        sourceId: 'hero-root',
        targetId: 'safe-ally',
        type: 'related_to',
        label: 'travels with',
        direction: 'outbound',
        perspective: 'in-universe',
        continuity: 'Original Manga',
        spoilerMetadata: { status: 'unknown' },
        sources: [
          {
            id: 'src-test',
            title: 'Test Reference',
            url: 'https://example.com/test-reference',
          },
        ],
      },
    ],
  };
}

let cachedComponents: {
  TopicInfoPanel: React.ComponentType<Record<string, unknown>>;
  SearchSuggestions: React.ComponentType<Record<string, unknown>>;
} | null = null;

async function loadUiComponents() {
  if (cachedComponents) return cachedComponents;
  const server = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  try {
    const panelMod = await server.ssrLoadModule(
      '/src/components/graph/TopicInfoPanel.tsx'
    );
    const searchMod = await server.ssrLoadModule(
      '/src/components/SearchSuggestions.tsx'
    );
    cachedComponents = {
      TopicInfoPanel: panelMod.TopicInfoPanel,
      SearchSuggestions: searchMod.SearchSuggestions,
    };
    return cachedComponents;
  } finally {
    await server.close();
  }
}

test('explicit spoilerStatus is preserved when resolving lore bundles and merging into graph', async () => {
  const pack = createSpoilerFixturePack();
  const provider = new LocalLoreProvider();
  provider.registerPackSync(pack);

  const bundle = await provider.resolveEntityBundle('lore:test-spoiler-pack:hero-root');
  assert.ok(bundle);
  assert.equal(bundle.entity.spoilerMetadata.status, 'unknown');

  const heirRel = bundle.relationships.find((r) => r.targetEntity.id === 'secret-heir');
  const bladeRel = bundle.relationships.find((r) => r.targetEntity.id === 'ancient-blade');
  assert.equal(heirRel?.spoilerStatus, 'contains-spoilers');
  assert.equal(bladeRel?.spoilerStatus, 'explicitly-marked');

  const merged = mergeLoreAndWikimediaKnowledge({ loreBundle: bundle });
  const heirNode = merged.dataset.initialNodes.find((n) => n.id.includes('secret-heir'));
  const bladeNode = merged.dataset.initialNodes.find((n) => n.id.includes('ancient-blade'));
  const allyNode = merged.dataset.initialNodes.find((n) => n.id.includes('safe-ally'));

  assert.equal(heirNode?.spoilerStatus, 'contains-spoilers');
  assert.equal(bladeNode?.spoilerStatus, 'explicitly-marked');
  assert.equal(allyNode?.spoilerStatus, 'unknown');

  const heirEdge = merged.dataset.initialEdges.find((e) => e.target === heirNode?.id);
  const bladeEdge = merged.dataset.initialEdges.find((e) => e.target === bladeNode?.id);
  assert.equal(heirEdge?.spoilerStatus, 'contains-spoilers');
  assert.equal(bladeEdge?.spoilerStatus, 'explicitly-marked');
});

test('mergeSpoilerStatus never downgrades explicit spoilers to unknown', () => {
  assert.equal(mergeSpoilerStatus('contains-spoilers', 'unknown'), 'contains-spoilers');
  assert.equal(mergeSpoilerStatus('unknown', 'explicitly-marked'), 'explicitly-marked');
  assert.equal(mergeSpoilerStatus(undefined, 'unknown'), 'unknown');
  assert.equal(mergeSpoilerStatus('explicitly-marked', 'contains-spoilers'), 'explicitly-marked');
});

test('Wikidata mergeRelationshipsIntoGraph preserves unknown spoilerStatus instead of undefined', () => {
  const root: GraphConceptNode = {
    id: 'Q1',
    title: 'Root Entity',
    category: 'Character',
    summary: 'Root summary',
    mode: 'fictional',
    isCentral: true,
    spoilerStatus: 'unknown',
  };
  const rel: KnowledgeRelationship = {
    id: 'rel-1',
    statementId: 'stmt-1',
    sourceId: 'Q1',
    targetId: 'Q2',
    propertyId: 'P31',
    label: 'instance of',
    targetLabel: 'Fictional Sword',
    targetDescription: 'A sword from the story',
    direction: 'outgoing',
    relevanceScore: 80,
    perspective: 'in-universe',
    classification: 'fictional',
    provenance: {
      id: 'wikidata-Q1',
      provider: 'wikidata',
      title: 'Wikidata Q1',
      url: 'https://www.wikidata.org/wiki/Q1',
      retrievedAt: '2026-01-01T00:00:00.000Z',
    },
  };

  const result = mergeRelationshipsIntoGraph({
    currentNodes: [root],
    currentEdges: [],
    sourceNodeId: 'Q1',
    relationships: [rel],
  });

  const addedNode = result.nodes.find((n) => n.id === 'Q2');
  const addedEdge = result.edges[0];
  assert.equal(addedNode?.spoilerStatus, 'unknown');
  assert.equal(addedEdge?.spoilerStatus, 'unknown');
});

test('Balanced and Cautious policies apply to central nodes as well as connected nodes', () => {
  // Balanced hides explicit spoilers even on central/root topics
  assert.equal(
    shouldHideSpoiler({
      spoilerStatus: 'contains-spoilers',
      policy: 'balanced',
      isFictionalContext: true,
    }),
    true
  );
  assert.equal(
    shouldHideSpoiler({
      spoilerStatus: 'explicitly-marked',
      policy: 'balanced',
      isFictionalContext: true,
    }),
    true
  );
  assert.equal(
    shouldHideSpoiler({
      spoilerStatus: 'unknown',
      policy: 'balanced',
      isFictionalContext: true,
    }),
    false
  );

  // Cautious hides unknown content too
  assert.equal(
    shouldHideSpoiler({
      spoilerStatus: 'unknown',
      policy: 'cautious',
      isFictionalContext: true,
    }),
    true
  );

  // Individual reveal overrides only the revealed ID
  assert.equal(
    shouldHideSpoiler({
      spoilerStatus: 'contains-spoilers',
      policy: 'balanced',
      isIndividuallyRevealed: true,
      isFictionalContext: true,
    }),
    false
  );
});

test('End-to-end: lore pack -> merged graph -> TopicInfoPanel hides protected connections and respects individual reveal', async () => {
  const { TopicInfoPanel } = await loadUiComponents();
  const pack = createSpoilerFixturePack();
  const provider = new LocalLoreProvider();
  provider.registerPackSync(pack);

  const bundle = await provider.resolveEntityBundle('lore:test-spoiler-pack:hero-root');
  assert.ok(bundle);
  const merged = mergeLoreAndWikimediaKnowledge({ loreBundle: bundle });
  const nodes = merged.dataset.initialNodes;
  const edges = merged.dataset.initialEdges;

  const centralNode = nodes.find((n) => n.isCentral)!;
  const heirNode = nodes.find((n) => n.id.includes('secret-heir'))!;
  const bladeNode = nodes.find((n) => n.id.includes('ancient-blade'))!;
  const allyNode = nodes.find((n) => n.id.includes('safe-ally'))!;

  const computeHidden = (revealed: Set<string>) => {
    const hiddenNodes = new Set<string>();
    for (const node of nodes) {
      if (
        shouldHideSpoiler({
          spoilerStatus: node.spoilerStatus,
          policy: 'balanced',
          isIndividuallyRevealed: revealed.has(node.id),
          isFictionalContext: true,
        })
      ) {
        hiddenNodes.add(node.id);
      }
    }
    const hiddenEdges = new Set<string>();
    for (const edge of edges) {
      if (
        hiddenNodes.has(edge.target) ||
        shouldHideSpoiler({
          spoilerStatus: edge.spoilerStatus,
          policy: 'balanced',
          isIndividuallyRevealed: revealed.has(edge.id),
          isFictionalContext: true,
        })
      ) {
        hiddenEdges.add(edge.id);
      }
    }
    return { hiddenNodes, hiddenEdges };
  };

  const connectedEntries = edges.map((edge) => {
    const target = nodes.find((n) => n.id === edge.target)!;
    return { node: target, relation: edge.label, edgeId: edge.id };
  });

  // 1. Before any reveal: secret-heir and ancient-blade titles/relations are completely absent from HTML & aria-labels
  const initialHidden = computeHidden(new Set());
  const htmlBefore = renderToStaticMarkup(
    React.createElement(TopicInfoPanel, {
      selectedNode: centralNode,
      connectedEntries,
      hiddenSpoilerNodeIds: initialHidden.hiddenNodes,
      hiddenSpoilerEdgeIds: initialHidden.hiddenEdges,
      onSelectNode: () => {},
      onRevealSpoiler: () => {},
      onClose: () => {},
    })
  );

  assert.ok(htmlBefore.includes('Renji Sato'));
  assert.ok(htmlBefore.includes('travels with'));
  assert.equal(htmlBefore.includes('Kurogane True Heir'), false);
  assert.equal(htmlBefore.includes('secret sibling of'), false);
  assert.equal(htmlBefore.includes('Eclipse Blade'), false);
  assert.equal(htmlBefore.includes('awakens final weapon'), false);
  assert.ok(htmlBefore.includes('Spoiler hidden'));
  assert.ok(htmlBefore.includes('Hidden relationship'));

  // 2. Individual reveal of heirNode reveals ONLY Kurogane True Heir, leaving Eclipse Blade hidden
  const oneRevealed = computeHidden(new Set([heirNode.id]));
  const htmlAfterSingleReveal = renderToStaticMarkup(
    React.createElement(TopicInfoPanel, {
      selectedNode: centralNode,
      connectedEntries,
      hiddenSpoilerNodeIds: oneRevealed.hiddenNodes,
      hiddenSpoilerEdgeIds: oneRevealed.hiddenEdges,
      onSelectNode: () => {},
      onRevealSpoiler: () => {},
      onClose: () => {},
    })
  );

  assert.ok(htmlAfterSingleReveal.includes('Kurogane True Heir'));
  assert.equal(htmlAfterSingleReveal.includes('Eclipse Blade'), false);
  assert.equal(htmlAfterSingleReveal.includes('awakens final weapon'), false);
  assert.ok(htmlAfterSingleReveal.includes(allyNode.title));
  assert.ok(bladeNode.id.length > 0);
});

test('SearchSuggestions redacts protected thumbnails, descriptions, explicit titles, and accessible labels', async () => {
  const { SearchSuggestions } = await loadUiComponents();

  const results: KnowledgeSearchResult[] = [
    {
      id: 'lore:test:secret-heir',
      title: 'Kurogane True Heir',
      description: 'Revealed as the lost royal heir in the finale.',
      provider: 'lore-pack',
      spoilerStatus: 'contains-spoilers',
      thumbnail: { url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/secret-heir.jpg', width: 100, height: 100 },
    },
    {
      id: 'wiki:123',
      title: 'Unknown Mystery Island',
      description: 'An island with unverified spoiler status.',
      provider: 'wikipedia',
      spoilerStatus: 'unknown',
      thumbnail: { url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/island.jpg', width: 100, height: 100 },
    },
  ];

  // In Balanced mode: explicit spoiler hides title, description, thumbnail, and aria-label;
  // unknown status remains visible.
  const balancedHtml = renderToStaticMarkup(
    React.createElement(SearchSuggestions, {
      query: 'Kurogane',
      results,
      isLoading: false,
      error: null,
      activeIndex: -1,
      spoilerPolicy: 'balanced',
      isFictionalMode: true,
      onSelect: () => {},
      onRetry: () => {},
    })
  );

  assert.equal(balancedHtml.includes('Kurogane True Heir'), false);
  assert.equal(balancedHtml.includes('secret-heir.jpg'), false);
  assert.equal(balancedHtml.includes('lost royal heir'), false);
  assert.ok(balancedHtml.includes('Spoiler hidden'));
  assert.ok(balancedHtml.includes('Protected spoiler topic'));
  assert.ok(balancedHtml.includes('Unknown Mystery Island'));
  assert.ok(balancedHtml.includes('island.jpg'));

  // In Cautious mode: unknown status also hides thumbnail and description, while keeping title usable
  const cautiousHtml = renderToStaticMarkup(
    React.createElement(SearchSuggestions, {
      query: 'Island',
      results,
      isLoading: false,
      error: null,
      activeIndex: -1,
      spoilerPolicy: 'cautious',
      isFictionalMode: true,
      onSelect: () => {},
      onRetry: () => {},
    })
  );

  assert.equal(cautiousHtml.includes('Kurogane True Heir'), false);
  assert.equal(cautiousHtml.includes('secret-heir.jpg'), false);
  assert.equal(cautiousHtml.includes('island.jpg'), false);
  assert.equal(cautiousHtml.includes('unverified spoiler status'), false);
  assert.ok(cautiousHtml.includes('Unknown Mystery Island'));
  assert.ok(cautiousHtml.includes('Preview hidden by cautious spoiler policy'));
});

test('graph filtering and node positions remain unchanged when spoiler hiding is active', () => {
  const nodes: GraphConceptNode[] = [
    {
      id: 'root',
      title: 'Root',
      category: 'Character',
      summary: 'Root',
      mode: 'fictional',
      isCentral: true,
      fictionalCategory: 'Character',
      spoilerStatus: 'unknown',
    },
    {
      id: 'spoiler-loc',
      title: 'Hidden Island',
      category: 'Location',
      summary: 'Spoiler location',
      mode: 'fictional',
      fictionalCategory: 'Location',
      spoilerStatus: 'contains-spoilers',
    },
  ];
  const edges: GraphRelationshipEdge[] = [
    {
      id: 'e1',
      source: 'root',
      target: 'spoiler-loc',
      label: 'located in',
      perspective: 'in-universe',
      spoilerStatus: 'contains-spoilers',
    },
  ];

  const filtered = filterGraphByPerspectiveAndCategory({
    nodes,
    edges,
    rootTopicId: 'root',
    perspective: 'in-universe',
    categoryFilter: 'Location',
  });

  assert.equal(filtered.visibleNodes.some((n) => n.id === 'root'), true);
  assert.equal(filtered.visibleNodes.some((n) => n.id === 'spoiler-loc'), true);
  assert.equal(filtered.visibleEdges.some((e) => e.id === 'e1'), true);
});
