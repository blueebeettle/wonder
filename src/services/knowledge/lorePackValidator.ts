import {
  LORE_PACK_SCHEMA_VERSION,
  SUPPORTED_LORE_RELATIONSHIP_TYPES,
  type LorePack,
  type LorePackValidationError,
  type LorePackValidationResult,
  type LoreSpoilerMetadata,
} from '../../types/lorePack.ts';

const VALID_SPOILER_STATUSES = new Set([
  'reviewed-safe',
  'unknown',
  'contains-spoilers',
  'explicitly-marked',
]);

const SUPPORTED_REL_SET = new Set<string>(SUPPORTED_LORE_RELATIONSHIP_TYPES);

function isValidSpoilerMetadata(meta?: LoreSpoilerMetadata): boolean {
  if (!meta || typeof meta !== 'object') return false;
  if (!VALID_SPOILER_STATUSES.has(meta.status)) return false;
  // A reviewed-safe claim must say what was reviewed; a bare flag is not auditable and is rejected.
  if (meta.status === 'reviewed-safe') {
    return typeof meta.scopeNote === 'string' && meta.scopeNote.trim().length >= 20;
  }
  return true;
}

export function validateLorePack(pack: LorePack): LorePackValidationResult {
  const errors: LorePackValidationError[] = [];

  if (!pack || !pack.metadata || !Array.isArray(pack.entities) || !Array.isArray(pack.relationships)) {
    return {
      valid: false,
      errors: [
        {
          code: 'INVALID_PACK_STRUCTURE',
          message: 'Lore pack must contain metadata, entities array, and relationships array.',
        },
      ],
    };
  }

  const { metadata, entities, relationships } = pack;

  if (metadata.schemaVersion !== LORE_PACK_SCHEMA_VERSION) {
    errors.push({
      code: 'INVALID_SCHEMA_VERSION',
      message: `Unsupported schemaVersion "${metadata.schemaVersion}". Expected "${LORE_PACK_SCHEMA_VERSION}".`,
      path: 'metadata.schemaVersion',
    });
  }

  if (
    !metadata.license ||
    !metadata.license.name?.trim() ||
    !metadata.license.attributionText?.trim()
  ) {
    errors.push({
      code: 'INVALID_LICENSE',
      message: 'Pack metadata must include license.name and license.attributionText.',
      path: 'metadata.license',
    });
  }

  if (!Array.isArray(metadata.sources) || metadata.sources.length === 0) {
    errors.push({
      code: 'MISSING_PROVENANCE',
      message: 'Pack metadata must include at least one source reference.',
      path: 'metadata.sources',
    });
  }

  const entityIds = new Set<string>();
  const wikidataToEntityId = new Map<string, string>();

  entities.forEach((entity, index) => {
    const pathPrefix = `entities[${index}]`;

    if (!entity.id?.trim()) {
      errors.push({
        code: 'INVALID_PACK_STRUCTURE',
        message: 'Entity is missing a stable id.',
        path: `${pathPrefix}.id`,
      });
      return;
    }

    if (entityIds.has(entity.id)) {
      errors.push({
        code: 'DUPLICATE_ENTITY_ID',
        message: `Duplicate entity ID "${entity.id}".`,
        path: `${pathPrefix}.id`,
      });
    } else {
      entityIds.add(entity.id);
    }

    if (entity.wikidataId !== undefined) {
      if (!/^Q[1-9]\d*$/.test(entity.wikidataId)) {
        errors.push({
          code: 'CONFLICTING_CANONICAL_ID',
          message: `Entity "${entity.id}" has invalid Wikidata Q-ID "${entity.wikidataId}".`,
          path: `${pathPrefix}.wikidataId`,
        });
      } else {
        const existingOwner = wikidataToEntityId.get(entity.wikidataId);
        if (existingOwner && existingOwner !== entity.id) {
          errors.push({
            code: 'CONFLICTING_CANONICAL_ID',
            message: `Wikidata ID "${entity.wikidataId}" is claimed by both "${existingOwner}" and "${entity.id}".`,
            path: `${pathPrefix}.wikidataId`,
          });
        } else {
          wikidataToEntityId.set(entity.wikidataId, entity.id);
        }
      }
    }

    if (entity.universeId !== metadata.universeId) {
      errors.push({
        code: 'INVALID_UNIVERSE_REFERENCE',
        message: `Entity "${entity.id}" references universe "${entity.universeId}", expected pack universe "${metadata.universeId}".`,
        path: `${pathPrefix}.universeId`,
      });
    }

    if (!isValidSpoilerMetadata(entity.spoilerMetadata)) {
      errors.push({
        code: 'INVALID_SPOILER_METADATA',
        message: `Entity "${entity.id}" has invalid spoilerMetadata.`,
        path: `${pathPrefix}.spoilerMetadata`,
      });
    }

    if (!Array.isArray(entity.sources) || entity.sources.length === 0) {
      errors.push({
        code: 'MISSING_PROVENANCE',
        message: `Entity "${entity.id}" must include at least one source reference.`,
        path: `${pathPrefix}.sources`,
      });
    }
  });

  const relationshipIds = new Set<string>();

  relationships.forEach((rel, index) => {
    const pathPrefix = `relationships[${index}]`;

    if (relationshipIds.has(rel.id)) {
      errors.push({
        code: 'DUPLICATE_RELATIONSHIP_ID',
        message: `Duplicate relationship ID "${rel.id}".`,
        path: `${pathPrefix}.id`,
      });
    } else {
      relationshipIds.add(rel.id);
    }

    if (!entityIds.has(rel.sourceId) || !entityIds.has(rel.targetId)) {
      errors.push({
        code: 'MISSING_RELATIONSHIP_TARGET',
        message: `Relationship "${rel.id}" references missing entity ("${rel.sourceId}" -> "${rel.targetId}").`,
        path: pathPrefix,
      });
    }

    if (!SUPPORTED_REL_SET.has(rel.type)) {
      errors.push({
        code: 'UNSUPPORTED_RELATIONSHIP_TYPE',
        message: `Relationship "${rel.id}" uses unsupported type "${rel.type}".`,
        path: `${pathPrefix}.type`,
      });
    }

    if (!isValidSpoilerMetadata(rel.spoilerMetadata)) {
      errors.push({
        code: 'INVALID_SPOILER_METADATA',
        message: `Relationship "${rel.id}" has invalid spoilerMetadata.`,
        path: `${pathPrefix}.spoilerMetadata`,
      });
    }

    if (!Array.isArray(rel.sources) || rel.sources.length === 0) {
      errors.push({
        code: 'MISSING_PROVENANCE',
        message: `Relationship "${rel.id}" must include at least one supporting source reference.`,
        path: `${pathPrefix}.sources`,
      });
    }
  });

  return {
    valid: errors.length === 0,
    errors,
  };
}
