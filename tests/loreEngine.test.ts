import test from 'node:test';
import assert from 'node:assert/strict';
import { GREEK_MYTHOLOGY_LORE_PACK } from '../src/data/lorePacks/greekMythologyPack.ts';
import { ONE_PIECE_LORE_PACK } from '../src/data/lorePacks/onePiecePack.ts';
import { mergeLoreAndWikimediaKnowledge } from '../src/services/knowledge/knowledgeMerger.ts';
import { LocalLoreProvider } from '../src/services/knowledge/localLoreProvider.ts';
import { validateLorePack } from '../src/services/knowledge/lorePackValidator.ts';
import { matchesExplorationPerspective } from '../src/services/knowledge/universeResolver.ts';
import type { LorePack } from '../src/types/lorePack.ts';
import type {
  KnowledgeTopic,
  WikidataEnrichmentResult,
} from '../src/types/knowledge.ts';

test('bundled One Piece and Greek Mythology packs pass deterministic validation', () => {
  const opResult = validateLorePack(ONE_PIECE_LORE_PACK);
  assert.equal(opResult.valid, true, JSON.stringify(opResult.errors));
  assert.ok(ONE_PIECE_LORE_PACK.entities.length >= 12);
  assert.ok(ONE_PIECE_LORE_PACK.relationships.length >= 10);

  const gmResult = validateLorePack(GREEK_MYTHOLOGY_LORE_PACK);
  assert.equal(gmResult.valid, true, JSON.stringify(gmResult.errors));
  assert.ok(GREEK_MYTHOLOGY_LORE_PACK.entities.length >= 12);
  assert.ok(GREEK_MYTHOLOGY_LORE_PACK.relationships.length >= 10);
});

test('validateLorePack rejects malformed packs with actionable errors', () => {
  const brokenPack: LorePack = {
    ...ONE_PIECE_LORE_PACK,
    metadata: {
      ...ONE_PIECE_LORE_PACK.metadata,
      schemaVersion: '0.0.1',
      license: { name: '', attributionText: '' },
      sources: [],
    },
    entities: [
      ONE_PIECE_LORE_PACK.entities[0],
      {
        ...ONE_PIECE_LORE_PACK.entities[0], // duplicate entity ID + conflicting Q-ID
      },
      {
        ...ONE_PIECE_LORE_PACK.entities[1],
        universeId: 'Q_WRONG_UNIVERSE',
        sources: [],
      },
    ],
    relationships: [
      {
        ...ONE_PIECE_LORE_PACK.relationships[0],
        targetId: 'nonexistent-target',
        type: 'invalid_type' as LorePack['relationships'][0]['type'],
        sources: [],
      },
      {
        ...ONE_PIECE_LORE_PACK.relationships[0], // duplicate relationship ID
      },
    ],
  };

  const result = validateLorePack(brokenPack);
  assert.equal(result.valid, false);
  const codes = new Set(result.errors.map((e) => e.code));
  assert.ok(codes.has('INVALID_SCHEMA_VERSION'));
  assert.ok(codes.has('INVALID_LICENSE'));
  assert.ok(codes.has('MISSING_PROVENANCE'));
  assert.ok(codes.has('DUPLICATE_ENTITY_ID'));
  assert.ok(codes.has('INVALID_UNIVERSE_REFERENCE'));
  assert.ok(codes.has('MISSING_RELATIONSHIP_TARGET'));
  assert.ok(codes.has('UNSUPPORTED_RELATIONSHIP_TYPE'));
  assert.ok(codes.has('DUPLICATE_RELATIONSHIP_ID'));
});

test('LocalLoreProvider searches by name and aliases and resolves offline bundles', async () => {
  const provider = new LocalLoreProvider({
    'one-piece': async () => ONE_PIECE_LORE_PACK,
    'greek-mythology': async () => GREEK_MYTHOLOGY_LORE_PACK,
  });

  // Alias search: "Straw Hat Luffy" -> Monkey D. Luffy
  const luffyResults = await provider.searchTopics('Straw Hat Luffy');
  assert.ok(luffyResults.some((r) => r.title === 'Monkey D. Luffy'));

  // Alias search: "Ulysses" -> Odysseus
  const odysseusResults = await provider.searchTopics('Ulysses');
  assert.ok(odysseusResults.some((r) => r.title === 'Odysseus'));

  // Offline bundle + relationship retrieval
  const bundle = await provider.resolveEntityBundle('lore:one-piece:monkey-d-luffy');
  assert.ok(bundle);
  assert.equal(bundle.entity.name, 'Monkey D. Luffy');
  assert.equal(bundle.universe.name, 'One Piece universe');
  assert.ok(bundle.relationships.length >= 3);
  assert.equal(bundle.relationships[0].continuity, 'Manga');
});

test('mergeLoreAndWikimediaKnowledge deduplicates verified Q-IDs, preserves all provenances, and records conflicts', async () => {
  const provider = new LocalLoreProvider({
    'one-piece': async () => ONE_PIECE_LORE_PACK,
  });
  const loreBundle = await provider.resolveEntityBundle('Q477948');
  assert.ok(loreBundle);

  const wikiTopic: KnowledgeTopic = {
    id: 'wiki:Monkey_D._Luffy',
    title: 'Monkey D. Luffy',
    description: 'Fictional character from One Piece',
    summary: 'Monkey D. Luffy is the main protagonist of One Piece.',
    mode: 'fictional',
    wikidataId: 'Q477948',
    retrievedAt: '2026-12-10T00:00:00.000Z',
    provenance: 'wikipedia',
    sources: [
      {
        id: 'wikipedia:luffy',
        provider: 'wikipedia',
        title: 'Monkey D. Luffy',
        url: 'https://en.wikipedia.org/wiki/Monkey_D._Luffy',
        retrievedAt: '2026-12-10T00:00:00.000Z',
        revisionId: '12345',
        license: 'CC BY-SA 4.0',
      },
    ],
  };

  const wikidataEnrichment: WikidataEnrichmentResult = {
    entity: {
      id: 'Q477948',
      label: 'Monkey D. Luffy',
      description: 'fictional character from One Piece',
      entityTypeIds: ['Q115537581'],
      sitelinks: {},
      statements: [],
      retrievedAt: '2026-12-10T00:00:00.000Z',
      source: {
        id: 'wikidata:Q477948',
        provider: 'wikidata',
        title: 'Monkey D. Luffy',
        url: 'https://www.wikidata.org/wiki/Q477948',
        retrievedAt: '2026-12-10T00:00:00.000Z',
        license: 'CC0 1.0',
      },
    },
    classification: 'fictional-entity',
    contentMode: 'fictional',
    classificationLabel: 'Fictional Entity',
    classificationNote: 'Wikidata classification.',
    relationships: [
      {
        id: 'rel:Q477948:P1441:Q28667972',
        sourceId: 'Q477948',
        targetId: 'Q28667972', // Same Q-ID as one-piece-manga in lore pack!
        targetLabel: 'One Piece',
        propertyId: 'P1441',
        label: 'present in work',
        direction: 'outbound',
        statementId: 'stmt-1',
        rank: 'normal',
        provenance: {
          id: 'wikidata:Q477948',
          provider: 'wikidata',
          title: 'Monkey D. Luffy',
          retrievedAt: '2026-12-10T00:00:00.000Z',
        },
        relevanceScore: 95,
        classification: 'fictional-entity',
      },
    ],
    partial: false,
  };

  const merged = mergeLoreAndWikimediaKnowledge({
    loreBundle,
    wikiTopic,
    wikidataEnrichment,
  });

  // Central node uses canonical Q-ID and preserves all 3 sources
  assert.equal(merged.centralNode.id, 'Q477948');
  assert.equal(merged.centralNode.summarySource?.provider, 'wikipedia');
  assert.equal(merged.centralNode.entitySource?.provider, 'wikidata');
  assert.equal(merged.centralNode.loreSource?.provider, 'lore-pack');

  // Shared target Q28667972 is NOT duplicated in nodes
  const onePieceNodes = merged.dataset.initialNodes.filter(
    (n) => n.id === 'Q28667972'
  );
  assert.equal(onePieceNodes.length, 1);

  // Complementary descriptions do not produce false-alarm conflicts
  assert.equal(merged.conflicts.length, 0);

  // Genuine canon status conflict IS preserved
  const conflictingMerged = mergeLoreAndWikimediaKnowledge({
    loreBundle,
    wikiTopic,
    wikidataEnrichment: {
      ...wikidataEnrichment,
      fictionalMeta: {
        category: 'Character',
        canonStatus: 'non-canon',
        provenance: wikidataEnrichment.entity.source,
        spoilerStatus: 'unknown',
      },
    },
  });
  assert.equal(conflictingMerged.conflicts.length, 1);
  assert.equal(conflictingMerged.conflicts[0].field, 'Continuity / Canon Status');
});

test('explicit relationship perspective overrides target classification assumptions', () => {
  // In-universe occupation/role stays in-universe even if target is a real-world concept
  assert.equal(
    matchesExplorationPerspective(
      'lore:member_of',
      'in-universe',
      'real-world',
      'in-universe'
    ),
    true
  );
  assert.equal(
    matchesExplorationPerspective(
      'lore:member_of',
      'real-world',
      'real-world',
      'in-universe'
    ),
    false
  );
  assert.equal(
    matchesExplorationPerspective(
      'lore:created_by',
      'real-world',
      'fictional-work',
      'real-world'
    ),
    true
  );
});

test('Greek Mythology pack preserves distinct traditions and non-applicable canon status', () => {
  const zeus = GREEK_MYTHOLOGY_LORE_PACK.entities.find((e) => e.id === 'zeus');
  assert.equal(zeus?.canonStatus, 'not-applicable');
  assert.equal(zeus?.continuity, 'Classical Greek tradition');

  const theogony = GREEK_MYTHOLOGY_LORE_PACK.entities.find(
    (e) => e.id === 'theogony'
  );
  assert.equal(theogony?.continuity, 'Hesiodic tradition');

  const iliad = GREEK_MYTHOLOGY_LORE_PACK.entities.find((e) => e.id === 'iliad');
  assert.equal(iliad?.continuity, 'Homeric tradition');
});
