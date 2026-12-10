import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchesExplorationPerspective,
  resolveCanonStatus,
  resolveFictionalCategory,
  resolveFictionalUniverseAndMetadata,
} from '../src/services/knowledge/universeResolver.ts';
import type {
  KnowledgeEntity,
  KnowledgeSource,
} from '../src/types/knowledge.ts';

const WIKIDATA_SOURCE: KnowledgeSource = {
  id: 'wikidata:test',
  provider: 'wikidata',
  title: 'Test Entity',
  url: 'https://www.wikidata.org/wiki/Q477948',
  retrievedAt: '2026-12-10T00:00:00.000Z',
  license: 'CC0 1.0',
};

function makeEntity(overrides: Partial<KnowledgeEntity>): KnowledgeEntity {
  return {
    id: 'Q999999',
    label: 'Test Entity',
    entityTypeIds: [],
    sitelinks: {},
    statements: [],
    source: WIKIDATA_SOURCE,
    retrievedAt: '2026-12-10T00:00:00.000Z',
    ...overrides,
  };
}

test('perspective filtering separates real-world creator properties from in-universe properties without altering entity classification', () => {
  // Real-world perspective includes creator/author (P50, P170) and excludes in-universe (P1080, P1441)
  assert.equal(matchesExplorationPerspective('P50', 'real-world', 'fictional-work'), true);
  assert.equal(matchesExplorationPerspective('P170', 'real-world', 'fictional-entity'), true);
  assert.equal(matchesExplorationPerspective('P1080', 'real-world', 'fictional-entity'), false);
  assert.equal(matchesExplorationPerspective('P1441', 'real-world', 'fictional-entity'), false);

  // In-universe perspective includes P1080, P1441, P840 and excludes P50, P170
  assert.equal(matchesExplorationPerspective('P1080', 'in-universe', 'fictional-entity'), true);
  assert.equal(matchesExplorationPerspective('P1441', 'in-universe', 'fictional-entity'), true);
  assert.equal(matchesExplorationPerspective('P840', 'in-universe', 'fictional-entity'), true);
  assert.equal(matchesExplorationPerspective('P50', 'in-universe', 'fictional-work'), false);
});

test('universe identity resolves verified universes and keeps mythology distinct', async () => {
  const luffy = makeEntity({
    id: 'Q477948',
    label: 'Monkey D. Luffy',
    entityTypeIds: ['Q115537581'],
    statements: [
      {
        statementId: 'stmt-1',
        subjectEntityId: 'Q477948',
        propertyId: 'P1080',
        objectEntityId: 'Q16682047',
        rank: 'normal',
        qualifiers: [],
        references: [],
      },
    ],
  });

  const luffyResolved = await resolveFictionalUniverseAndMetadata({
    entity: luffy,
    classification: 'fictional-entity',
    relationships: [],
  });

  assert.equal(luffyResolved.universe?.id, 'Q16682047');
  assert.equal(luffyResolved.universe?.name, 'One Piece universe');
  assert.equal(luffyResolved.fictionalMeta?.category, 'Character');
  assert.equal(luffyResolved.fictionalMeta?.spoilerStatus, 'unknown');

  const zeus = makeEntity({
    id: 'Q34201',
    label: 'Zeus',
    description: 'king of the gods in Greek mythology',
    entityTypeIds: ['Q22988604'],
  });

  const zeusResolved = await resolveFictionalUniverseAndMetadata({
    entity: zeus,
    classification: 'mythological',
    relationships: [
      {
        id: 'rel:1',
        sourceId: 'Q34201',
        targetId: 'Q34726',
        targetLabel: 'Greek mythology',
        propertyId: 'P361',
        label: 'part of',
        direction: 'outbound',
        statementId: 'stmt-z',
        rank: 'normal',
        provenance: WIKIDATA_SOURCE,
        relevanceScore: 80,
        classification: 'mythological',
      },
    ],
  });

  assert.equal(zeusResolved.universe?.id, 'Q34726');
  assert.equal(zeusResolved.universe?.isMythologicalTradition, true);
  assert.equal(zeusResolved.fictionalMeta?.category, 'Mythological Entity');
});

test('canon status stays unknown unless evidence supports it, and not-applicable for real-world/mythology', () => {
  const plainCharacter = makeEntity({ id: 'Q477948', entityTypeIds: ['Q95074'] });
  assert.equal(resolveCanonStatus(plainCharacter, 'fictional-entity'), 'unknown');

  // P144 (based on) alone must NOT automatically imply adaptation-specific canon status
  const adaptedWork = makeEntity({
    id: 'Q2',
    statements: [
      {
        statementId: 'stmt-p144',
        subjectEntityId: 'Q2',
        propertyId: 'P144',
        objectEntityId: 'Q1',
        rank: 'normal',
        qualifiers: [],
        references: [],
      },
    ],
  });
  assert.equal(resolveCanonStatus(adaptedWork, 'fictional-work'), 'unknown');

  const mythEntity = makeEntity({ id: 'Q34201' });
  assert.equal(resolveCanonStatus(mythEntity, 'mythological'), 'not-applicable');

  const realPerson = makeEntity({ id: 'Q7251' });
  assert.equal(resolveCanonStatus(realPerson, 'real-world'), 'not-applicable');
});

test('fictional category resolution handles characters, locations, works, and unknown', () => {
  assert.equal(
    resolveFictionalCategory(makeEntity({ entityTypeIds: ['Q3895768'] }), 'fictional-entity'),
    'Location'
  );
  assert.equal(
    resolveFictionalCategory(makeEntity({ entityTypeIds: ['Q8274'] }), 'fictional-work'),
    'Creative Work'
  );
  assert.equal(
    resolveFictionalCategory(makeEntity({ entityTypeIds: [] }), 'unknown'),
    'Unknown'
  );
});
