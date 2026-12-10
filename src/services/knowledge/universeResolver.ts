import type {
  CanonStatus,
  EntityClassification,
  ExplorationPerspective,
  FictionalEntityCategory,
  FictionalEntityMetadata,
  FictionalUniverse,
  KnowledgeEntity,
  KnowledgeRelationship,
} from '../../types/knowledge.ts';
import { wikidataProvider } from './wikidataProvider.ts';

interface CuratedUniverseRecord {
  id: string;
  name: string;
  description: string;
  relatedWorks: string[];
  wikidataId: string;
  isMythologicalTradition?: boolean;
}

const VERIFIED_UNIVERSES: Record<string, CuratedUniverseRecord> = {
  // One Piece universe
  Q106200319: {
    id: 'Q106200319',
    name: 'One Piece universe',
    description:
      'Maritime fictional world created by Eiichiro Oda, spanning the Four Blues, the Grand Line, and the Red Line.',
    relatedWorks: ['One Piece'],
    wikidataId: 'Q106200319',
  },
  // Tolkien's legendarium / Middle-earth
  Q19786: {
    id: 'Q19786',
    name: 'Middle-earth (Tolkien legendarium)',
    description:
      'Mythopoeic fantasy world created by J. R. R. Tolkien, setting of The Hobbit and The Lord of the Rings.',
    relatedWorks: ['The Hobbit', 'The Lord of the Rings', 'The Silmarillion'],
    wikidataId: 'Q19786',
  },
  Q81738: {
    id: 'Q81738',
    name: 'Tolkien legendarium',
    description:
      'Connected body of mythopoeic writings by J. R. R. Tolkien.',
    relatedWorks: ['The Hobbit', 'The Lord of the Rings', 'The Silmarillion'],
    wikidataId: 'Q81738',
  },
  // Star Wars universe
  Q462: {
    id: 'Q462',
    name: 'Star Wars',
    description:
      'Space-opera fictional universe created by George Lucas.',
    relatedWorks: ['Star Wars', 'The Empire Strikes Back', 'Return of the Jedi'],
    wikidataId: 'Q462',
  },
  Q19786052: {
    id: 'Q19786052',
    name: 'Star Wars canon',
    description: 'Primary Star Wars narrative continuity.',
    relatedWorks: ['Star Wars'],
    wikidataId: 'Q19786052',
  },
  // Wizarding World / Harry Potter universe
  Q21694923: {
    id: 'Q21694923',
    name: 'Wizarding World',
    description:
      'Fantasy universe created by J. K. Rowling, centered on Harry Potter and Fantastic Beasts.',
    relatedWorks: ['Harry Potter', 'Fantastic Beasts'],
    wikidataId: 'Q21694923',
  },
  // Naruto universe
  Q19822974: {
    id: 'Q19822974',
    name: 'Naruto universe',
    description:
      'Shinobi fictional universe created by Masashi Kishimoto.',
    relatedWorks: ['Naruto', 'Naruto: Shippuden'],
    wikidataId: 'Q19822974',
  },
  // Greek mythology (kept distinct from modern commercial franchises)
  Q34726: {
    id: 'Q34726',
    name: 'Greek mythology',
    description:
      'Traditional body of myths and oral/literary narratives of ancient Greece.',
    relatedWorks: ['Iliad', 'Odyssey', 'Theogony'],
    wikidataId: 'Q34726',
    isMythologicalTradition: true,
  },
};

// Verified mapping from well-known work Q-IDs to universe Q-IDs (when P1080 is absent on the work itself)
const WORK_TO_UNIVERSE_QID: Record<string, string> = {
  Q28667972: 'Q106200319', // One Piece manga -> One Piece universe
  Q474717: 'Q106200319', // One Piece franchise -> One Piece universe
  Q8337: 'Q21694923', // Harry Potter -> Wizarding World
  Q169846: 'Q19822974', // Naruto -> Naruto universe
  Q244293: 'Q19786', // The Lord of the Rings -> Middle-earth
  Q15228: 'Q19786', // The Lord of the Rings -> Middle-earth
};

const CHARACTER_QIDS = new Set([
  'Q95074',
  'Q15632617',
  'Q15773347',
  'Q115537581',
  'Q80447738',
  'Q15773317',
  'Q16510064',
  'Q3658341', // literary character
]);

const LOCATION_QIDS = new Set([
  'Q3895768', // fictional location
  'Q19786', // Middle-earth
  'Q559618', // fictional universe
  'Q1439972', // fictional country
  'Q20671645', // fictional planet
  'Q271669', // fictional planet / realm
  'Q1779104', // fictional school / building
]);

const FACTION_QIDS = new Set([
  'Q14623646', // fictional organization
  'Q18151994', // fictional group of characters
  'Q16207807', // fictional military organization
]);

const SPECIES_QIDS = new Set([
  'Q21192427', // fictional species
  'Q2239243', // mythical creature
]);

const ARTIFACT_QIDS = new Set([
  'Q2374351', // fictional object
  'Q4146582', // fictional weapon
]);

export function resolveFictionalCategory(
  entity: KnowledgeEntity,
  classification: EntityClassification
): FictionalEntityCategory {
  if (classification === 'mythological') return 'Mythological Entity';
  if (classification === 'fictional-work') return 'Creative Work';

  const typeIds = new Set(entity.entityTypeIds);
  if (Array.from(typeIds).some((id) => CHARACTER_QIDS.has(id))) return 'Character';
  if (Array.from(typeIds).some((id) => LOCATION_QIDS.has(id))) return 'Location';
  if (Array.from(typeIds).some((id) => FACTION_QIDS.has(id))) return 'Faction';
  if (Array.from(typeIds).some((id) => SPECIES_QIDS.has(id))) return 'Species';
  if (Array.from(typeIds).some((id) => ARTIFACT_QIDS.has(id))) return 'Artifact';

  if (classification === 'fictional-entity') return 'Fictional Concept';
  return 'Unknown';
}

export function resolveCanonStatus(
  entity: KnowledgeEntity,
  classification: EntityClassification
): CanonStatus {
  if (classification === 'mythological') {
    return 'interpretive';
  }
  const hasBasedOn = entity.statements.some(
    (s) => s.propertyId === 'P144' && s.rank !== 'deprecated'
  );
  if (hasBasedOn) {
    return 'adaptation-specific';
  }
  return 'unknown';
}

export async function resolveFictionalUniverseAndMetadata(params: {
  entity: KnowledgeEntity;
  classification: EntityClassification;
  relationships: KnowledgeRelationship[];
  signal?: AbortSignal;
}): Promise<{
  fictionalMeta?: FictionalEntityMetadata;
  universe?: FictionalUniverse;
}> {
  const { entity, classification, relationships, signal } = params;

  const isFictionalOrRelated =
    classification === 'fictional-entity' ||
    classification === 'fictional-work' ||
    classification === 'mythological';

  if (!isFictionalOrRelated) {
    return {};
  }

  const category = resolveFictionalCategory(entity, classification);
  const canonStatus = resolveCanonStatus(entity, classification);

  // 1. Check direct P1080 (from narrative universe)
  const p1080Stmt = entity.statements.find(
    (s) =>
      s.propertyId === 'P1080' &&
      s.rank !== 'deprecated' &&
      Boolean(s.objectEntityId)
  );
  let universeQid = p1080Stmt?.objectEntityId;

  // 2. Check verified curated mapping for works/universes
  if (!universeQid && VERIFIED_UNIVERSES[entity.id]) {
    universeQid = entity.id;
  } else if (!universeQid && WORK_TO_UNIVERSE_QID[entity.id]) {
    universeQid = WORK_TO_UNIVERSE_QID[entity.id];
  } else if (!universeQid && classification === 'mythological') {
    // Check if P31/P361 points to Greek mythology or another mythological tradition
    const mythRel = relationships.find(
      (r) => r.targetId === 'Q34726' || r.targetLabel.toLowerCase().includes('greek')
    );
    if (mythRel && entity.description?.toLowerCase().includes('greek')) {
      universeQid = 'Q34726';
    }
  }

  let universe: FictionalUniverse | undefined;

  if (universeQid) {
    const curated = VERIFIED_UNIVERSES[universeQid];
    if (curated) {
      universe = {
        ...curated,
        sources: [entity.source],
      };
    } else {
      // Resolve dynamic universe label from Wikidata without merging unrelated universes by name
      try {
        const labels = await wikidataProvider.getLabelsBatch([universeQid], signal);
        const info = labels.get(universeQid);
        if (info?.label) {
          universe = {
            id: universeQid,
            name: info.label,
            description:
              info.description ??
              `Narrative universe referenced by ${entity.label}.`,
            relatedWorks: [],
            sources: [
              {
                id: `wikidata:${universeQid}`,
                provider: 'wikidata',
                title: info.label,
                url: `https://www.wikidata.org/wiki/${encodeURIComponent(universeQid)}`,
                retrievedAt: entity.retrievedAt,
                license: 'CC0 1.0',
              },
            ],
            wikidataId: universeQid,
          };
        }
      } catch {
        // Leave universe undefined if label lookup fails
      }
    }
  }

  const fictionalMeta: FictionalEntityMetadata = {
    universeId: universe?.id,
    universeName: universe?.name,
    category,
    canonStatus,
    adaptationContext:
      canonStatus === 'adaptation-specific'
        ? 'Derived or adapted from another work.'
        : undefined,
    provenance: entity.source,
    spoilerStatus: 'unknown',
  };

  return { fictionalMeta, universe };
}

const REAL_WORLD_PROPS = new Set([
  'P50', // author
  'P170', // creator
  'P136', // genre
  'P495', // country of origin
  'P179', // part of the series
  'P144', // based on
  'P101', // field of work
  'P69', // educated at
  'P27', // country of citizenship
  'P112', // founded by
  'P61', // discoverer or inventor
]);

const IN_UNIVERSE_PROPS = new Set([
  'P1080', // from narrative universe
  'P1441', // present in work
  'P840', // narrative location
  'P463', // member of
  'P674', // characters
  'P22', // father
  'P25', // mother
  'P26', // spouse
  'P40', // child
  'P3373', // sibling
  'P106', // occupation
  'P1074', // fictional analog of
  'P361', // part of
  'P527', // has part
  'P737', // influenced by
]);

export function matchesExplorationPerspective(
  propertyId: string | undefined,
  perspective: ExplorationPerspective,
  entityClassification?: EntityClassification,
  explicitPerspective?: Exclude<ExplorationPerspective, 'all'>
): boolean {
  if (perspective === 'all') return true;
  if (explicitPerspective) {
    return explicitPerspective === perspective;
  }
  if (!propertyId) return true;
  if (perspective === 'real-world') {
    return (
      REAL_WORLD_PROPS.has(propertyId) ||
      propertyId === 'P31' ||
      propertyId === 'P279' ||
      propertyId === 'P921'
    );
  }
  if (perspective === 'in-universe') {
    return (
      IN_UNIVERSE_PROPS.has(propertyId) ||
      propertyId === 'P31' ||
      propertyId === 'P279'
    );
  }
  if (perspective === 'mythological') {
    return (
      entityClassification === 'mythological' ||
      propertyId === 'P1441' ||
      propertyId === 'P361' ||
      propertyId === 'P31' ||
      propertyId === 'P22' ||
      propertyId === 'P25' ||
      propertyId === 'P26' ||
      propertyId === 'P40' ||
      propertyId === 'P3373'
    );
  }
  return true;
}
