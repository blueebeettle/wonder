import test from 'node:test';
import assert from 'node:assert/strict';
import { GREEK_MYTHOLOGY_LORE_PACK } from '../src/data/lorePacks/greekMythologyPack.ts';
import { ONE_PIECE_LORE_PACK } from '../src/data/lorePacks/onePiecePack.ts';
import {
  filterGraphByPerspectiveAndCategory,
  getAvailableCategoryFilters,
  getNodeCategoryBucket,
} from '../src/services/knowledge/graphFilters.ts';
import {
  areDescriptionsConflicting,
  detectStructuredClaimConflicts,
} from '../src/services/knowledge/knowledgeMerger.ts';
import { validateLorePack } from '../src/services/knowledge/lorePackValidator.ts';
import {
  LocalLoreProvider,
} from '../src/services/knowledge/localLoreProvider.ts';
import { shouldHideSpoiler } from '../src/services/knowledge/spoilerPolicy.ts';
import type { GraphConceptNode, GraphRelationshipEdge } from '../src/types/graph.ts';

test('verified canonical mappings are present and ambiguous entities remain local-only', () => {
  assert.equal(validateLorePack(ONE_PIECE_LORE_PACK).valid, true);
  assert.equal(validateLorePack(GREEK_MYTHOLOGY_LORE_PACK).valid, true);

  const zoro = ONE_PIECE_LORE_PACK.entities.find((e) => e.id === 'roronoa-zoro');
  const sunny = ONE_PIECE_LORE_PACK.entities.find((e) => e.id === 'thousand-sunny');
  const nami = ONE_PIECE_LORE_PACK.entities.find((e) => e.id === 'nami');
  const aegis = GREEK_MYTHOLOGY_LORE_PACK.entities.find((e) => e.id === 'aegis');

  assert.equal(zoro?.wikidataId, 'Q858432');
  assert.equal(sunny?.wikidataId, 'Q1154525');
  assert.equal(nami?.wikidataId, undefined);
  assert.equal(aegis?.wikidataId, undefined);
});

test('complementary descriptions never raise heuristic conflicts; structured claims conflict only in same context', () => {
  assert.equal(
    areDescriptionsConflicting(
      'Japanese manga series serialized since 1997.',
      'Japanese anime television series since 1999.'
    ),
    false
  );

  // Same property + different continuities => NO conflict
  assert.equal(
    detectStructuredClaimConflicts({
      localClaims: [
        {
          propertyId: 'P571',
          value: '1997',
          continuity: 'Manga',
          source: 'Manga Pack',
        },
      ],
      remoteClaims: [
        {
          propertyId: 'P571',
          value: '1999',
          continuity: 'Anime',
          source: 'Wikidata',
        },
      ],
    }).length,
    0
  );

  // Same property + same continuity + conflicting values => conflict recorded
  assert.equal(
    detectStructuredClaimConflicts({
      localClaims: [
        {
          propertyId: 'P571',
          value: '1997',
          continuity: 'Manga',
          source: 'Manga Pack',
        },
      ],
      remoteClaims: [
        {
          propertyId: 'P571',
          value: '1998',
          continuity: 'Manga',
          source: 'Wikidata',
        },
      ],
    }).length,
    1
  );
});

test('category filtering and combined perspective filtering preserve central node and prevent dangling edges', () => {
  const nodes: GraphConceptNode[] = [
    {
      id: 'Q477948',
      title: 'Monkey D. Luffy',
      category: 'Character',
      fictionalCategory: 'Character',
      summary: 'Captain',
      mode: 'fictional',
      isCentral: true,
    },
    {
      id: 'Q593778',
      title: 'Straw Hat Pirates',
      category: 'Faction',
      fictionalCategory: 'Faction',
      summary: 'Crew',
      mode: 'fictional',
    },
    {
      id: 'Q2010',
      title: 'Eiichiro Oda',
      category: 'Unknown',
      fictionalCategory: 'Unknown',
      summary: 'Creator',
      mode: 'real-world',
    },
    {
      id: 'Q1156774',
      title: 'Devil Fruits',
      category: 'Ability',
      fictionalCategory: 'Ability',
      summary: 'Fruits',
      mode: 'fictional',
    },
  ];

  const edges: GraphRelationshipEdge[] = [
    {
      id: 'e1',
      source: 'Q477948',
      target: 'Q593778',
      label: 'captain of',
      propertyId: 'lore:member_of',
      perspective: 'in-universe',
    },
    {
      id: 'e2',
      source: 'Q477948',
      target: 'Q2010',
      label: 'created by',
      propertyId: 'P170',
      perspective: 'real-world',
    },
    {
      id: 'e3',
      source: 'Q477948',
      target: 'Q1156774',
      label: 'ate',
      propertyId: 'lore:possesses_ability',
      perspective: 'in-universe',
    },
  ];

  assert.equal(getNodeCategoryBucket(nodes[2]), 'other');
  const available = getAvailableCategoryFilters(nodes, 'Q477948');
  assert.deepEqual(available, ['all', 'Faction', 'Ability', 'other']);

  // Combined: In-Universe + Faction keeps only Luffy + Straw Hat Pirates + e1 (no dangling edges)
  const filtered = filterGraphByPerspectiveAndCategory({
    nodes,
    edges,
    rootTopicId: 'Q477948',
    perspective: 'in-universe',
    categoryFilter: 'Faction',
  });

  assert.deepEqual(
    filtered.visibleNodes.map((n) => n.id),
    ['Q477948', 'Q593778']
  );
  assert.deepEqual(
    filtered.visibleEdges.map((e) => e.id),
    ['e1']
  );
  // Original nodes array remains intact (filtered knowledge is not deleted)
  assert.equal(nodes.length, 4);
});

test('spoilerPolicy enforces cautious, balanced, unrestricted, mythology, and individual reveal', () => {
  // Cautious hides both explicit spoilers and unknown status
  assert.equal(
    shouldHideSpoiler({ spoilerStatus: 'contains-spoilers', policy: 'cautious' }),
    true
  );
  assert.equal(
    shouldHideSpoiler({ spoilerStatus: 'unknown', policy: 'cautious' }),
    true
  );

  // Balanced hides explicit spoilers, allows unknown
  assert.equal(
    shouldHideSpoiler({ spoilerStatus: 'contains-spoilers', policy: 'balanced' }),
    true
  );
  assert.equal(
    shouldHideSpoiler({ spoilerStatus: 'unknown', policy: 'balanced' }),
    false
  );

  // Unrestricted shows everything
  assert.equal(
    shouldHideSpoiler({ spoilerStatus: 'contains-spoilers', policy: 'unrestricted' }),
    false
  );

  // Individual reveal overrides hiding for that item only
  assert.equal(
    shouldHideSpoiler({
      spoilerStatus: 'contains-spoilers',
      policy: 'balanced',
      isIndividuallyRevealed: true,
    }),
    false
  );

  // Mythology does not hide unknown status as plot spoiler under cautious
  assert.equal(
    shouldHideSpoiler({
      spoilerStatus: 'unknown',
      policy: 'cautious',
      isMythological: true,
    }),
    false
  );
});

test('bundled lore packs support 3-level search and expansion with zero network calls', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new TypeError('Network disabled (offline)');
  }) as typeof fetch;

  try {
    const provider = new LocalLoreProvider({
      'one-piece': async () => ONE_PIECE_LORE_PACK,
      'greek-mythology': async () => GREEK_MYTHOLOGY_LORE_PACK,
    });

    const hits = await provider.searchTopics('Straw Hat Luffy');
    assert.ok(hits.some((h) => h.id === 'lore:one-piece:monkey-d-luffy'));

    const lvl0 = await provider.resolveEntityBundle('lore:one-piece:monkey-d-luffy');
    assert.ok(lvl0);
    const lvl1 = await provider.resolveEntityBundle('lore:one-piece:straw-hat-pirates');
    assert.ok(lvl1);
    const lvl2 = await provider.resolveEntityBundle('lore:one-piece:thousand-sunny');
    assert.ok(lvl2);
    const lvl3 = await provider.resolveEntityBundle('lore:one-piece:gomu-gomu-no-mi');
    assert.ok(lvl3);

    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
