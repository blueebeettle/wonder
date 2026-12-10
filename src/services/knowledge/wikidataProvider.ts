import type {
  KnowledgeEntity,
  KnowledgeQualifier,
  KnowledgeReference,
  KnowledgeStatement,
  StatementRank,
} from '../../types/knowledge';
import { KnowledgeProviderError } from './KnowledgeProvider.ts';

const WIKIDATA_API_URL = 'https://www.wikidata.org/w/api.php';
const REQUEST_TIMEOUT_MS = 8500;
const MAX_BATCH_SIZE = 50;
const MAX_CONCURRENT_REQUESTS = 2;
const ENTITY_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_ENTITY_CACHE = 100;
const LABEL_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_LABEL_CACHE = 250;

export interface EntityLabelInfo {
  id: string;
  label: string;
  description?: string;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface RawWikidataSnak {
  snaktype?: string;
  property?: string;
  datatype?: string;
  datavalue?: {
    type?: string;
    value?: unknown;
  };
}

interface RawWikidataClaim {
  id?: string;
  rank?: string;
  mainsnak?: RawWikidataSnak;
  qualifiers?: Record<string, RawWikidataSnak[]>;
  references?: Array<{
    hash?: string;
    snaks?: Record<string, RawWikidataSnak[]>;
  }>;
}

interface RawWikidataEntity {
  id?: string;
  missing?: string;
  labels?: Record<string, { value?: string }>;
  descriptions?: Record<string, { value?: string }>;
  claims?: Record<string, RawWikidataClaim[]>;
  sitelinks?: Record<string, { title?: string; url?: string }>;
}

interface WbGetEntitiesResponse {
  error?: { code?: string; info?: string };
  entities?: Record<string, RawWikidataEntity>;
}

class BoundedMapCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(maxEntries: number, ttlMs: number) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
  }

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) {
        this.store.delete(oldest);
      }
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + this.ttlMs,
    });
  }
}

export function isValidWikidataId(id: string): boolean {
  return /^(Q|P)[1-9]\d*$/.test(id.trim());
}

function formatSnakValue(snak?: RawWikidataSnak): {
  entityId?: string;
  value?: string;
} {
  if (!snak || snak.snaktype !== 'value' || !snak.datavalue) {
    return {};
  }

  const { type, value } = snak.datavalue;

  if (type === 'wikibase-entityid' && value && typeof value === 'object') {
    const entityId = (value as { id?: string }).id;
    return typeof entityId === 'string' ? { entityId, value: entityId } : {};
  }

  if (type === 'string' && typeof value === 'string') {
    return { value };
  }

  if (type === 'monolingualtext' && value && typeof value === 'object') {
    const text = (value as { text?: string }).text;
    return typeof text === 'string' ? { value: text } : {};
  }

  if (type === 'time' && value && typeof value === 'object') {
    const rawTime = (value as { time?: string }).time;
    if (typeof rawTime === 'string') {
      const match = rawTime.match(/^[+-]?(\d{1,4})-(\d{2})-(\d{2})/);
      if (match) {
        const year = Number(match[1]);
        const month = match[2];
        const day = match[3];
        if (month === '00' && day === '00') return { value: `${year}` };
        if (day === '00') return { value: `${year}-${month}` };
        return { value: `${year}-${month}-${day}` };
      }
      return { value: rawTime };
    }
  }

  if (type === 'quantity' && value && typeof value === 'object') {
    const amount = (value as { amount?: string }).amount;
    if (typeof amount === 'string') {
      return { value: amount.replace(/^\+/, '') };
    }
  }

  return {};
}

function parseQualifiers(
  rawQualifiers?: Record<string, RawWikidataSnak[]>
): KnowledgeQualifier[] {
  if (!rawQualifiers) return [];
  const qualifiers: KnowledgeQualifier[] = [];

  for (const [propId, snaks] of Object.entries(rawQualifiers)) {
    for (const snak of snaks) {
      const formatted = formatSnakValue(snak);
      if (formatted.value) {
        qualifiers.push({
          propertyId: propId,
          value: formatted.value,
          entityId: formatted.entityId,
        });
      }
    }
  }

  return qualifiers;
}

function parseReferences(
  rawRefs?: RawWikidataClaim['references']
): KnowledgeReference[] {
  if (!Array.isArray(rawRefs)) return [];
  return rawRefs.map((ref) => ({
    hash: ref.hash,
    snakProperties: ref.snaks ? Object.keys(ref.snaks) : [],
  }));
}

function normalizeRank(rank?: string): StatementRank {
  if (rank === 'preferred' || rank === 'deprecated') return rank;
  return 'normal';
}

class ConcurrencyLimiter {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= MAX_CONCURRENT_REQUESTS) {
      await new Promise<void>((resolve) => {
        this.queue.push(resolve);
      });
    }
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

function raceWithAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(
      new KnowledgeProviderError('ABORTED', 'Request cancelled.')
    );
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new KnowledgeProviderError('ABORTED', 'Request cancelled.'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export class WikidataProvider {
  private readonly entityCache = new BoundedMapCache<KnowledgeEntity>(
    MAX_ENTITY_CACHE,
    ENTITY_CACHE_TTL_MS
  );
  private readonly labelCache = new BoundedMapCache<EntityLabelInfo>(
    MAX_LABEL_CACHE,
    LABEL_CACHE_TTL_MS
  );
  private readonly inflightEntities = new Map<
    string,
    Promise<KnowledgeEntity>
  >();
  private readonly limiter = new ConcurrencyLimiter();

  private async fetchWbGetEntities(
    ids: string[],
    props: string,
    signal?: AbortSignal
  ): Promise<Record<string, RawWikidataEntity>> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new KnowledgeProviderError(
        'OFFLINE',
        'No internet connection. Wikidata enrichment is unavailable offline.'
      );
    }

    if (signal?.aborted) {
      throw new KnowledgeProviderError('ABORTED', 'Request cancelled.');
    }

    return this.limiter.run(async () => {
      if (signal?.aborted) {
        throw new KnowledgeProviderError('ABORTED', 'Request cancelled.');
      }

      const controller = new AbortController();
      let timedOut = false;
      const timeoutId = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, REQUEST_TIMEOUT_MS);

      const onExternalAbort = () => controller.abort();
      signal?.addEventListener('abort', onExternalAbort, { once: true });

      try {
        const params = new URLSearchParams({
          action: 'wbgetentities',
          ids: ids.join('|'),
          props,
          languages: 'en',
          format: 'json',
          origin: '*',
        });

        const response = await fetch(`${WIKIDATA_API_URL}?${params.toString()}`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });

        if (response.status === 429) {
          throw new KnowledgeProviderError(
            'RATE_LIMITED',
            'Wikidata API rate limit reached. Showing Wikipedia summary only.',
            429
          );
        }

        if (!response.ok) {
          throw new KnowledgeProviderError(
            'HTTP_ERROR',
            `Wikidata returned HTTP ${response.status}.`,
            response.status
          );
        }

        const data = (await response.json()) as WbGetEntitiesResponse;
        if (data.error) {
          throw new KnowledgeProviderError(
            'HTTP_ERROR',
            data.error.info || 'Wikidata API returned an error.'
          );
        }

        if (!data.entities || typeof data.entities !== 'object') {
          throw new KnowledgeProviderError(
            'INVALID_RESPONSE',
            'Received malformed entity data from Wikidata.'
          );
        }

        return data.entities;
      } catch (error) {
        if (error instanceof KnowledgeProviderError) throw error;
        if (error instanceof DOMException && error.name === 'AbortError') {
          if (timedOut) {
            throw new KnowledgeProviderError(
              'TIMEOUT',
              'Wikidata took too long to respond.'
            );
          }
          throw new KnowledgeProviderError('ABORTED', 'Request cancelled.');
        }
        throw new KnowledgeProviderError(
          'OFFLINE',
          'Unable to reach Wikidata right now.'
        );
      } finally {
        window.clearTimeout(timeoutId);
        signal?.removeEventListener('abort', onExternalAbort);
      }
    });
  }

  async getEntity(
    entityId: string,
    signal?: AbortSignal
  ): Promise<KnowledgeEntity> {
    const normalizedId = entityId.trim().toUpperCase();
    if (!isValidWikidataId(normalizedId)) {
      throw new KnowledgeProviderError(
        'NOT_FOUND',
        `Invalid Wikidata entity ID: ${entityId}`
      );
    }

    const cached = this.entityCache.get(normalizedId);
    if (cached) return cached;

    let inflight = this.inflightEntities.get(normalizedId);
    if (!inflight) {
      inflight = (async () => {
        const entitiesMap = await this.fetchWbGetEntities(
          [normalizedId],
          'labels|descriptions|claims|sitelinks'
        );

        // Handle redirects: wbgetentities may return under the target canonical ID
        const rawEntity =
          entitiesMap[normalizedId] ?? Object.values(entitiesMap)[0];

        if (!rawEntity || rawEntity.missing !== undefined || !rawEntity.id) {
          throw new KnowledgeProviderError(
            'NOT_FOUND',
            `Wikidata entity ${normalizedId} was not found.`
          );
        }

        const canonicalId = rawEntity.id;
        const retrievedAt = new Date().toISOString();
        const label = rawEntity.labels?.en?.value ?? canonicalId;
        const description = rawEntity.descriptions?.en?.value;

        this.labelCache.set(canonicalId, {
          id: canonicalId,
          label,
          description,
        });

        const statements: KnowledgeStatement[] = [];
        const entityTypeIds: string[] = [];

        if (rawEntity.claims) {
          for (const [propertyId, rawClaims] of Object.entries(rawEntity.claims)) {
            if (!Array.isArray(rawClaims)) continue;

            for (const claim of rawClaims) {
              const rank = normalizeRank(claim.rank);
              const formatted = formatSnakValue(claim.mainsnak);
              const statementId =
                claim.id || `${canonicalId}$${propertyId}$${statements.length}`;

              statements.push({
                statementId,
                subjectEntityId: canonicalId,
                propertyId,
                objectEntityId: formatted.entityId,
                objectValue: formatted.value,
                datatype: claim.mainsnak?.datatype,
                rank,
                qualifiers: parseQualifiers(claim.qualifiers),
                references: parseReferences(claim.references),
              });

              if (
                propertyId === 'P31' &&
                rank !== 'deprecated' &&
                formatted.entityId
              ) {
                entityTypeIds.push(formatted.entityId);
              }
            }
          }
        }

        const sitelinks: Record<string, { title: string; url?: string }> = {};
        if (rawEntity.sitelinks) {
          for (const [site, link] of Object.entries(rawEntity.sitelinks)) {
            if (typeof link?.title === 'string') {
              sitelinks[site] = {
                title: link.title,
                url: link.url,
              };
            }
          }
        }

        const entity: KnowledgeEntity = {
          id: canonicalId,
          label,
          description,
          entityTypeIds: Array.from(new Set(entityTypeIds)),
          sitelinks,
          statements,
          retrievedAt,
          source: {
            id: `wikidata:${canonicalId}`,
            provider: 'wikidata',
            title: label,
            url: `https://www.wikidata.org/wiki/${encodeURIComponent(canonicalId)}`,
            retrievedAt,
            license: 'CC0 1.0',
            licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
          },
        };

        this.entityCache.set(normalizedId, entity);
        this.entityCache.set(canonicalId, entity);
        return entity;
      })().finally(() => {
        this.inflightEntities.delete(normalizedId);
      });

      this.inflightEntities.set(normalizedId, inflight);
    }

    return raceWithAbort(inflight, signal);
  }

  async getEntitiesLightBatch(
    entityIds: string[],
    props: string = 'labels|descriptions|claims',
    signal?: AbortSignal
  ): Promise<Record<string, RawWikidataEntity>> {
    const validIds = Array.from(
      new Set(
        entityIds
          .map((id) => id.trim().toUpperCase())
          .filter((id) => isValidWikidataId(id))
      )
    );

    const merged: Record<string, RawWikidataEntity> = {};
    for (let i = 0; i < validIds.length; i += MAX_BATCH_SIZE) {
      const chunk = validIds.slice(i, i + MAX_BATCH_SIZE);
      const batchResult = await this.fetchWbGetEntities(chunk, props, signal);
      Object.assign(merged, batchResult);
    }
    return merged;
  }

  async getLabelsBatch(
    ids: string[],
    signal?: AbortSignal
  ): Promise<Map<string, EntityLabelInfo>> {
    const result = new Map<string, EntityLabelInfo>();
    const missingIds: string[] = [];

    for (const rawId of ids) {
      const id = rawId.trim().toUpperCase();
      if (!isValidWikidataId(id)) continue;
      const cached = this.labelCache.get(id);
      if (cached) {
        result.set(id, cached);
      } else if (!missingIds.includes(id)) {
        missingIds.push(id);
      }
    }

    if (missingIds.length === 0) return result;

    for (let i = 0; i < missingIds.length; i += MAX_BATCH_SIZE) {
      const chunk = missingIds.slice(i, i + MAX_BATCH_SIZE);
      const entitiesMap = await this.fetchWbGetEntities(
        chunk,
        'labels|descriptions',
        signal
      );

      for (const [key, raw] of Object.entries(entitiesMap)) {
        if (!raw || raw.missing !== undefined) continue;
        const canonicalId = raw.id ?? key;
        const label = raw.labels?.en?.value;
        if (!label) continue;

        const info: EntityLabelInfo = {
          id: canonicalId,
          label,
          description: raw.descriptions?.en?.value,
        };
        this.labelCache.set(key, info);
        this.labelCache.set(canonicalId, info);
        result.set(key, info);
        result.set(canonicalId, info);
      }
    }

    return result;
  }
}

export const wikidataProvider = new WikidataProvider();
