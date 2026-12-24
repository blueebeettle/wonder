import type {
  KnowledgeEntity,
  KnowledgeQualifier,
  KnowledgeReference,
  KnowledgeStatement,
  StatementRank,
} from '../../types/knowledge';
import { KnowledgeProviderError } from './KnowledgeProvider.ts';
import {
  observeFreshKnowledge,
  observeStaleKnowledge,
  withDelivery,
  type FreshnessTrace,
} from './knowledgeFreshness.ts';
import {
  ExpiringMemoryCache,
  PersistentCacheLayer,
  SHORT_MEMORY_TTL_MS,
  WIKIDATA_ENTITY_TTL_MS,
  isPlainObject,
  isTransientProviderError,
  providerCacheKey,
  type PersistentCacheLayerOptions,
} from './providerCache.ts';
import {
  validateExternalReferenceUrl,
  validateWikimediaArticleUrl,
} from './urlPolicy.ts';

const WIKIDATA_API_URL = 'https://www.wikidata.org/w/api.php';
const REQUEST_TIMEOUT_MS = 8500;
const MAX_BATCH_SIZE = 50;
const MAX_CONCURRENT_REQUESTS = 2;
const MAX_ENTITY_CACHE = 100;
const MAX_LABEL_CACHE = 250;
const MAX_RAW_ENTITY_CACHE = 50;
/** The properties `getEntity` always requests (and therefore the shape of its cached entity). */
const ENTITY_PROPS = 'labels|descriptions|claims|sitelinks';

export interface EntityLabelInfo {
  id: string;
  label: string;
  description?: string;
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

export function isValidWikidataId(id: string): boolean {
  return /^(Q|P)[1-9]\d*$/.test(id.trim());
}

const STATEMENT_RANKS: ReadonlySet<unknown> = new Set([
  'preferred',
  'normal',
  'deprecated',
]);

/** Accepts a persisted entity only if it still has the shape `getEntity` produces. */
function decodeEntity(payload: unknown): KnowledgeEntity | undefined {
  if (
    !isPlainObject(payload) ||
    typeof payload.id !== 'string' ||
    !isValidWikidataId(payload.id) ||
    typeof payload.label !== 'string' ||
    typeof payload.retrievedAt !== 'string' ||
    !Array.isArray(payload.entityTypeIds) ||
    !payload.entityTypeIds.every((id) => typeof id === 'string') ||
    !isPlainObject(payload.sitelinks) ||
    !Array.isArray(payload.statements) ||
    !isPlainObject(payload.source) ||
    payload.source.provider !== 'wikidata' ||
    typeof payload.source.id !== 'string'
  ) {
    return undefined;
  }
  for (const statement of payload.statements) {
    if (
      !isPlainObject(statement) ||
      typeof statement.statementId !== 'string' ||
      typeof statement.subjectEntityId !== 'string' ||
      typeof statement.propertyId !== 'string' ||
      !STATEMENT_RANKS.has(statement.rank) ||
      !Array.isArray(statement.qualifiers) ||
      !Array.isArray(statement.references)
    ) {
      return undefined;
    }
  }
  const sanitizedSitelinks: KnowledgeEntity['sitelinks'] = {};
  for (const [site, rawLink] of Object.entries(payload.sitelinks)) {
    if (isPlainObject(rawLink) && typeof rawLink.title === 'string') {
      sanitizedSitelinks[site] = {
        title: rawLink.title,
        url:
          rawLink.url !== undefined
            ? validateWikimediaArticleUrl(rawLink.url)
            : undefined,
      };
    }
  }
  const safeSourceUrl =
    payload.source.url !== undefined
      ? validateWikimediaArticleUrl(payload.source.url)
      : undefined;
  const safeLicenseUrl =
    payload.source.licenseUrl !== undefined
      ? validateExternalReferenceUrl(payload.source.licenseUrl)
      : undefined;
  return {
    ...(payload as unknown as KnowledgeEntity),
    sitelinks: sanitizedSitelinks,
    source: {
      ...(payload.source as unknown as KnowledgeEntity['source']),
      url: safeSourceUrl,
      licenseUrl: safeLicenseUrl,
    },
  };
}

/** A label record, as `getLabelsBatch` stores it. */
function decodeLabel(payload: unknown): EntityLabelInfo | undefined {
  if (
    !isPlainObject(payload) ||
    typeof payload.id !== 'string' ||
    typeof payload.label !== 'string' ||
    payload.label.length === 0 ||
    (payload.description !== undefined && typeof payload.description !== 'string')
  ) {
    return undefined;
  }
  return payload as unknown as EntityLabelInfo;
}

/** An entity exactly as wbgetentities returned it: present (not `missing`) and identified. */
function isUsableRawEntity(raw: unknown): raw is RawWikidataEntity {
  return (
    isPlainObject(raw) &&
    raw.missing === undefined &&
    typeof raw.id === 'string' &&
    isValidWikidataId(raw.id)
  );
}

function decodeRawEntity(payload: unknown): RawWikidataEntity | undefined {
  return isUsableRawEntity(payload) ? payload : undefined;
}

/** `labels|claims` and `claims|labels` are the same request, so they share cached records. */
function normalizeProps(props: string): string {
  return props
    .split('|')
    .map((part) => part.trim())
    .filter(Boolean)
    .sort()
    .join('|');
}

/**
 * What a batch lookup actually delivered. `getLabelsBatch` / `getEntitiesLightBatch` return only `values`; the
 * `*Detailed` variants also say what is missing, so callers can report an incomplete answer as incomplete.
 */
export interface BatchOutcome<T> {
  values: Map<string, T>;
  /** Requested ids that a transient failure left with no usable record at all. */
  unresolved: string[];
  /** Ids answered from an expired saved record because the live request failed. */
  stale: string[];
}

/** How one kind of batch request (labels, or raw entities for given properties) is cached per entity. */
interface BatchSpec<T> {
  /** The `props` sent to the API. */
  props: string;
  /** Key segment that keeps the kinds of record apart (`label`, `raw:claims`, …). */
  kind: string;
  memory: ExpiringMemoryCache<T>;
  decode: (payload: unknown) => T | undefined;
  /**
   * What one entry of the API response resolves. `persist: false` items are returned to the caller but never
   * cached (e.g. entities Wikidata reports as missing).
   */
  extract: (
    key: string,
    raw: RawWikidataEntity
  ) => Array<{ id: string; value: T; persist: boolean }>;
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

/**
 * Reads go memory → persistent cache → live API (batch requests only fetch the entities no fresh cache holds).
 * A live response is only cached once validated; a transient failure (offline, timeout, rate limit, 5xx) is
 * answered from stale persisted records when they exist. Request batching (50 ids) and the two-request
 * concurrency limit apply to live requests exactly as before.
 */
export class WikidataProvider {
  private readonly now: () => number;
  private readonly persistent: PersistentCacheLayer;
  private readonly entityCache: ExpiringMemoryCache<KnowledgeEntity>;
  private readonly labelCache: ExpiringMemoryCache<EntityLabelInfo>;
  private readonly rawEntityCache: ExpiringMemoryCache<RawWikidataEntity>;
  private readonly inflightEntities = new Map<
    string,
    Promise<KnowledgeEntity>
  >();
  private readonly limiter = new ConcurrencyLimiter();

  /** Omit `options.cache` for the shared app cache; `null` disables persistence. */
  constructor(options: PersistentCacheLayerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.persistent = new PersistentCacheLayer({ ...options, now: this.now });
    this.entityCache = new ExpiringMemoryCache(MAX_ENTITY_CACHE, this.now);
    this.labelCache = new ExpiringMemoryCache(MAX_LABEL_CACHE, this.now);
    this.rawEntityCache = new ExpiringMemoryCache(
      MAX_RAW_ENTITY_CACHE,
      this.now
    );
  }

  private async fetchWbGetEntities(
    ids: string[],
    props: string,
    signal?: AbortSignal
  ): Promise<Record<string, RawWikidataEntity>> {
    // `navigator.onLine` is deliberately not consulted (see the Wikipedia provider): the request is attempted
    // and its real failure is reported.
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
          'Wikidata could not be reached right now.'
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

    // A caller that has already given up must not start a lookup (a cache read and possibly a network request)
    // that only other callers could benefit from.
    if (signal?.aborted) {
      throw new KnowledgeProviderError('ABORTED', 'Request cancelled.');
    }

    const cached = this.entityCache.get(normalizedId);
    if (cached) return withDelivery(cached, 'cache', cached.retrievedAt);

    // One shared lookup per entity (persistent cache + network). It is deliberately not tied to any caller's
    // signal: each caller stops waiting on its own via raceWithAbort, and the validated result is still cached.
    let inflight = this.inflightEntities.get(normalizedId);
    if (!inflight) {
      const created: Promise<KnowledgeEntity> = this.loadEntity(
        normalizedId
      ).finally(() => {
        // Only remove our own entry: a cache clear may already have replaced it with a newer lookup.
        if (this.inflightEntities.get(normalizedId) === created) {
          this.inflightEntities.delete(normalizedId);
        }
      });
      inflight = created;
      this.inflightEntities.set(normalizedId, created);
    }

    return raceWithAbort(inflight, signal);
  }

  /**
   * Forgets everything this provider holds in memory and cuts in-flight requests off from the cache, so a
   * response that arrives after a cache clear cannot repopulate it. The persistent store is cleared separately
   * (`clearKnowledgeStorage`); call this first.
   */
  invalidateCaches(): void {
    this.persistent.invalidate();
    this.entityCache.clear();
    this.labelCache.clear();
    this.rawEntityCache.clear();
    this.inflightEntities.clear();
  }

  private async loadEntity(normalizedId: string): Promise<KnowledgeEntity> {
    const persistKey = providerCacheKey(
      'wikidata',
      'entity',
      'entity',
      normalizedId
    );
    const persisted = await this.persistent.read(persistKey, decodeEntity);
    if (persisted?.status === 'fresh') {
      const expiresAt = persisted.expiresAt ?? this.now() + SHORT_MEMORY_TTL_MS;
      this.entityCache.set(normalizedId, persisted.value, expiresAt);
      this.entityCache.set(persisted.value.id, persisted.value, expiresAt);
      return withDelivery(
        persisted.value,
        'cache',
        persisted.value.retrievedAt
      );
    }

    const ticket = this.persistent.begin();
    try {
      return await this.fetchLiveEntity(normalizedId, ticket);
    } catch (error) {
      // An expired saved entity is better than none when the live request failed transiently, but it is
      // labelled as such so nothing downstream presents it as freshly retrieved.
      if (persisted && isTransientProviderError(error)) {
        return withDelivery(
          persisted.value,
          'stale-cache',
          persisted.value.retrievedAt
        );
      }
      throw error;
    }
  }

  private async fetchLiveEntity(
    normalizedId: string,
    ticket: number
  ): Promise<KnowledgeEntity> {
    const entitiesMap = await this.fetchWbGetEntities(
      [normalizedId],
      ENTITY_PROPS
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
    const retrievedAt = new Date(this.now()).toISOString();
    const expiresAt = this.now() + WIKIDATA_ENTITY_TTL_MS;
    const label = rawEntity.labels?.en?.value ?? canonicalId;
    const description = rawEntity.descriptions?.en?.value;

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
            url: validateWikimediaArticleUrl(link.url),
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

    // Only a validated entity is cached, and an older request never replaces a newer one's result. The
    // entity is stored once, in its parsed form (statements, qualifiers, references, ranks, sitelinks);
    // relationships, classification and universe data derived from it are not persisted.
    for (const id of new Set([normalizedId, canonicalId])) {
      const persistKey = providerCacheKey('wikidata', 'entity', 'entity', id);
      if (!this.persistent.accept(persistKey, ticket)) continue;
      this.entityCache.set(id, entity, expiresAt);
      this.persistent.write(
        persistKey,
        'wikidata',
        'entity',
        entity,
        expiresAt
      );
    }
    // The label is a by-product of this response; it is kept in memory only (getLabelsBatch persists labels).
    // An entity without an English label only yields its id as a placeholder, which is not kept for long. A
    // response that began before a cache clear is not remembered at all.
    if (this.persistent.isCurrent(ticket)) {
      this.labelCache.set(
        canonicalId,
        { id: canonicalId, label, description },
        rawEntity.labels?.en?.value
          ? expiresAt
          : this.now() + SHORT_MEMORY_TTL_MS
      );
    }
    // The cached copy stays untagged; only this delivery says it was retrieved just now.
    return withDelivery(entity, 'live', retrievedAt);
  }

  async getEntitiesLightBatch(
    entityIds: string[],
    props: string = 'labels|descriptions|claims',
    signal?: AbortSignal
  ): Promise<Record<string, RawWikidataEntity>> {
    const outcome = await this.lightBatch(entityIds, props, signal, false);
    return Object.fromEntries(outcome.values);
  }

  /**
   * Like `getEntitiesLightBatch`, but a transient failure never throws: it returns whatever could be answered
   * (including expired saved records) and says which ids could not, so the caller can mark its result partial.
   * Non-transient errors (cancellation, malformed responses, client errors) still throw.
   */
  async getEntitiesLightBatchDetailed(
    entityIds: string[],
    props: string = 'labels|descriptions|claims',
    signal?: AbortSignal,
    trace?: FreshnessTrace
  ): Promise<BatchOutcome<RawWikidataEntity>> {
    return this.lightBatch(entityIds, props, signal, true, trace);
  }

  private async lightBatch(
    entityIds: string[],
    props: string,
    signal: AbortSignal | undefined,
    tolerant: boolean,
    trace?: FreshnessTrace
  ): Promise<BatchOutcome<RawWikidataEntity>> {
    const validIds = Array.from(
      new Set(
        entityIds
          .map((id) => id.trim().toUpperCase())
          .filter((id) => isValidWikidataId(id))
      )
    );

    if (validIds.length === 0) {
      return { values: new Map(), unresolved: [], stale: [] };
    }

    const normalizedProps = normalizeProps(props);
    return this.resolveBatch<RawWikidataEntity>(
      validIds,
      {
        props,
        kind: `raw:${normalizedProps}`,
        memory: this.rawEntityCache,
        decode: decodeRawEntity,
        extract: (key, raw) => [
          { id: key, value: raw, persist: isUsableRawEntity(raw) },
        ],
      },
      signal,
      tolerant,
      trace
    );
  }

  async getLabelsBatch(
    ids: string[],
    signal?: AbortSignal
  ): Promise<Map<string, EntityLabelInfo>> {
    return (await this.labelBatch(ids, signal, false)).values;
  }

  /** The tolerant, outcome-reporting form of `getLabelsBatch` (see `getEntitiesLightBatchDetailed`). */
  async getLabelsBatchDetailed(
    ids: string[],
    signal?: AbortSignal,
    trace?: FreshnessTrace
  ): Promise<BatchOutcome<EntityLabelInfo>> {
    return this.labelBatch(ids, signal, true, trace);
  }

  private async labelBatch(
    ids: string[],
    signal: AbortSignal | undefined,
    tolerant: boolean,
    trace?: FreshnessTrace
  ): Promise<BatchOutcome<EntityLabelInfo>> {
    const validIds = Array.from(
      new Set(
        ids
          .map((id) => id.trim().toUpperCase())
          .filter((id) => isValidWikidataId(id))
      )
    );
    if (validIds.length === 0) {
      return { values: new Map(), unresolved: [], stale: [] };
    }

    return this.resolveBatch<EntityLabelInfo>(
      validIds,
      {
        props: 'labels|descriptions',
        kind: 'label',
        memory: this.labelCache,
        decode: decodeLabel,
        extract: (key, raw) => {
          if (!raw || raw.missing !== undefined) return [];
          const canonicalId = raw.id ?? key;
          const label = raw.labels?.en?.value;
          if (!label) return [];

          const info: EntityLabelInfo = {
            id: canonicalId,
            label,
            description: raw.descriptions?.en?.value,
          };
          return Array.from(new Set([key, canonicalId])).map((id) => ({
            id,
            value: info,
            persist: true,
          }));
        },
      },
      signal,
      tolerant,
      trace
    );
  }

  /**
   * Resolves `ids` (already validated, upper-cased and unique) from memory, then the persistent cache, and only
   * requests what is still missing or expired — in batches of MAX_BATCH_SIZE through the shared concurrency
   * limiter. When a live batch fails transiently, ids that have a stale persisted record are answered from it.
   * An id with no usable record at all makes the call throw the transient error (as before) — unless `tolerant`,
   * where it is reported in `unresolved` instead, so the caller can use what was found and flag the rest.
   * When a `trace` is given, it learns how long the fresh records used stay valid and how old the expired ones are.
   */
  private async resolveBatch<T>(
    ids: string[],
    spec: BatchSpec<T>,
    signal?: AbortSignal,
    tolerant = false,
    trace?: FreshnessTrace
  ): Promise<BatchOutcome<T>> {
    // A caller that has already given up starts nothing: no cache read, no request.
    if (signal?.aborted) {
      throw new KnowledgeProviderError('ABORTED', 'Request cancelled.');
    }

    const keyOf = (id: string) =>
      providerCacheKey('wikidata', 'entity', spec.kind, id);
    // Memory caches can be shared between kinds (raw entities for different `props`), so the kind is in the key.
    const memoryKeyOf = (id: string) => `${spec.kind}:${id}`;
    const resolved = new Map<string, T>();
    let pending: string[] = [];

    for (const id of ids) {
      const cached = spec.memory.getWithExpiry(memoryKeyOf(id));
      if (cached !== undefined) {
        resolved.set(id, cached.value);
        observeFreshKnowledge(trace, cached.expiresAt);
      } else {
        pending.push(id);
      }
    }
    const unresolved: string[] = [];
    const staleServed: string[] = [];
    if (pending.length === 0) {
      return { values: resolved, unresolved, stale: staleServed };
    }

    // Batches read without touching recency: one cheap read-only transaction per id instead of a write.
    const hits = await this.persistent.readMany(
      pending.map(keyOf),
      spec.decode,
      { touch: false }
    );
    if (signal?.aborted) {
      throw new KnowledgeProviderError('ABORTED', 'Request cancelled.');
    }

    const stale = new Map<string, { value: T; storedAt: number }>();
    const missing: string[] = [];
    for (const id of pending) {
      const hit = hits.get(keyOf(id));
      if (hit?.status === 'fresh') {
        const expiresAt = hit.expiresAt ?? this.now() + SHORT_MEMORY_TTL_MS;
        resolved.set(id, hit.value);
        spec.memory.set(memoryKeyOf(id), hit.value, expiresAt);
        observeFreshKnowledge(trace, expiresAt);
      } else {
        if (hit) stale.set(id, { value: hit.value, storedAt: hit.storedAt });
        missing.push(id);
      }
    }
    pending = missing;

    // Set once a live batch has failed transiently: later batches skip the network (it is down or throttling)
    // and are answered from stale records only, so a failure costs one timeout, not one per batch.
    let transientFailure: unknown = null;

    for (let i = 0; i < pending.length; i += MAX_BATCH_SIZE) {
      const chunk = pending.slice(i, i + MAX_BATCH_SIZE);
      const fallback = chunk.filter((id) => stale.has(id));

      let entities: Record<string, RawWikidataEntity> | null = null;
      const ticket = this.persistent.begin();
      if (transientFailure === null) {
        try {
          entities = await this.fetchWbGetEntities(chunk, spec.props, signal);
        } catch (error) {
          if (
            !isTransientProviderError(error) ||
            (fallback.length === 0 && !tolerant)
          ) {
            throw error;
          }
          transientFailure = error;
        }
      } else if (fallback.length === 0 && !tolerant) {
        throw transientFailure;
      }

      if (entities === null) {
        for (const id of chunk) {
          const saved = stale.get(id);
          if (saved) {
            resolved.set(id, saved.value);
            staleServed.push(id);
            observeStaleKnowledge(trace, saved.storedAt);
          } else {
            unresolved.push(id);
          }
        }
        continue;
      }

      const expiresAt = this.now() + WIKIDATA_ENTITY_TTL_MS;
      for (const [key, raw] of Object.entries(entities)) {
        for (const item of spec.extract(key, raw)) {
          resolved.set(item.id, item.value);
          observeFreshKnowledge(trace, expiresAt);
          if (!item.persist || signal?.aborted) continue;
          const persistKey = keyOf(item.id);
          if (!this.persistent.accept(persistKey, ticket)) continue;
          spec.memory.set(memoryKeyOf(item.id), item.value, expiresAt);
          this.persistent.write(
            persistKey,
            'wikidata',
            'entity',
            item.value,
            expiresAt
          );
        }
      }
    }

    return { values: resolved, unresolved, stale: staleServed };
  }
}

export const wikidataProvider = new WikidataProvider();
