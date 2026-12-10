import test from 'node:test';
import assert from 'node:assert/strict';
import { ONE_PIECE_LORE_PACK } from '../src/data/lorePacks/onePiecePack.ts';
import { GREEK_MYTHOLOGY_LORE_PACK } from '../src/data/lorePacks/greekMythologyPack.ts';
import { SAMPLE_TOPICS } from '../src/data/topics.ts';
import { classifyWikidataEntity } from '../src/services/knowledge/classificationEngine.ts';
import { applyAsyncExpansionResult } from '../src/services/knowledge/exploreEngine.ts';
import { buildRelationshipEdgeId } from '../src/services/knowledge/graphIdentity.ts';
import {
  areDescriptionsConflicting,
  detectStructuredClaimConflicts,
} from '../src/services/knowledge/knowledgeMerger.ts';
import { resolveFictionalUniverseAndMetadata } from '../src/services/knowledge/universeResolver.ts';
import type { GraphConceptNode, GraphRelationshipEdge } from '../src/types/graph.ts';
import type { KnowledgeEntity, KnowledgeSource, WikidataEnrichmentResult } from '../src/types/knowledge.ts';

const SRC: KnowledgeSource = {
  id: 'wikidata:test',
  provider: 'wikidata',
  title: 'Wikidata',
  url: 'https://www.wikidata.org',
  retrievedAt: '2026-12-10T00:00:00.000Z',
  license: 'CC0 1.0',
};

function makeEntity(overrides: Partial<KnowledgeEntity>): KnowledgeEntity {
  return {
    id: 'Q1',
    label: 'Entity',
    entityTypeIds: [],
    sitelinks: {},
    statements: [],
    source: SRC,
    retrievedAt: '2026-12-10T00:00:00.000Z',
    ...overrides,
  };
}

test('verified canonical mappings in packs use Q16682047 and remove arbitrary AI->Black Holes link', () => {
  assert.equal(ONE_PIECE_LORE_PACK.metadata.universeId, 'Q16682047');
  assert.equal(GREEK_MYTHOLOGY_LORE_PACK.metadata.universeId, 'Q34726');

  const aiTopic = SAMPLE_TOPICS.find((t) => t.id === 'artificial-intelligence')!;
  assert.equal(aiTopic.connections.some((c) => c.id === 'black-holes'), false);
});

test('distinct One Piece manga (Q28667972) and anime (Q710324) resolve to Q16682047 without merging', async () => {
  const manga = makeEntity({ id: 'Q28667972', label: 'One Piece', entityTypeIds: ['Q21198342'] });
  const anime = makeEntity({ id: 'Q710324', label: 'One Piece', entityTypeIds: ['Q63952888'] });

  const mangaCls = await classifyWikidataEntity(manga);
  const animeCls = await classifyWikidataEntity(anime);
  assert.equal(mangaCls.classification, 'fictional-work');
  assert.equal(animeCls.classification, 'fictional-work');

  const mangaUniv = await resolveFictionalUniverseAndMetadata({
    entity: manga,
    classification: mangaCls.classification,
    relationships: [],
  });
  const animeUniv = await resolveFictionalUniverseAndMetadata({
    entity: anime,
    classification: animeCls.classification,
    relationships: [],
  });
  assert.equal(mangaUniv.universe?.id, 'Q16682047');
  assert.equal(animeUniv.universe?.id, 'Q16682047');
  assert.notEqual(manga.id, anime.id);
});

test('mythological Greek deity (Q22989102) classifies as mythological while physical Mount Olympus (Q80344) is real-world', async () => {
  const greekDeity = makeEntity({
    id: 'Q22989102',
    label: 'Greek deity',
    entityTypeIds: [],
    statements: [
      {
        statementId: 's1',
        subjectEntityId: 'Q22989102',
        propertyId: 'P1080',
        objectEntityId: 'Q34726',
        rank: 'normal',
        qualifiers: [],
        references: [],
      },
    ],
  });
  const deityCls = await classifyWikidataEntity(greekDeity);
  assert.equal(deityCls.classification, 'mythological');
  assert.ok(deityCls.evidence.includes('entity:Q22989102'));

  const physicalOlympus = makeEntity({
    id: 'Q80344',
    label: 'Mount Olympus',
    entityTypeIds: ['Q8502'], // mountain
  });
  const olympusCls = await classifyWikidataEntity(physicalOlympus);
  assert.equal(olympusCls.classification, 'real-world');
});

test('continuity-safe relationship IDs preserve distinct Manga vs Anime continuities', () => {
  const mangaEdgeId = buildRelationshipEdgeId({
    sourceId: 'Q477948',
    propertyId: 'P1441',
    targetId: 'Q28667972',
    continuity: 'Manga',
  });
  const animeEdgeId = buildRelationshipEdgeId({
    sourceId: 'Q477948',
    propertyId: 'P1441',
    targetId: 'Q28667972',
    continuity: 'Anime',
  });
  assert.notEqual(mangaEdgeId, animeEdgeId);
});

test('complementary prose descriptions do not conflict; structured claims conflict only in identical context', () => {
  assert.equal(
    areDescriptionsConflicting(
      'Serialized in Weekly Shonen Jump since 1997.',
      'Anime adaptation began airing in 1999.'
    ),
    false
  );

  const differentScope = detectStructuredClaimConflicts({
    localClaims: [{ propertyId: 'P571', value: '1997', continuity: 'Manga', source: 'A' }],
    remoteClaims: [{ propertyId: 'P571', value: '1999', continuity: 'Anime', source: 'B' }],
  });
  assert.equal(differentScope.length, 0);

  const sameScope = detectStructuredClaimConflicts({
    localClaims: [{ propertyId: 'P571', value: '1997', continuity: 'Manga', source: 'A' }],
    remoteClaims: [{ propertyId: 'P571', value: '1998', continuity: 'Manga', source: 'B' }],
  });
  assert.equal(sameScope.length, 1);
});

test('root topic expansion adds remaining supported relationships without duplicates and detects exhaustion', () => {
  const root: GraphConceptNode = {
    id: 'Q11660',
    title: 'Artificial Intelligence',
    category: 'Core Topic',
    summary: 'AI summary',
    mode: 'real-world',
    isCentral: true,
    wikidataId: 'Q11660',
  };
  const existingChild: GraphConceptNode = {
    id: 'Q7251',
    title: 'Alan Turing',
    category: 'discoverer or inventor',
    summary: 'Turing',
    mode: 'real-world',
    wikidataId: 'Q7251',
  };
  const existingEdge: GraphRelationshipEdge = {
    id: 'edge:Q11660:P61:Q7251',
    source: 'Q11660',
    target: 'Q7251',
    label: 'discoverer or inventor',
    propertyId: 'P61',
  };

  const enrichment: WikidataEnrichmentResult = {
    entity: makeEntity({ id: 'Q11660', label: 'artificial intelligence' }),
    classification: 'real-world',
    contentMode: 'real-world',
    classificationLabel: 'Real-World Entity',
    relationships: [
      {
        id: 'rel1',
        sourceId: 'Q11660',
        targetId: 'Q7251',
        targetLabel: 'Alan Turing',
        propertyId: 'P61',
        label: 'discoverer or inventor',
        direction: 'outbound',
        statementId: 's1',
        rank: 'normal',
        provenance: SRC,
        relevanceScore: 90,
        classification: 'real-world',
      },
      {
        id: 'rel2',
        sourceId: 'Q11660',
        targetId: 'Q2539',
        targetLabel: 'machine learning',
        propertyId: 'P527',
        label: 'has part',
        direction: 'outbound',
        statementId: 's2',
        rank: 'normal',
        provenance: SRC,
        relevanceScore: 88,
        classification: 'real-world',
      },
    ],
    partial: false,
  };

  const expanded = applyAsyncExpansionResult({
    currentNodes: [root, existingChild],
    currentEdges: [existingEdge],
    sourceNodeId: 'Q11660',
    wikidataEnrichment: enrichment,
  });

  // Q7251 is not duplicated; Q2539 is added
  assert.equal(expanded.nodes.filter((n) => n.id === 'Q7251').length, 1);
  assert.ok(expanded.nodes.some((n) => n.id === 'Q2539'));
  assert.ok(expanded.addedCount > 0);

  // Expanding again with no remaining relationships yields addedCount === 0 (exhausted)
  const exhausted = applyAsyncExpansionResult({
    currentNodes: expanded.nodes,
    currentEdges: expanded.edges,
    sourceNodeId: 'Q11660',
    wikidataEnrichment: enrichment,
  });
  assert.equal(exhausted.addedCount, 0);
});
