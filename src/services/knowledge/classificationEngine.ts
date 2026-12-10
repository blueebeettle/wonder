import type {
  ContentMode,
  EntityClassification,
  KnowledgeEntity,
} from '../../types/knowledge';
import { wikidataProvider } from './wikidataProvider.ts';

const DISAMBIGUATION_QIDS = new Set([
  'Q4167410', // Wikimedia disambiguation page
  'Q22808320', // Wikimedia human name disambiguation page
]);

const FICTIONAL_ENTITY_QIDS = new Set([
  'Q95074', // fictional character
  'Q15632617', // fictional human
  'Q14897293', // fictional entity
  'Q15773347', // fictional humanoid
  'Q115537581', // anime/manga character
  'Q80447738', // manga character
  'Q15773317', // television character
  'Q16510064', // literary character
  'Q3658341', // literary character
  'Q559618', // fictional universe
  'Q3895768', // fictional location
  'Q1439972', // fictional country
  'Q20671645', // fictional planet
  'Q1779104', // fictional school
  'Q14623646', // fictional organization
  'Q18151994', // fictional group of characters
  'Q21070568', // human who may be fictional
  'Q21192427', // fictional species
  'Q2374351', // fictional object
]);

const MYTHOLOGICAL_QIDS = new Set([
  'Q34726', // Greek mythology
  'Q22989102', // Greek deity (type/concept)
  'Q178885', // deity
  'Q22988604', // Greek deity
  'Q11688446', // Roman deity
  'Q4271324', // mythical character
  'Q24334299', // mythological figure
  'Q2239243', // mythical creature
  'Q113103667', // Olympian god
  'Q101609', // Twelve Olympians
  'Q23955658', // mythological place
]);

const MYTHOLOGICAL_TRADITION_UNIVERSE_QIDS = new Set([
  'Q34726', // Greek mythology
]);

const NARRATIVE_UNIVERSE_QIDS = new Set([
  'Q559618', // fictional universe
]);

const FICTIONAL_WORK_QIDS = new Set([
  'Q7725634', // literary work
  'Q47461344', // written work
  'Q8274', // manga
  'Q21198342', // manga series
  'Q1107', // anime
  'Q63952888', // anime television series
  'Q196600', // media franchise
  'Q5398426', // television series
  'Q11424', // film
  'Q7889', // video game
  'Q17537576', // creative work
  'Q277759', // book series
  'Q7058673', // media franchise
  'Q24856', // film series
  'Q1667921', // novel series
]);

const REAL_WORLD_QIDS = new Set([
  'Q5', // human
  'Q6256', // country
  'Q3624078', // sovereign state
  'Q3024240', // historical country
  'Q515', // city
  'Q8502', // mountain
  'Q589', // black hole
  'Q17444909', // type of astronomical object
  'Q11862829', // academic discipline
  'Q1047113', // field of study
  'Q17737', // theory
  'Q41176', // building
  'Q16521', // taxon
  'Q11344', // chemical element
  'Q9143', // programming language
  'Q1190554', // occurrence
  'Q198', // war
  'Q43229', // organization
  'Q3918', // university
  'Q17334923', // physical location
  'Q82794', // geographic region
  'Q4830453', // business
  'Q2424752', // product
  'Q151885', // concept
  'Q12909644', // political ideology
  'Q11019', // machine
  'Q7397', // software
  'Q523', // star
  'Q318', // galaxy
]);

export interface ClassificationOutput {
  classification: EntityClassification;
  contentMode: ContentMode;
  classificationLabel: string;
  classificationNote: string;
  evidence: string[];
}

const MAX_TRAVERSAL_DEPTH = 2;
const subclassCache = new Map<string, string[]>();

function extractTypeTargets(
  claims: Record<string, Array<{ rank?: string; mainsnak?: { snaktype?: string; datavalue?: { type?: string; value?: unknown } } }>> | undefined,
  propId: string
): string[] {
  const list = claims?.[propId];
  if (!Array.isArray(list)) return [];
  const targets: string[] = [];
  for (const claim of list) {
    if (claim.rank === 'deprecated') continue;
    const val = claim.mainsnak?.datavalue?.value;
    if (
      claim.mainsnak?.snaktype === 'value' &&
      claim.mainsnak?.datavalue?.type === 'wikibase-entityid' &&
      val &&
      typeof val === 'object' &&
      typeof (val as { id?: string }).id === 'string'
    ) {
      targets.push((val as { id: string }).id);
    }
  }
  return targets;
}

async function expandSubclassTypes(
  seedTypeIds: string[],
  signal?: AbortSignal
): Promise<Set<string>> {
  const visited = new Set<string>(seedTypeIds);
  let frontier = [...seedTypeIds];

  for (let depth = 0; depth < MAX_TRAVERSAL_DEPTH && frontier.length > 0; depth++) {
    const uncached = frontier.filter((id) => !subclassCache.has(id));
    if (uncached.length > 0) {
      try {
        const batch = await wikidataProvider.getEntitiesLightBatch(
          uncached,
          'claims',
          signal
        );
        for (const id of uncached) {
          const raw = batch[id];
          const parents = extractTypeTargets(
            raw?.claims as Parameters<typeof extractTypeTargets>[0],
            'P279'
          );
          subclassCache.set(id, parents);
        }
      } catch {
        // If subclass lookup fails, continue with already-known types
        break;
      }
    }

    const nextFrontier: string[] = [];
    for (const id of frontier) {
      const parents = subclassCache.get(id) ?? [];
      for (const parentId of parents) {
        if (!visited.has(parentId)) {
          visited.add(parentId);
          nextFrontier.push(parentId);
        }
      }
    }
    frontier = nextFrontier;
  }

  return visited;
}

export async function classifyWikidataEntity(
  entity: KnowledgeEntity,
  signal?: AbortSignal
): Promise<ClassificationOutput> {
  const directTypes = entity.entityTypeIds;
  const p1080Targets = entity.statements
    .filter((s) => s.propertyId === 'P1080' && s.rank !== 'deprecated' && s.objectEntityId)
    .map((s) => s.objectEntityId as string);
  const hasFictionalUniverse = p1080Targets.length > 0;
  const hasMythologicalUniverse = p1080Targets.some((id) =>
    MYTHOLOGICAL_TRADITION_UNIVERSE_QIDS.has(id)
  );

  // Check direct disambiguation first
  if (directTypes.some((id) => DISAMBIGUATION_QIDS.has(id))) {
    const matched = directTypes.filter((id) => DISAMBIGUATION_QIDS.has(id));
    return {
      classification: 'disambiguation',
      contentMode: 'unknown',
      classificationLabel: 'Disambiguation',
      classificationNote:
        'Wikidata identifies this as a disambiguation page rather than a single entity.',
      evidence: matched.map((id) => `P31:${id}`),
    };
  }

  // Gather P31 + bounded P279 closure
  const directSubclasses = entity.statements
    .filter((s) => s.propertyId === 'P279' && s.rank !== 'deprecated' && s.objectEntityId)
    .map((s) => s.objectEntityId as string);

  const allTypes = await expandSubclassTypes(
    Array.from(new Set([...directTypes, ...directSubclasses])),
    signal
  );

  // Check mythology BEFORE modern fictional entities so Greek/traditional myths are never mislabeled
  const mythMatches = Array.from(allTypes).filter((id) =>
    MYTHOLOGICAL_QIDS.has(id)
  );
  if (
    MYTHOLOGICAL_QIDS.has(entity.id) ||
    hasMythologicalUniverse ||
    mythMatches.length > 0
  ) {
    const evidence = [
      ...(MYTHOLOGICAL_QIDS.has(entity.id) ? [`entity:${entity.id}`] : []),
      ...(hasMythologicalUniverse ? ['P1080:Q34726'] : []),
      ...mythMatches.map((id) => `type:${id}`),
    ];
    return {
      classification: 'mythological',
      contentMode: 'fictional',
      classificationLabel: 'Mythological Entity',
      classificationNote:
        'Classified as a mythological tradition, figure, deity, or concept via Wikidata claims (kept distinct from modern fiction).',
      evidence,
    };
  }

  const universeMatches = Array.from(allTypes).filter((id) =>
    NARRATIVE_UNIVERSE_QIDS.has(id)
  );
  if (universeMatches.length > 0) {
    return {
      classification: 'fictional-entity',
      contentMode: 'fictional',
      classificationLabel: 'Narrative Universe',
      classificationNote:
        'Classified as a fictional narrative universe via Wikidata type claims.',
      evidence: universeMatches.map((id) => `type:${id}`),
    };
  }

  const workMatches = Array.from(allTypes).filter((id) =>
    FICTIONAL_WORK_QIDS.has(id)
  );
  if (workMatches.length > 0 && !hasFictionalUniverse) {
    return {
      classification: 'fictional-work',
      contentMode: 'real-world',
      classificationLabel: 'Creative / Fictional Work',
      classificationNote:
        'Classified as a real-world creative or literary work (distinguished from fictional characters inside it).',
      evidence: workMatches.map((id) => `type:${id}`),
    };
  }

  const fictionalMatches = Array.from(allTypes).filter((id) =>
    FICTIONAL_ENTITY_QIDS.has(id)
  );
  if (hasFictionalUniverse || fictionalMatches.length > 0) {
    return {
      classification: 'fictional-entity',
      contentMode: 'fictional',
      classificationLabel: 'Fictional Entity',
      classificationNote:
        'Classified as a fictional entity via Wikidata instance/subclass or fictional-universe claims.',
      evidence: [
        ...p1080Targets.map((id) => `P1080:${id}`),
        ...fictionalMatches.map((id) => `type:${id}`),
      ],
    };
  }

  const realWorldMatches = Array.from(allTypes).filter((id) =>
    REAL_WORLD_QIDS.has(id)
  );
  if (realWorldMatches.length > 0) {
    return {
      classification: 'real-world',
      contentMode: 'real-world',
      classificationLabel: 'Real-World Entity',
      classificationNote:
        'Classified as a real-world entity via Wikidata instance/subclass claims.',
      evidence: realWorldMatches.map((id) => `type:${id}`),
    };
  }

  return {
    classification: 'unknown',
    contentMode: 'unknown',
    classificationLabel: 'Unconfirmed',
    classificationNote:
      'Wikidata types did not match a definitive category; treated conservatively as unconfirmed.',
    evidence: [],
  };
}
