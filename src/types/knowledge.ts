import type { DiscoveryMode } from './discovery';

export type ContentMode = DiscoveryMode | 'unknown';

export type EntityClassification =
  | 'real-world'
  | 'fictional-entity'
  | 'fictional-work'
  | 'mythological'
  | 'disambiguation'
  | 'unknown';

export type ContentProvenance = 'curated-local' | 'wikipedia' | 'wikidata';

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
  provider: 'local-curated' | 'wikipedia' | 'wikidata';
  title: string;
  url?: string;
  retrievedAt: string;
  revisionId?: string;
  license?: string;
  licenseUrl?: string;
  mediaLicenseNote?: string;
}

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
}

export interface KnowledgeSearchResult {
  id: string;
  title: string;
  description?: string;
  thumbnail?: KnowledgeThumbnail;
  provider: 'local-curated' | 'wikipedia';
  isDisambiguation?: boolean;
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
  partial: boolean;
}
