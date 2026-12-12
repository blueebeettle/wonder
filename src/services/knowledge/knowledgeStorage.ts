/**
 * "Knowledge Storage" (Stage 3E.6): what the profile page shows and does about the saved-knowledge cache.
 *
 *  - `loadKnowledgeStorageSnapshot()` reports real figures from the cache's accounting record. It is meant to be
 *    called when the section is shown and after an action, never from a render path: it reads one record, it does
 *    not scan the store.
 *  - `clearKnowledgeStorage()` empties saved knowledge everywhere it lives — each provider's memory caches, the
 *    derived enrichment and type-hierarchy caches, and the persistent store — and cuts in-flight requests off from
 *    all of them, so a response that arrives mid-clear cannot bring cleared knowledge back. It touches nothing
 *    else: preferences, spoiler settings and exploration history live in localStorage (`rh.*`) and are not part of
 *    the knowledge cache.
 *
 * It reports what actually happened. A clear is only `cleared` once the persistent store has applied it.
 */
import { clearClassificationCache } from './classificationEngine.ts';
import {
  getKnowledgeCache,
  type KnowledgeCache,
  type KnowledgeCacheErrorCode,
} from './knowledgeCache.ts';
import { clearWikidataEnrichmentCache } from './wikidataEnrichment.ts';
import { wikidataProvider } from './wikidataProvider.ts';
import { wikipediaProvider } from './wikipediaProvider.ts';

export interface KnowledgeStorageSnapshot {
  /** `indexeddb`: saved on this device. `memory`: persistent storage is unavailable, kept for this session only. */
  backend: 'indexeddb' | 'memory';
  /** Approximate bytes in the active backend, or `null` when the figure could not be read. */
  usedBytes: number | null;
  /** The configured limit of the active backend. */
  limitBytes: number;
  /** Saved records in the active backend (the internal accounting record is not counted), or `null` if unknown. */
  recordCount: number | null;
  /** Why persistent storage is not in use (`backend === 'memory'`). */
  degradedCode: KnowledgeCacheErrorCode | null;
  /** A clear has not been applied to storage yet: saved knowledge is hidden but still on disk. */
  clearPending: boolean;
  /** With `clearPending`: the pending clear survives a reload, so the hidden records cannot come back. */
  clearDurable: boolean;
}

export async function loadKnowledgeStorageSnapshot(
  cache: KnowledgeCache = getKnowledgeCache()
): Promise<KnowledgeStorageSnapshot> {
  const usage = await cache.refreshUsage();
  const status = cache.getStatus();
  const persistent = status.backend === 'indexeddb';
  return {
    backend: persistent ? 'indexeddb' : 'memory',
    usedBytes: persistent ? usage.persistentBytes : usage.memoryBytes,
    limitBytes: persistent ? usage.persistentBudgetBytes : usage.memoryBudgetBytes,
    recordCount: persistent ? usage.persistentRecords : usage.memoryRecords,
    degradedCode: persistent ? null : (status.degradedReason?.code ?? null),
    clearPending: usage.clearPending,
    clearDurable: usage.clearDurable,
  };
}

export type KnowledgeClearOutcome =
  /** Memory and persistent storage are empty. */
  | { status: 'cleared' }
  /**
   * Saved knowledge is hidden and will not come back — not even after a reload — but the persistent store could
   * not apply the clear yet; it is retried automatically. Not a success: storage has not been freed.
   */
  | { status: 'hidden' }
  /** The clear could not be applied and is not remembered across reloads: old records may reappear. */
  | { status: 'failed' };

export interface KnowledgeStorageDeps {
  cache: KnowledgeCache;
  /**
   * Synchronous hooks that forget in-memory knowledge and cut in-flight requests off from the cache. They all run
   * before the persistent store is cleared.
   */
  invalidators: ReadonlyArray<() => void>;
}

export function defaultKnowledgeStorageDeps(): KnowledgeStorageDeps {
  return {
    cache: getKnowledgeCache(),
    invalidators: [
      () => wikipediaProvider.invalidateCaches(),
      () => wikidataProvider.invalidateCaches(),
      clearWikidataEnrichmentCache,
      clearClassificationCache,
    ],
  };
}

let clearInFlight: Promise<KnowledgeClearOutcome> | null = null;

/** Clears all saved knowledge. With default dependencies, concurrent calls share one clear. */
export function clearKnowledgeStorage(
  deps?: KnowledgeStorageDeps
): Promise<KnowledgeClearOutcome> {
  if (deps) return runClear(deps);
  clearInFlight ??= runClear(defaultKnowledgeStorageDeps()).finally(() => {
    clearInFlight = null;
  });
  return clearInFlight;
}

async function runClear({
  cache,
  invalidators,
}: KnowledgeStorageDeps): Promise<KnowledgeClearOutcome> {
  // Memory first, synchronously and all together: from here on nothing already in flight can be cached, and
  // nothing already cached can be served. A hook that throws must not leave the others — or the store — alone.
  for (const invalidate of invalidators) {
    try {
      invalidate();
    } catch {
      // keep going
    }
  }

  const applied = await cache.clear();
  if (applied) return { status: 'cleared' };

  const usage = cache.getUsage();
  return usage.clearPending && usage.clearDurable
    ? { status: 'hidden' }
    : { status: 'failed' };
}

/** `0 B`, `812 B`, `14.2 KB`, `3.5 MB` — approximate, binary units. */
export function formatStorageSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}
