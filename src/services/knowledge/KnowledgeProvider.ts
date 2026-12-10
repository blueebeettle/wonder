import type { DiscoveryMode } from '../../types/discovery';
import type { KnowledgeSearchResult, KnowledgeTopic } from '../../types/knowledge';

export type KnowledgeErrorCode =
  | 'OFFLINE'
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'HTTP_ERROR'
  | 'INVALID_RESPONSE'
  | 'NOT_FOUND'
  | 'ABORTED';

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

export interface KnowledgeSearchOptions {
  limit?: number;
  signal?: AbortSignal;
  mode?: DiscoveryMode;
}

export interface KnowledgeRequestOptions {
  signal?: AbortSignal;
}

export interface KnowledgeProvider {
  readonly providerId: string;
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
}
