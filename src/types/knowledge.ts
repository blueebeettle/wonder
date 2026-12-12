import type { DiscoveryMode } from './discovery';

export type ContentMode = DiscoveryMode | 'unknown';

export type EntityClassification =
  | 'real-world'
  | 'fictional-entity'
  | 'fictional-work'
  | 'mythological'
  | 'disambiguation'
  | 'unknown';

export type ContentProvenance =
  | 'curated-local'
  | 'lore-pack'
  | 'wikipedia'
  | 'wikidata';

export type FictionalEntityCategory =
  | 'Character'
  | 'Location'
  | 'Faction'
  | 'Species'
  | 'Artifact'
  | 'Ability'
  | 'Event'
  | 'Mythological Entity'
  | 'Fictional Concept'
  | 'Creative Work'
  | 'Unknown';

export type CanonStatus =
  | 'canon'
  | 'adaptation-specific'
  | 'non-canon'
  | 'interpretive'
  | 'not-applicable'
  | 'unknown';

export type ExplorationPerspective =
  | 'all'
  | 'real-world'
  | 'in-universe'
  | 'mythological';

/**
 * - `reviewed-safe`: a maintainer reviewed the Wonder-authored text/relationship and found it limited to
 *   premise-level or real-world publication facts. Never inferred automatically.
 * - `unknown`: no review exists. This is NOT a claim of safety and stays hidden under `cautious`.
 * - `contains-spoilers` / `explicitly-marked`: protected under `cautious` and `balanced`.
 */
export type SpoilerStatus =
  | 'reviewed-safe'
  | 'unknown'
  | 'contains-spoilers'
  | 'explicitly-marked';

export type SpoilerPolicy = 'cautious' | 'balanced' | 'unrestricted';

export interface FictionalUniverse {
  id: string;
  name: string;
  description: string;
  relatedWorks: string[];
  sources: KnowledgeSource[];
  wikidataId?: string;
  isMythologicalTradition?: boolean;
}

export interface FictionalEntityMetadata {
  universeId?: string;
  universeName?: string;
  category: FictionalEntityCategory;
  canonStatus: CanonStatus;
  adaptationContext?: string;
  provenance: KnowledgeSource;
  spoilerStatus: SpoilerStatus;
}

export interface KnowledgeThumbnail {
  url: string;
  width?: number;
  height?: number;
  licenseShortName?: string;
  licenseUrl?: string;
  artist?: string;
}

export interface KnowledgeSource {
  id: string;
  provider: 'local-curated' | 'lore-pack' | 'wikipedia' | 'wikidata';
  title: string;
  url?: string;
  retrievedAt: string;
  revisionId?: string;
  license?: string;
  licenseUrl?: string;
  mediaLicenseNote?: string;
}

/**
 * Where a piece of provider knowledge came from on this particular delivery:
 *  - `live`: just retrieved from the provider's API
 *  - `cache`: served from a saved copy that was still fresh
 *  - `stale-cache`: served from an expired saved copy because the live request failed transiently
 * It describes this delivery only; it is never stored with the saved copy itself.
 */
export type KnowledgeOrigin = 'live' | 'cache' | 'stale-cache';

export interface KnowledgeDelivery {
  origin: KnowledgeOrigin;
  /** When the data was originally retrieved from the provider (ISO-8601), not when it was served. */
  retrievedAt: string;
}

/** What could not be loaded when a Wikidata enrichment is incomplete. */
export type KnowledgeIncompleteReason =
  | 'relationships'
  | 'relationship-labels'
  | 'classification'
  | 'universe';

export interface KnowledgeTopic {
  id: string;
  title: string;
  description: string;
  summary: string;
  mode: ContentMode;
  classification?: EntityClassification;
  category?: string;
  sources: KnowledgeSource[];
  thumbnail?: KnowledgeThumbnail;
  wikidataId?: string;
  retrievedAt: string;
  provenance: ContentProvenance;
  isDisambiguation?: boolean;
  classificationNote?: string;
  /** Set by the Wikipedia provider on every delivery; absent for curated and lore-pack topics. */
  delivery?: KnowledgeDelivery;
}

export interface KnowledgeSearchResult {
  id: string;
  title: string;
  description?: string;
  thumbnail?: KnowledgeThumbnail;
  provider: 'local-curated' | 'lore-pack' | 'wikipedia';
  universeName?: string;
  wikidataId?: string;
  spoilerStatus?: SpoilerStatus;
  isDisambiguation?: boolean;
  /**
   * Present only when the suggestion comes from an expired saved copy served because Wikipedia could not be
   * reached (`origin: 'stale-cache'`). Live results and fresh saved copies carry none. Never persisted.
   */
  delivery?: KnowledgeDelivery;
}

export interface KnowledgeQualifier {
  propertyId: string;
  propertyLabel?: string;
  value: string;
  entityId?: string;
}

export interface KnowledgeReference {
  hash?: string;
  snakProperties: string[];
}

export type StatementRank = 'preferred' | 'normal' | 'deprecated';

export interface KnowledgeStatement {
  statementId: string;
  subjectEntityId: string;
  propertyId: string;
  objectEntityId?: string;
  objectValue?: string;
  datatype?: string;
  rank: StatementRank;
  qualifiers: KnowledgeQualifier[];
  references: KnowledgeReference[];
}

export interface KnowledgeEntity {
  id: string;
  label: string;
  description?: string;
  entityTypeIds: string[];
  sitelinks: Record<string, { title: string; url?: string }>;
  statements: KnowledgeStatement[];
  source: KnowledgeSource;
  retrievedAt: string;
  /** Set by the Wikidata provider on every `getEntity` delivery. */
  delivery?: KnowledgeDelivery;
}

export interface KnowledgeRelationship {
  id: string;
  sourceId: string;
  targetId: string;
  targetLabel: string;
  targetDescription?: string;
  propertyId: string;
  label: string;
  direction: 'outbound';
  statementId: string;
  additionalStatementIds?: string[];
  rank: StatementRank;
  provenance: KnowledgeSource;
  relevanceScore: number;
  classification: EntityClassification;
  qualifiers?: KnowledgeQualifier[];
  references?: KnowledgeReference[];
}

export interface WikidataEnrichmentResult {
  entity: KnowledgeEntity;
  classification: EntityClassification;
  contentMode: ContentMode;
  classificationLabel: string;
  classificationNote: string;
  relationships: KnowledgeRelationship[];
  fictionalMeta?: FictionalEntityMetadata;
  universe?: FictionalUniverse;
  /** True when anything in `incompleteReasons` applies: what is shown must not be read as the full picture. */
  partial: boolean;
  /** Why the result is partial; empty or absent when it is complete. */
  incompleteReasons?: KnowledgeIncompleteReason[];
  /** Where the entity behind this result came from (live, saved copy, or expired saved copy). */
  delivery?: KnowledgeDelivery;
}
