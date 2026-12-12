/**
 * Shared scaffolding for the provider cache tests (Stage 3E.3 / 3E.4): the browser globals the providers use,
 * a scripted `fetch`, and a fake-IndexedDB-backed cache environment whose clock the test controls.
 */
import assert from 'node:assert/strict';
import { FakeIndexedDb } from './fakeIndexedDb.ts';
import {
  createKnowledgeCache,
  KNOWLEDGE_CACHE_DB_NAME,
  KNOWLEDGE_CACHE_META_KEY,
  KNOWLEDGE_CACHE_STORE_NAME,
  type KnowledgeCache,
  type KnowledgeCacheOptions,
  type KnowledgeCacheRecord,
} from '../../src/services/knowledge/knowledgeCache.ts';
import { KnowledgeProviderError } from '../../src/services/knowledge/KnowledgeProvider.ts';

export const START = Date.UTC(2026, 0, 1);
export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

// ---------------------------------------------------------------------------------------------------------
// Browser globals
// ---------------------------------------------------------------------------------------------------------

type GlobalBag = Record<string, unknown>;

/**
 * The providers call `window.setTimeout` and `fetch`. Installs a `window` whose timers are shortened to a few
 * milliseconds (so a hung request times out quickly) and returns a function that restores the originals.
 */
export function installBrowserGlobals(): () => void {
  const bag = globalThis as unknown as GlobalBag;
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalFetch = globalThis.fetch;
  bag.window = {
    setTimeout: (fn: () => void, ms?: number) =>
      setTimeout(fn, Math.min(ms ?? 0, 15)),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
  };
  return () => {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    globalThis.fetch = originalFetch;
  };
}

// ---------------------------------------------------------------------------------------------------------
// Scripted network
// ---------------------------------------------------------------------------------------------------------

export type NetHandler = (
  url: URL,
  init: RequestInit | undefined
) => Response | Promise<Response>;

export interface Net {
  /** Every requested URL, in order. */
  calls: string[];
  handler: NetHandler;
}

export function installNet(handler: NetHandler): Net {
  const net: Net = { calls: [], handler };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    net.calls.push(url.toString());
    return net.handler(url, init);
  }) as typeof fetch;
  return net;
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** A request that never answers until its signal aborts (which is how a provider-side timeout is reached). */
export function hangUntilAborted(init: RequestInit | undefined): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener(
      'abort',
      () => reject(new DOMException('aborted', 'AbortError')),
      { once: true }
    );
  });
}

/** What fetch does when there is no connection. */
export function networkFailure(): never {
  throw new TypeError('fetch failed');
}

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function until(condition: () => boolean, attempts = 500): Promise<void> {
  for (let i = 0; i < attempts; i++) {
    if (condition()) return;
    await tick();
  }
  throw new Error('condition was not met in time');
}

export function providerErrorCode(error: unknown): string | null {
  return error instanceof KnowledgeProviderError ? error.code : null;
}

export async function assertRejectsWith(
  promise: Promise<unknown>,
  code: string
): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.equal(providerErrorCode(error), code, `expected ${code}, got ${String(error)}`);
    return true;
  });
}

// ---------------------------------------------------------------------------------------------------------
// Cache environment
// ---------------------------------------------------------------------------------------------------------

export interface CacheEnv {
  fake: FakeIndexedDb;
  clock: { t: number };
  now: () => number;
  /** A new cache over the same fake database — the equivalent of a fresh page load. */
  openCache: (extra?: KnowledgeCacheOptions) => KnowledgeCache;
  /** Stored data records by key (the accounting record is excluded). Needs the database to exist. */
  records: () => Map<string, KnowledgeCacheRecord>;
}

export function createEnv(): CacheEnv {
  const fake = new FakeIndexedDb();
  const clock = { t: START };
  const now = () => clock.t;
  return {
    fake,
    clock,
    now,
    openCache: (extra = {}) =>
      createKnowledgeCache({ factory: fake as unknown as IDBFactory, now, ...extra }),
    records: () =>
      new Map(
        [...fake.rawRecords(KNOWLEDGE_CACHE_DB_NAME, KNOWLEDGE_CACHE_STORE_NAME)]
          .filter(([key]) => key !== KNOWLEDGE_CACHE_META_KEY)
          .map(([key, value]) => [key, value as KnowledgeCacheRecord])
      ),
  };
}

export interface BrokenCache {
  name: string;
  cache: KnowledgeCache | null;
  /** How many lookups reached the cache. */
  lookups: () => number;
}

/** Caches that misbehave in the ways a provider must survive: throwing, rejecting, hanging, or absent. */
export function brokenCaches(): BrokenCache[] {
  let throwing = 0;
  let rejecting = 0;
  let hanging = 0;
  const base = { initialize: async () => ({}), getStatus: () => ({}), close: () => {} };
  return [
    {
      name: 'a cache that throws',
      cache: {
        ...base,
        lookup: () => {
          throwing++;
          throw new Error('storage exploded');
        },
        write: () => {
          throw new Error('storage exploded');
        },
      } as unknown as KnowledgeCache,
      lookups: () => throwing,
    },
    {
      name: 'a cache that rejects',
      cache: {
        ...base,
        lookup: () => {
          rejecting++;
          return Promise.reject(new Error('rejected'));
        },
        write: () => Promise.reject(new Error('rejected')),
      } as unknown as KnowledgeCache,
      lookups: () => rejecting,
    },
    {
      name: 'a cache that never answers',
      cache: {
        ...base,
        lookup: () => {
          hanging++;
          return new Promise(() => {});
        },
        write: () => new Promise(() => {}),
      } as unknown as KnowledgeCache,
      lookups: () => hanging,
    },
    { name: 'no cache at all', cache: null, lookups: () => 0 },
  ];
}

/** A stored record minus `lastAccessedAt`, which every cache read legitimately refreshes. */
export function stable(record: KnowledgeCacheRecord): KnowledgeCacheRecord {
  return { ...record, lastAccessedAt: 0 };
}

/** The data a provider delivered, without the per-delivery `delivery` tag (live, cache or stale-cache). */
export function withoutDelivery<T extends { delivery?: unknown }>(
  value: T
): Omit<T, 'delivery'> {
  const { delivery: _delivery, ...rest } = value;
  void _delivery;
  return rest;
}

/** Provider writes are fire-and-forget; reading through the cache's serial queue waits for them to land. */
export async function flush(cache: KnowledgeCache): Promise<void> {
  await cache.read('flush-marker', { touch: false });
}
