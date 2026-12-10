import test from 'node:test';
import assert from 'node:assert/strict';
import { getGraphDatasetForTopic } from '../src/data/graphs.ts';
import { SAMPLE_TOPICS } from '../src/data/topics.ts';
import {
  applyAsyncExpansionResult,
  buildUnifiedTopicDataset,
  mergeDatasetEnrichmentIntoWorkspaceState,
} from '../src/services/knowledge/exploreEngine.ts';
import { getVerifiedWikidataId } from '../src/services/knowledge/graphIdentity.ts';
import type {
  KnowledgeTopic,
  WikidataEnrichmentResult,
} from '../src/types/knowledge.ts';

function makeMockEnrichment(
  qid: string,
  label: string,
  rels: WikidataEnrichmentResult['relationships']
): WikidataEnrichmentResult {
  return {
    entity: {
      id: qid,
      labels: { en: label },
      description: `${label} description`,
      entityTypes: [],
      sitelinks: { enwiki: { title: label, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(label)}` } },
      claims: [],
      source: {
        id: `wikidata:${qid}`,
        provider: 'wikidata',
        title: `${label} (${qid})`,
        url: `https://www.wikidata.org/wiki/${qid}`,
        retrievedAt: '2026-12-10T00:00:00.000Z',
        license: 'CC0 1.0',
      },
      retrievedAt: '2026-12-10T00:00:00.000Z',
    },
    classification: 'real-world',
    contentMode: 'real-world',
    classificationLabel: 'Real World',
    relationships: rels,
    partial: false,
  };
}

test('getVerifiedWikidataId resolves verified curated aliases without inventing unmapped IDs', () => {
  assert.equal(getVerifiedWikidataId('artificial-intelligence'), 'Q11660');
  assert.equal(getVerifiedWikidataId('turing'), 'Q7251');
  assert.equal(getVerifiedWikidataId('black-holes'), 'Q589');
  assert.equal(getVerifiedWikidataId('event-horizon'), 'Q181741');
  assert.equal(getVerifiedWikidataId('one-piece'), 'Q28667972');
  assert.equal(getVerifiedWikidataId('greek-mythology'), 'Q34726');
  assert.equal(getVerifiedWikidataId('Q42'), 'Q42');
  assert.equal(getVerifiedWikidataId('alignment'), null);
  assert.equal(getVerifiedWikidataId('nonexistent-slug'), null);
});

test('buildUnifiedTopicDataset merges curated AI seed with Wikipedia & Wikidata without duplicating Q7251 or Q589', () => {
  const aiTopic = SAMPLE_TOPICS.find((t) => t.id === 'artificial-intelligence')!;
  const curatedDataset = getGraphDatasetForTopic(aiTopic);

  const wikiTopic: KnowledgeTopic = {
    id: 'wiki:Artificial_intelligence',
    title: 'Artificial intelligence',
    description: 'Intelligence exhibited by machines',
    summary: 'Real Wikipedia summary for Artificial intelligence.',
    mode: 'real-world',
    provenance: 'wikipedia',
    wikidataId: 'Q11660',
    retrievedAt: '2026-12-10T00:00:00.000Z',
    sources: [
      {
        id: 'wiki:Artificial_intelligence',
        provider: 'wikipedia',
        title: 'Artificial intelligence',
        url: 'https://en.wikipedia.org/wiki/Artificial_intelligence',
        retrievedAt: '2026-12-10T00:00:00.000Z',
        license: 'CC BY-SA 4.0',
      },
    ],
  };

  const enrichment = makeMockEnrichment('Q11660', 'artificial intelligence', [
    {
      id: 'rel-turing',
      statementId: 's1',
      sourceId: 'Q11660',
      targetId: 'Q7251',
      propertyId: 'P61',
      label: 'discoverer or inventor',
      targetLabel: 'Alan Turing',
      targetDescription: 'English mathematician and computer scientist',
      direction: 'outgoing',
      relevanceScore: 90,
      perspective: 'real-world',
      classification: 'real-world',
      provenance: {
        id: 'wikidata:Q11660',
        provider: 'wikidata',
        title: 'Q11660',
        url: 'https://www.wikidata.org/wiki/Q11660',
        retrievedAt: '2026-12-10T00:00:00.000Z',
      },
    },
    {
      id: 'rel-ml',
      statementId: 's2',
      sourceId: 'Q11660',
      targetId: 'Q2539',
      propertyId: 'P527',
      label: 'has part',
      targetLabel: 'machine learning',
      targetDescription: 'Study of statistical algorithms',
      direction: 'outgoing',
      relevanceScore: 85,
      perspective: 'real-world',
      classification: 'real-world',
      provenance: {
        id: 'wikidata:Q11660',
        provider: 'wikidata',
        title: 'Q11660',
        url: 'https://www.wikidata.org/wiki/Q11660',
        retrievedAt: '2026-12-10T00:00:00.000Z',
      },
    },
  ]);

  const unified = buildUnifiedTopicDataset({
    curatedDataset,
    wikiTopic,
    wikidataEnrichment: enrichment,
  });

  const root = unified.initialNodes.find((n) => n.isCentral)!;
  assert.equal(root.id, 'artificial-intelligence');
  assert.equal(root.summary, 'Real Wikipedia summary for Artificial intelligence.');
  assert.equal(root.summarySource?.provider, 'wikipedia');
  assert.equal(root.entitySource?.provider, 'wikidata');

  // Q7251 (Alan Turing) must NOT be duplicated alongside curated 'turing'
  const turingNodes = unified.initialNodes.filter(
    (n) => n.id === 'turing' || n.id === 'Q7251' || n.wikidataId === 'Q7251'
  );
  assert.equal(turingNodes.length, 1);
  assert.equal(turingNodes[0].id, 'turing');

  // Newly discovered Q2539 (machine learning) is added
  assert.ok(unified.initialNodes.some((n) => n.id === 'Q2539'));
});

test('mergeDatasetEnrichmentIntoWorkspaceState preserves user-expanded nodes while upgrading root metadata', () => {
  const aiTopic = SAMPLE_TOPICS.find((t) => t.id === 'artificial-intelligence')!;
  const baseDataset = getGraphDatasetForTopic(aiTopic);

  // User already expanded 'turing' before root enrichment finished
  const userNodes = [
    ...baseDataset.initialNodes,
    {
      id: 'Q184199',
      title: 'Turing machine',
      category: 'notable work',
      summary: 'Mathematical model of computation',
      mode: 'real-world' as const,
      wikidataId: 'Q184199',
    },
  ];
  const userEdges = [
    ...baseDataset.initialEdges,
    {
      id: 'edge:turing:P800:Q184199',
      source: 'turing',
      target: 'Q184199',
      label: 'notable work',
    },
  ];

  const enrichedDataset = {
    ...baseDataset,
    initialNodes: baseDataset.initialNodes.map((n) =>
      n.isCentral
        ? { ...n, summary: 'Upgraded Wikipedia summary' }
        : n
    ),
  };

  const merged = mergeDatasetEnrichmentIntoWorkspaceState({
    currentNodes: userNodes,
    currentEdges: userEdges,
    incomingDataset: enrichedDataset,
  });

  assert.equal(
    merged.nodes.find((n) => n.isCentral)?.summary,
    'Upgraded Wikipedia summary'
  );
  // User's expanded node and edge are preserved
  assert.ok(merged.nodes.some((n) => n.id === 'Q184199'));
  assert.ok(merged.edges.some((e) => e.id === 'edge:turing:P800:Q184199'));
});

test('concurrent expansions of two distinct nodes do not overwrite each other', () => {
  const aiTopic = SAMPLE_TOPICS.find((t) => t.id === 'artificial-intelligence')!;
  const baseDataset = getGraphDatasetForTopic(aiTopic);

  const turingEnrichment = makeMockEnrichment('Q7251', 'Alan Turing', [
    {
      id: 'rel-tm',
      statementId: 's-tm',
      sourceId: 'Q7251',
      targetId: 'Q184199',
      propertyId: 'P800',
      label: 'notable work',
      targetLabel: 'Turing machine',
      targetDescription: 'Mathematical model of computation',
      direction: 'outgoing',
      relevanceScore: 90,
      perspective: 'real-world',
      classification: 'real-world',
      provenance: {
        id: 'wikidata:Q7251',
        provider: 'wikidata',
        title: 'Q7251',
        url: 'https://www.wikidata.org/wiki/Q7251',
        retrievedAt: '2026-12-10T00:00:00.000Z',
      },
    },
  ]);

  const attentionEnrichment = makeMockEnrichment('Q85810444', 'Transformer', [
    {
      id: 'rel-attn',
      statementId: 's-attn',
      sourceId: 'Q85810444',
      targetId: 'Q197536',
      propertyId: 'P361',
      label: 'part of',
      targetLabel: 'deep learning',
      targetDescription: 'Branch of machine learning',
      direction: 'outgoing',
      relevanceScore: 88,
      perspective: 'real-world',
      classification: 'real-world',
      provenance: {
        id: 'wikidata:Q85810444',
        provider: 'wikidata',
        title: 'Q85810444',
        url: 'https://www.wikidata.org/wiki/Q85810444',
        retrievedAt: '2026-12-10T00:00:00.000Z',
      },
    },
  ]);

  // First expansion finishes
  const afterTuring = applyAsyncExpansionResult({
    currentNodes: baseDataset.initialNodes,
    currentEdges: baseDataset.initialEdges,
    sourceNodeId: 'turing',
    wikidataEnrichment: turingEnrichment,
  });

  // Second expansion commits against latest state (afterTuring)
  const afterBoth = applyAsyncExpansionResult({
    currentNodes: afterTuring.nodes,
    currentEdges: afterTuring.edges,
    sourceNodeId: 'attention',
    wikidataEnrichment: attentionEnrichment,
  });

  assert.ok(afterBoth.nodes.some((n) => n.id === 'Q184199'));
  assert.ok(afterBoth.nodes.some((n) => n.id === 'Q197536'));
  assert.ok(afterBoth.edges.some((e) => e.source === 'turing' && e.target === 'Q184199'));
  assert.ok(afterBoth.edges.some((e) => e.source === 'attention' && e.target === 'Q197536'));
});
