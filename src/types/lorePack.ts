import type {
  CanonStatus,
  ExplorationPerspective,
  FictionalEntityCategory,
  SpoilerStatus,
} from './knowledge.ts';

export const LORE_PACK_SCHEMA_VERSION = '1.0.0';

export const SUPPORTED_LORE_RELATIONSHIP_TYPES = [
  'member_of',
  'appears_in',
  'located_in',
  'possesses_ability',
  'uses_artifact',
  'related_to',
  'part_of_event',
  'created_by',
  'belongs_to_universe',
] as const;

export type LoreRelationshipType =
  (typeof SUPPORTED_LORE_RELATIONSHIP_TYPES)[number];

export interface LoreSourceReference {
  id: string;
  title: string;
  url?: string;
  publisher?: string;
  accessedAt?: string;
  notes?: string;
}

export interface LoreLicenseMetadata {
  name: string;
  url?: string;
  attributionText: string;
}

export interface LoreSpoilerMetadata {
  status: SpoilerStatus;
  /** Required (and shown as the review note) when `status` is `reviewed-safe`. */
  scopeNote?: string;
}

export interface LorePackMetadata {
  packId: string;
  schemaVersion: string;
  packVersion: string;
  title: string;
  description: string;
  universeId: string;
  universeName: string;
  universeDescription: string;
  isMythologicalTradition?: boolean;
  maintainers: string[];
  license: LoreLicenseMetadata;
  sources: LoreSourceReference[];
}

export interface LorePackEntity {
  id: string;
  wikidataId?: string;
  name: string;
  aliases: string[];
  description: string;
  category: FictionalEntityCategory;
  universeId: string;
  continuity: string;
  canonStatus: CanonStatus;
  spoilerMetadata: LoreSpoilerMetadata;
  sources: LoreSourceReference[];
}

export interface LorePackRelationship {
  id: string;
  sourceId: string;
  targetId: string;
  type: LoreRelationshipType;
  label?: string;
  direction: 'outbound';
  perspective: Exclude<ExplorationPerspective, 'all'>;
  qualifiers?: Array<{ key: string; value: string }>;
  sources: LoreSourceReference[];
  continuity: string;
  spoilerMetadata: LoreSpoilerMetadata;
}

export interface LorePack {
  metadata: LorePackMetadata;
  entities: LorePackEntity[];
  relationships: LorePackRelationship[];
}

export interface LorePackValidationError {
  code:
    | 'INVALID_SCHEMA_VERSION'
    | 'MISSING_PROVENANCE'
    | 'INVALID_LICENSE'
    | 'DUPLICATE_ENTITY_ID'
    | 'DUPLICATE_RELATIONSHIP_ID'
    | 'MISSING_RELATIONSHIP_TARGET'
    | 'INVALID_UNIVERSE_REFERENCE'
    | 'UNSUPPORTED_RELATIONSHIP_TYPE'
    | 'CONFLICTING_CANONICAL_ID'
    | 'INVALID_SPOILER_METADATA'
    | 'INVALID_PACK_STRUCTURE';
  message: string;
  path?: string;
}

export interface LorePackValidationResult {
  valid: boolean;
  errors: LorePackValidationError[];
}
