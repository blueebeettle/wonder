/**
 * Shared persistent-cache plumbing for the Wikipedia and Wikidata providers (Stage 3E.3 / 3E.4).
 *
 * Each provider keeps its own lookup flow — fresh memory → fresh persistent cache → live API, with a usable
 * stale record as the fallback for transient failures — and uses this module for the parts that are identical:
 *
 *  - `PersistentCacheLayer`: reads/writes through `knowledgeCache` without ever making a provider request slower
 *    or failing because of the cache (bounded read time, circuit breaker, fire-and-forget writes), plus an
 *    ordering guard so an older response can never overwrite a newer cached one.
 *  - `ExpiringMemoryCache`: the bounded in-memory layer. Entries carry an explicit expiry, so a record promoted
 *    from persistent storage keeps its original expiration instead of getting a fresh lease.
 *  - `providerCacheKey`, `isTransientProviderError`, and the freshness periods.
 *
 * Nothing here knows about Wikipedia or Wikidata payloads; providers validate what they read and write.
 */
import {
  buildKnowledgeCacheKey,
  getKnowledgeCache,
  type KnowledgeCache,
  type KnowledgeCacheDataType,
  type KnowledgeCacheProvider,
} from './knowledgeCache.ts';
import { KnowledgeProviderError } from './KnowledgeProvider.ts';

const HOUR_MS = 60 * 60 * 1000;
/** How long persisted Wikipedia search results stay fresh. */
export const SEARCH_RESULTS_TTL_MS = 24 * HOUR_MS;
/** How long persisted Wikipedia topic summaries stay fresh. */
export const TOPIC_SUMMARY_TTL_MS = 7 * 24 * HOUR_MS;
/** How long persisted Wikidata entity data stays fresh. */
export const WIKIDATA_ENTITY_TTL_MS = 7 * 24 * HOUR_MS;
/**
 * Valid-but-incomplete results (a Wikipedia summary whose thumbnail licence could not be checked right now) are
 * only remembered briefly, in memory. They are never persisted, so they cannot displace or outlive complete data.
 */
export const SHORT_MEMORY_TTL_MS = 5 * 60 * 1000;
/** The longest a provider waits for the persistent cache before going to the network. */
export const CACHE_READ_BUDGET_MS = 500;
/** After a read exceeds its budget, skip the persistent cache for this long (or until it answers). */
const BYPASS_AFTER_SLOW_READ_MS = 30_000;
const MAX_TRACKED_KEYS = 500;

/** Language segment of every persistent key (both providers query the English editions). */
export const CACHE_LANGUAGE = 'en';
/** Bump when a persisted payload's shape changes: records written in the old shape are then never matched. */
export const PAYLOAD_FORMAT = 'v1';

/**
 * `provider:dataType:en:v1:<parts…>` — the provider, data type, language, payload format and the request
 * parameters that change the response (limit, requested properties, …) are all part of the key.
 */
export function providerCacheKey(
  provider: KnowledgeCacheProvider,
  dataType: KnowledgeCacheDataType,
  ...parts: string[]
): string {
  return buildKnowledgeCacheKey(
    provider,
    dataType,
    [CACHE_LANGUAGE, PAYLOAD_FORMAT, ...parts].join(':')
  );
}

/**
 * Failures worth answering with a stale record: no connection, timeouts, rate limits and server-side errors.
 * Not transient: cancellation, a missing page, a malformed response, or a client error — serving old data for
 * those would hide a real change or bug.
 */
export function isTransientProviderError(error: unknown): boolean {
  if (!(error instanceof KnowledgeProviderError)) return false;
  switch (error.code) {
    case 'OFFLINE':
    case 'TIMEOUT':
    case 'RATE_LIMITED':
      return true;
    case 'HTTP_ERROR':
      return (error.status ?? 0) >= 500;
    default:
      return false;
  }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Bounded in-memory cache with a per-entry expiry (oldest entry is dropped first when full). */
export class ExpiringMemoryCache<T> {
  private readonly store = new Map<string, { value: T; expiresAt: number }>();
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(maxEntries: number, now: () => number = () => Date.now()) {
    this.maxEntries = maxEntries;
    this.now = now;
  }

  get(key: string): T | undefined {
    return this.getWithExpiry(key)?.value;
  }

  /** Like `get`, but also says when the entry stops being valid. */
  getWithExpiry(key: string): { value: T; expiresAt: number } | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (this.now() >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }

  set(key: string, value: T, expiresAt: number): void {
    if (expiresAt <= this.now()) return;
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    this.store.set(key, { value, expiresAt });
  }

  clear(): void {
    this.store.clear();
  }
}

export interface PersistedHit<T> {
  /** `fresh` records may be served as-is; `stale` ones only as a fallback when the live request fails. */
  status: 'fresh' | 'stale';
  value: T;
  /** The record's original expiry — pass it to the memory cache when promoting, never a new lease. */
  expiresAt: number | null;
  /** When the record was saved (epoch ms): the retrieval time of knowledge that carries none of its own. */
  storedAt: number;
}

export interface PersistentCacheLayerOptions {
  /** `undefined` = the shared app cache (resolved lazily); `null` = no persistence. */
  cache?: KnowledgeCache | null;
  now?: () => number;
  readBudgetMs?: number;
}

/** Resolves true if `promise` did not settle within `ms`. */
function exceedsBudget(promise: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(true), ms);
    const done = () => {
      clearTimeout(timer);
      resolve(false);
    };
    promise.then(done, done);
  });
}

export class PersistentCacheLayer {
  private readonly cacheOption: KnowledgeCache | null | undefined;
  private readonly now: () => number;
  private readonly readBudgetMs: number;
  private bypassUntil = 0;
  private ticketCounter = 0;
  /** Bumped by `invalidate()`: a read that started under an older generation must not report what it found. */
  private generation = 0;
  /** Tickets up to this one were issued before the last `invalidate()` and may no longer be cached. */
  private invalidatedThrough = 0;
  private readonly accepted = new Map<string, number>();

  constructor(options: PersistentCacheLayerOptions = {}) {
    this.cacheOption = options.cache;
    this.now = options.now ?? (() => Date.now());
    this.readBudgetMs = options.readBudgetMs ?? CACHE_READ_BUDGET_MS;
  }

  private getCache(): KnowledgeCache | null {
    if (this.cacheOption !== undefined) return this.cacheOption;
    try {
      return getKnowledgeCache();
    } catch {
      return null;
    }
  }

  /** Call when a live request starts. Tickets increase with start order. */
  begin(): number {
    this.ticketCounter += 1;
    return this.ticketCounter;
  }

  /**
   * Cache clearing (Stage 3E.6). Everything that was in flight when this runs is cut off from the cache: reads
   * that have not answered yet report nothing, and requests that began earlier can no longer be cached — by
   * `accept()` — so a response that arrives after the clear cannot bring cleared knowledge back. Requests that
   * begin afterwards are unaffected. Call it right before clearing the persistent store.
   */
  invalidate(): void {
    this.generation += 1;
    this.invalidatedThrough = this.ticketCounter;
    this.accepted.clear();
  }

  /** False once an `invalidate()` has happened since `begin()` issued this ticket. */
  isCurrent(ticket: number): boolean {
    return ticket > this.invalidatedThrough;
  }

  /**
   * Call with the ticket from `begin()` when a response is ready to be cached. Returns false when a request that
   * started later has already cached `key` — or the cache was cleared since this request began — in which case
   * this response must not be stored.
   */
  accept(key: string, ticket: number): boolean {
    if (!this.isCurrent(ticket)) return false;
    if (ticket < (this.accepted.get(key) ?? 0)) return false;
    this.accepted.delete(key);
    this.accepted.set(key, ticket);
    if (this.accepted.size > MAX_TRACKED_KEYS) {
      const oldest = this.accepted.keys().next().value;
      if (oldest !== undefined) this.accepted.delete(oldest);
    }
    return true;
  }

  async read<T>(
    key: string,
    decode: (payload: unknown) => T | undefined,
    options: { touch?: boolean } = {}
  ): Promise<PersistedHit<T> | null> {
    return (await this.readMany([key], decode, options)).get(key) ?? null;
  }

  /**
   * Looks up several keys within one time budget. Keys that are missing, undecodable (corrupt or written in an
   * old payload shape) or not answered in time are simply absent from the result. Never rejects.
   */
  async readMany<T>(
    keys: string[],
    decode: (payload: unknown) => T | undefined,
    options: { touch?: boolean } = {}
  ): Promise<Map<string, PersistedHit<T>>> {
    const hits = new Map<string, PersistedHit<T>>();
    const cache = this.getCache();
    if (!cache || keys.length === 0 || this.now() < this.bypassUntil) return hits;

    let open = true;
    const generation = this.generation;
    const touch = options.touch !== false;
    const lookups = keys.map((key) =>
      new Promise<void>((resolve) => {
        // `new Promise` also turns a synchronous throw from a misbehaving cache into a plain miss.
        resolve(
          cache.lookup<unknown>(key, { touch }).then((result) => {
            // A lookup that was in flight when the cache was cleared may still hold a cleared record.
            if (!open || generation !== this.generation) return;
            if (result.status === 'missing') return;
            let value: T | undefined;
            try {
              value = decode(result.record.payload);
            } catch {
              value = undefined;
            }
            if (value !== undefined) {
              hits.set(key, {
                status: result.status,
                value,
                expiresAt: result.record.expiresAt,
                storedAt: result.record.createdAt,
              });
            }
          })
        );
      }).catch(() => undefined)
    );

    const all = Promise.all(lookups);
    if (await exceedsBudget(all, this.readBudgetMs)) {
      // The cache is slow right now. Go to the network, and stop asking until it has caught up.
      this.bypassUntil = this.now() + BYPASS_AFTER_SLOW_READ_MS;
      void all.then(() => {
        this.bypassUntil = 0;
      });
    }
    open = false;
    return hits;
  }

  /** Fire-and-forget: a provider never waits for, or fails because of, a cache write. */
  write(
    key: string,
    provider: KnowledgeCacheProvider,
    dataType: KnowledgeCacheDataType,
    payload: unknown,
    expiresAt: number
  ): void {
    const cache = this.getCache();
    if (!cache || this.now() < this.bypassUntil) return;
    try {
      void Promise.resolve(
        cache.write({ key, provider, dataType, payload, expiresAt })
      ).catch(() => undefined);
    } catch {
      // a broken cache must never break a provider
    }
  }
}
