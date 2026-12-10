import type { DiscoveryMode } from '../../types/discovery.ts';
import type {
  FictionalUniverse,
  KnowledgeRelationship,
  KnowledgeSearchResult,
  KnowledgeTopic,
} from '../../types/knowledge.ts';

export type KnowledgeErrorCode =
  | 'OFFLINE'
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'HTTP_ERROR'
  | 'INVALID_RESPONSE'
  | 'NOT_FOUND'
  | 'ABORTED'
  | 'UNSUPPORTED_CAPABILITY';

export class KnowledgeProviderError extends Error {
  readonly code: KnowledgeErrorCode;
  readonly status?: number;

  constructor(code: KnowledgeErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'KnowledgeProviderError';
    this.code = code;
    this.status = status;
  }
}

export interface ProviderCapabilities {
  search: boolean;
  topicById: boolean;
  topicByTitle: boolean;
  relationships: boolean;
  universeResolution: boolean;
  offlineAvailable: boolean;
}

export interface ProviderLicenseInfo {
  name: string;
  url?: string;
  attributionRequired: boolean;
  notes?: string;
}

export interface KnowledgeSearchOptions {
  limit?: number;
  signal?: AbortSignal;
  mode?: DiscoveryMode;
  universeId?: string;
}

export interface KnowledgeRequestOptions {
  signal?: AbortSignal;
}

export interface KnowledgeProvider {
  readonly providerId: string;
  readonly capabilities?: ProviderCapabilities;
  readonly licenseInfo?: ProviderLicenseInfo;
  searchTopics(
    query: string,
    options?: KnowledgeSearchOptions
  ): Promise<KnowledgeSearchResult[]>;
  getTopicById(
    id: string,
    options?: KnowledgeRequestOptions
  ): Promise<KnowledgeTopic>;
  getTopicByTitle(
    title: string,
    options?: KnowledgeRequestOptions
  ): Promise<KnowledgeTopic>;
  getRelationships?(
    entityId: string,
    options?: KnowledgeRequestOptions
  ): Promise<KnowledgeRelationship[]>;
  resolveUniverse?(
    entityId: string,
    options?: KnowledgeRequestOptions
  ): Promise<FictionalUniverse | null>;
}
