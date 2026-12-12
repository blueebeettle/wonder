/**
 * Knowledge cache — a standalone, typed IndexedDB store for knowledge payloads.
 *
 *  - Stage 3E.1: records, init/read/write/delete/clear, graceful failure handling, in-memory fallback.
 *  - Stage 3E.2: freshness lookups, bounded storage with LRU eviction, transaction timeouts, and
 *    delete/clear that cannot resurrect older records.
 *
 * Providers reach it through `getKnowledgeCache()` (or an injected instance). It only ever touches its own
 * database (`wonder-knowledge-cache`). The one exception is opt-in: a cache created with a `clearMarker` (the
 * shared app cache) keeps a single localStorage flag, `KNOWLEDGE_CACHE_CLEAR_MARKER_KEY` (see "Clearing"
 * below). It never reads or changes any other stored data.
 *
 * Guarantees
 *  - No operation rejects. Failures are reported through return values and `getStatus()`.
 *  - Operations run one at a time (a simple queue), so in-memory bookkeeping never interleaves.
 *  - If IndexedDB is unavailable, blocked, hangs or loses its connection, the cache keeps working from a
 *    bounded in-memory fallback (not persisted across reloads).
 *  - If a single write cannot be persisted, the record is held in memory and the write result says so.
 *  - Freshness is classified at lookup time. Stale records are *kept* (future offline fallback); only the
 *    least-recently-used records are evicted, and only when a budget is exceeded.
 *  - A failed `delete()` or `clear()` is remembered and retried before the next operation. Until it succeeds,
 *    the affected records read as missing, so an older copy that is still on disk can never come back.
 *
 * Clearing (Stage 3E.6)
 *  - `clear()` resolves `true` only once IndexedDB has applied it (or there is no persistent storage to clear).
 *  - A clear that could not be applied is remembered across reloads by a tiny localStorage flag, written *before*
 *    the clear is attempted and removed only after it succeeds. A new page load sees the flag, treats every
 *    persisted record as cleared, and applies the clear before serving anything — so records that survived a
 *    failed clear cannot come back after a reload. If the flag cannot be stored either, `getUsage()` reports
 *    `clearDurable: false` and the caller must say so rather than claim success.
 *
 * Storage accounting
 *  - Sizes are approximations of structured-clone storage (see `estimateKnowledgeCacheSize`), stored on each
 *    record as `sizeBytes`.
 *  - A single reserved metadata record (`KNOWLEDGE_CACHE_META_KEY`) holds the persistent total. It is updated in
 *    the same transaction as every write/delete, so reads and writes never scan the store. The only full scan
 *    is a one-off rebuild when that record is missing (it also drops records that fail validation).
 *  - Eviction walks the `lastAccessedAt` index from the oldest record and stops as soon as the budget is met.
 */

export const KNOWLEDGE_CACHE_DB_NAME = 'wonder-knowledge-cache';
/** IndexedDB structure version (stores/indexes). Bump together with an upgrade path. */
export const KNOWLEDGE_CACHE_DB_VERSION = 1;
export const KNOWLEDGE_CACHE_STORE_NAME = 'records';
/**
 * Version of the stored record shape. Records with a different version are rejected (read as missing).
 * v2 added `sizeBytes`; nothing shipped with v1.
 */
export const KNOWLEDGE_CACHE_SCHEMA_VERSION = 2;
/** Reserved key of the storage-accounting record. Cache keys must not start with NUL. */
export const KNOWLEDGE_CACHE_META_KEY = '\u0000knowledge-cache-meta';

export const KNOWLEDGE_CACHE_DEFAULT_OPEN_TIMEOUT_MS = 5000;
export const KNOWLEDGE_CACHE_DEFAULT_TRANSACTION_TIMEOUT_MS = 10_000;
/** 50 MiB of approximate record bytes in IndexedDB. */
export const KNOWLEDGE_CACHE_DEFAULT_PERSISTENT_BUDGET_BYTES = 50 * 1024 * 1024;
/** 10 MiB of approximate record bytes in the in-memory fallback. */
export const KNOWLEDGE_CACHE_DEFAULT_MEMORY_BUDGET_BYTES = 10 * 1024 * 1024;
/** Largest single record accepted (also capped by both budgets). */
export const KNOWLEDGE_CACHE_DEFAULT_MAX_RECORD_BYTES = 5 * 1024 * 1024;
/** Approximate fixed cost of a record's envelope (field names, provider, data type, timestamps). */
export const KNOWLEDGE_CACHE_RECORD_OVERHEAD_BYTES = 128;

const DEFAULT_MAX_PENDING_DELETES = 1000;

export type KnowledgeCacheProvider = 'wikipedia' | 'wikidata';
export type KnowledgeCacheDataType =
  | 'search-results'
  | 'topic-summary'
  | 'entity'
  | 'enrichment';

export interface KnowledgeCacheRecord<T = unknown> {
  key: string;
  provider: KnowledgeCacheProvider;
  dataType: KnowledgeCacheDataType;
  /** Must be structured-cloneable (plain data); functions and DOM nodes are rejected. */
  payload: T;
  schemaVersion: number;
  /** Epoch milliseconds. */
  createdAt: number;
  /** Epoch milliseconds, or `null` when the record never expires. */
  expiresAt: number | null;
  /** Epoch milliseconds; refreshed by `read`/`lookup` (unless `touch: false`). Drives LRU eviction. */
  lastAccessedAt: number;
  /** Approximate stored size, from `estimateKnowledgeCacheRecordSize`. */
  sizeBytes: number;
}

export type KnowledgeCacheBackend = 'indexeddb' | 'memory';

export type KnowledgeCacheErrorCode =
  | 'UNAVAILABLE' // no IndexedDB in this environment (or the in-memory backend was requested)
  | 'OPEN_FAILED'
  | 'BLOCKED'
  | 'TIMEOUT' // opening the database, or a transaction, did not finish in time
  | 'CONNECTION_LOST'
  | 'QUOTA_EXCEEDED' // the browser refused the write (distinct from our own budget)
  | 'TRANSACTION_FAILED'
  | 'INVALID_PAYLOAD'
  | 'INVALID_INPUT'
  | 'RECORD_TOO_LARGE';

export interface KnowledgeCacheErrorInfo {
  code: KnowledgeCacheErrorCode;
  message: string;
}

export interface KnowledgeCacheStatus {
  initialized: boolean;
  /** Which backend serves operations now; `null` until initialization finishes. */
  backend: KnowledgeCacheBackend | null;
  /** Why the in-memory backend is active (`null` while IndexedDB is active). */
  degradedReason: KnowledgeCacheErrorInfo | null;
  /** The most recent operation failure, kept for diagnostics. Cleared by a later successful persist. */
  lastError: KnowledgeCacheErrorInfo | null;
}

/** Budgets and bookkeeping, for diagnostics and tests. Persistent figures are the last known metadata. */
export interface KnowledgeCacheUsage {
  persistentBudgetBytes: number;
  memoryBudgetBytes: number;
  /** Effective per-record limit (never above either budget). */
  maxRecordBytes: number;
  /** `null` until a persistent transaction has reported the metadata. */
  persistentBytes: number | null;
  persistentRecords: number | null;
  memoryBytes: number;
  memoryRecords: number;
  /** Keys whose removal from IndexedDB is still outstanding (hidden from reads meanwhile). */
  pendingDeletes: number;
  /** A `clear()` that could not be applied yet; all persisted records read as missing meanwhile. */
  clearPending: boolean;
  /**
   * With `clearPending`: the clear is remembered across reloads, so the records still on disk cannot come back.
   * `false` means a reload could bring them back (the flag could not be stored).
   */
  clearDurable: boolean;
}

/**
 * Remembers across reloads that a clear has not been confirmed. Every method swallows its own failures:
 * `set`/`remove` report whether the flag is now stored / gone.
 */
export interface KnowledgeCacheClearMarker {
  isSet(): boolean;
  set(): boolean;
  remove(): boolean;
}

/** The one localStorage key the cache ever writes. Holds no knowledge — only "a clear is outstanding". */
export const KNOWLEDGE_CACHE_CLEAR_MARKER_KEY = 'wonder.knowledgeCache.clearPending';

type MarkerStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function resolveGlobalLocalStorage(): MarkerStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null; // storage disabled: reading the global itself can throw
  }
}

/** A clear marker backed by localStorage (the global one by default). Unavailable storage is never an error. */
export function createLocalStorageClearMarker(
  resolveStorage: () => MarkerStorage | null = resolveGlobalLocalStorage
): KnowledgeCacheClearMarker {
  const read = (storage: MarkerStorage) => {
    const value = storage.getItem(KNOWLEDGE_CACHE_CLEAR_MARKER_KEY);
    return value !== null && value !== undefined;
  };
  return {
    isSet() {
      try {
        const storage = resolveStorage();
        return storage !== null && read(storage);
      } catch {
        return false;
      }
    },
    set() {
      try {
        const storage = resolveStorage();
        if (!storage) return false;
        storage.setItem(KNOWLEDGE_CACHE_CLEAR_MARKER_KEY, '1');
        return read(storage); // confirm it really stuck
      } catch {
        return false;
      }
    },
    remove() {
      try {
        const storage = resolveStorage();
        if (!storage) return true; // nothing could have been stored
        storage.removeItem(KNOWLEDGE_CACHE_CLEAR_MARKER_KEY);
        return !read(storage);
      } catch {
        return false;
      }
    },
  };
}

export type KnowledgeCacheFreshness = 'fresh' | 'stale';
export type KnowledgeCacheMissReason =
  | 'not-found'
  | 'incompatible-schema'
  | 'read-failed';

export type KnowledgeCacheLookup<T = unknown> =
  | { status: 'fresh'; record: KnowledgeCacheRecord<T> }
  /** Past `expiresAt`, but preserved: callers decide whether to use it (e.g. while offline). */
  | { status: 'stale'; record: KnowledgeCacheRecord<T> }
  | { status: 'missing'; reason: KnowledgeCacheMissReason };

export interface KnowledgeCacheWriteInput<T = unknown> {
  key: string;
  provider: KnowledgeCacheProvider;
  dataType: KnowledgeCacheDataType;
  payload: T;
  /** Convenience: `expiresAt = now + ttlMs`. Ignored when `expiresAt` is given. */
  ttlMs?: number;
  /** Explicit expiry in epoch ms, or `null` for "never". Takes precedence over `ttlMs`. */
  expiresAt?: number | null;
}

export type KnowledgeCacheWriteResult<T = unknown> =
  | {
      ok: true;
      record: KnowledgeCacheRecord<T>;
      /** `indexeddb` = persisted; `memory` = readable now but lost on reload. */
      backend: KnowledgeCacheBackend;
      /** Why the record is only in memory, if it is; `null` when persisted. */
      error: KnowledgeCacheErrorInfo | null;
      /** Keys evicted from the backend that took this record to stay within budget (LRU order). */
      evictedKeys: string[];
    }
  | { ok: false; error: KnowledgeCacheErrorInfo };

export interface KnowledgeCache {
  /** Opens the database. Optional: every operation initializes on demand. Never rejects. */
  initialize(): Promise<KnowledgeCacheStatus>;
  getStatus(): KnowledgeCacheStatus;
  getUsage(): KnowledgeCacheUsage;
  /**
   * `getUsage()` after making sure its persistent figures are current: it opens the database, applies any
   * outstanding clear, then reads the single accounting record (never scanning the records, apart from the
   * one-off rebuild when that record is missing). Call it when showing figures, not on every render. Never rejects.
   */
  refreshUsage(): Promise<KnowledgeCacheUsage>;
  /** Fresh / stale / missing. Stale records are returned, never deleted. Never rejects. */
  lookup<T = unknown>(
    key: string,
    options?: { touch?: boolean }
  ): Promise<KnowledgeCacheLookup<T>>;
  /** Like `lookup`, but returns the record whatever its freshness, or `null` when missing. */
  read<T = unknown>(
    key: string,
    options?: { touch?: boolean }
  ): Promise<KnowledgeCacheRecord<T> | null>;
  write<T = unknown>(
    input: KnowledgeCacheWriteInput<T>
  ): Promise<KnowledgeCacheWriteResult<T>>;
  /**
   * Resolves `true` when the key is gone from every reachable backend, `false` when IndexedDB failed to apply
   * it. Either way the key reads as missing from now on, and the removal is retried before the next operation.
   */
  delete(key: string): Promise<boolean>;
  /**
   * Removes every record of this cache (never other databases, and no localStorage data other than its own
   * clear flag). Resolves `true` only when the clear has been applied. `false` means it is still outstanding:
   * every record reads as missing meanwhile and the clear is retried before the next operation; `getUsage()`
   * says whether it also survives a reload (`clearDurable`).
   */
  clear(): Promise<boolean>;
  /** Releases the IndexedDB connection; the next operation reopens it. Pending removals are kept. */
  close(): void;
}

export interface KnowledgeCacheOptions {
  /** IDBFactory to use. Omit for the global `indexedDB`; pass `null` to force the in-memory backend. */
  factory?: IDBFactory | null;
  dbName?: string;
  /** Clock override for deterministic timestamps. */
  now?: () => number;
  openTimeoutMs?: number;
  /** Each IndexedDB transaction is aborted and reported as `TIMEOUT` after this long. */
  transactionTimeoutMs?: number;
  persistentBudgetBytes?: number;
  memoryBudgetBytes?: number;
  maxRecordBytes?: number;
  /** Outstanding-delete cap before the cache falls back to one pending clear. */
  maxPendingDeletes?: number;
  /**
   * Where an unconfirmed clear is remembered across reloads (see `createLocalStorageClearMarker`). Omit for none:
   * without one, a clear that has not been applied is forgotten by a reload and `clearDurable` stays `false`.
   * The shared app cache (`getKnowledgeCache()`) is created with the localStorage marker.
   */
  clearMarker?: KnowledgeCacheClearMarker | null;
}

/** Stable key format for providers: `provider:dataType:identifier`. The caller owns identifier normalization. */
export function buildKnowledgeCacheKey(
  provider: KnowledgeCacheProvider,
  dataType: KnowledgeCacheDataType,
  identifier: string
): string {
  return `${provider}:${dataType}:${identifier}`;
}

/** `stale` once `now` reaches `expiresAt` (the boundary is stale); `null` expiry is always fresh. */
export function getKnowledgeCacheFreshness(
  record: Pick<KnowledgeCacheRecord, 'expiresAt'>,
  now: number
): KnowledgeCacheFreshness {
  return record.expiresAt !== null && record.expiresAt <= now ? 'stale' : 'fresh';
}

export function isKnowledgeCacheRecordExpired(
  record: Pick<KnowledgeCacheRecord, 'expiresAt'>,
  now: number
): boolean {
  return getKnowledgeCacheFreshness(record, now) === 'stale';
}

function stringBytes(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    bytes += value.charCodeAt(index) < 0x100 ? 1 : 2;
  }
  return bytes;
}

/**
 * Approximate storage cost of a structured-cloneable value: strings cost one byte per Latin-1 code unit and
 * two otherwise, numbers 8, booleans/null 1, containers 16 plus their contents (and key names), binary data its
 * byte length. Shared references and cycles are counted once. Iterative, so deep payloads cannot overflow the
 * stack. It is an estimate for budgeting, not a measurement of what the browser writes.
 */
export function estimateKnowledgeCacheSize(value: unknown): number {
  let total = 0;
  const seen = new Set<object>();
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const current = stack.pop();
    switch (typeof current) {
      case 'string':
        total += stringBytes(current);
        break;
      case 'number':
      case 'bigint':
        total += 8;
        break;
      case 'object': {
        if (current === null) {
          total += 1;
          break;
        }
        if (seen.has(current)) break;
        seen.add(current);
        total += 16;
        if (ArrayBuffer.isView(current) || current instanceof ArrayBuffer) {
          total += current.byteLength;
        } else if (current instanceof Date) {
          total += 8;
        } else if (current instanceof Map) {
          for (const [entryKey, entryValue] of current) stack.push(entryKey, entryValue);
        } else if (current instanceof Set) {
          for (const item of current) stack.push(item);
        } else if (Array.isArray(current)) {
          current.forEach((item) => stack.push(item)); // skips holes of sparse arrays
        } else {
          for (const [name, item] of Object.entries(current)) {
            total += stringBytes(name);
            stack.push(item);
          }
        }
        break;
      }
      default: // boolean, undefined, symbol, function
        total += 1;
    }
  }
  return total;
}

/** What a record costs against the budgets: envelope + key + payload. */
export function estimateKnowledgeCacheRecordSize(
  key: string,
  payload: unknown
): number {
  return (
    KNOWLEDGE_CACHE_RECORD_OVERHEAD_BYTES +
    stringBytes(key) +
    estimateKnowledgeCacheSize(payload)
  );
}

function positiveOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

function errorName(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    return String((error as { name: unknown }).name);
  }
  return '';
}

function classifyError(
  error: unknown,
  fallback: KnowledgeCacheErrorCode
): KnowledgeCacheErrorInfo {
  const name = errorName(error);
  const message =
    error instanceof Error && error.message
      ? error.message
      : name || (error === null || error === undefined ? 'Unknown IndexedDB error' : String(error));
  if (name === 'QuotaExceededError') return { code: 'QUOTA_EXCEEDED', message };
  if (name === 'DataCloneError') return { code: 'INVALID_PAYLOAD', message };
  if (name === 'TimeoutError') return { code: 'TIMEOUT', message };
  // The connection was closed under us (browser cleared storage, tab closing, `close()` called…).
  if (name === 'InvalidStateError') return { code: 'CONNECTION_LOST', message };
  return { code: fallback, message };
}

function isReservedKey(key: string): boolean {
  return key.startsWith('\u0000');
}

function isRecordFor(
  value: unknown,
  key: string
): value is KnowledgeCacheRecord {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    record.key === key &&
    record.schemaVersion === KNOWLEDGE_CACHE_SCHEMA_VERSION &&
    typeof record.provider === 'string' &&
    typeof record.dataType === 'string' &&
    typeof record.createdAt === 'number' &&
    typeof record.lastAccessedAt === 'number' &&
    typeof record.sizeBytes === 'number' &&
    Number.isFinite(record.sizeBytes) &&
    record.sizeBytes >= 0 &&
    (record.expiresAt === null || typeof record.expiresAt === 'number') &&
    'payload' in record
  );
}

/** Size to account for a stored value, tolerating records written without (or with a bad) `sizeBytes`. */
function sizeOfStored(value: unknown): number {
  if (typeof value === 'object' && value !== null) {
    const declared = (value as { sizeBytes?: unknown }).sizeBytes;
    if (typeof declared === 'number' && Number.isFinite(declared) && declared >= 0) {
      return declared;
    }
  }
  return estimateKnowledgeCacheSize(value);
}

interface KnowledgeCacheMetaRecord {
  key: string;
  kind: 'meta';
  totalBytes: number;
  recordCount: number;
}

function isMetaRecord(value: unknown): value is KnowledgeCacheMetaRecord {
  if (typeof value !== 'object' || value === null) return false;
  const meta = value as Record<string, unknown>;
  return (
    meta.key === KNOWLEDGE_CACHE_META_KEY &&
    meta.kind === 'meta' &&
    typeof meta.totalBytes === 'number' &&
    Number.isFinite(meta.totalBytes) &&
    meta.totalBytes >= 0 &&
    typeof meta.recordCount === 'number' &&
    Number.isFinite(meta.recordCount) &&
    meta.recordCount >= 0
  );
}

interface PersistentUsage {
  totalBytes: number;
  recordCount: number;
}
interface PersistWriteOutcome extends PersistentUsage {
  evicted: string[];
}
type ReadOutcome<T> =
  | { kind: 'hit'; record: KnowledgeCacheRecord<T> }
  | { kind: 'absent' }
  | { kind: 'incompatible' };

interface TransactionIo<R> {
  /** Attach the handler for a request issued inside the transaction (also used for cursors). */
  step<V>(request: IDBRequest<V>, handler: (result: V) => void): void;
  setResult(value: R): void;
  /** Abort the transaction and reject with `error`. */
  fail(error: unknown): void;
}

type OpenOutcome =
  | { db: IDBDatabase; error?: undefined }
  | { error: KnowledgeCacheErrorInfo; db?: undefined };

export function createKnowledgeCache(
  options: KnowledgeCacheOptions = {}
): KnowledgeCache {
  const dbName = options.dbName ?? KNOWLEDGE_CACHE_DB_NAME;
  const now = options.now ?? (() => Date.now());
  const openTimeoutMs = positiveOr(
    options.openTimeoutMs,
    KNOWLEDGE_CACHE_DEFAULT_OPEN_TIMEOUT_MS
  );
  const transactionTimeoutMs = positiveOr(
    options.transactionTimeoutMs,
    KNOWLEDGE_CACHE_DEFAULT_TRANSACTION_TIMEOUT_MS
  );
  const persistentBudgetBytes = positiveOr(
    options.persistentBudgetBytes,
    KNOWLEDGE_CACHE_DEFAULT_PERSISTENT_BUDGET_BYTES
  );
  const memoryBudgetBytes = positiveOr(
    options.memoryBudgetBytes,
    KNOWLEDGE_CACHE_DEFAULT_MEMORY_BUDGET_BYTES
  );
  // A record that cannot fit in either backend is rejected up front, so a write never half-succeeds.
  const maxRecordBytes = Math.min(
    positiveOr(options.maxRecordBytes, KNOWLEDGE_CACHE_DEFAULT_MAX_RECORD_BYTES),
    persistentBudgetBytes,
    memoryBudgetBytes
  );
  const maxPendingDeletes = positiveOr(
    options.maxPendingDeletes,
    DEFAULT_MAX_PENDING_DELETES
  );
  // Opt-in: a cache created without a marker never touches localStorage.
  const clearMarker: KnowledgeCacheClearMarker | null =
    options.clearMarker ?? null;

  /**
   * Records that could not be persisted, or all records when IndexedDB is unavailable. Insertion order is
   * recency order (oldest first); an entry is always newer than any IndexedDB copy of the same key.
   */
  const memory = new Map<string, KnowledgeCacheRecord>();
  let memoryBytes = 0;
  /** Keys whose IndexedDB copy must not be served (a delete or a memory eviction that is not applied yet). */
  const pendingDeletes = new Set<string>();
  /** A clear that is not applied yet: no persisted record may be served until it is. */
  let clearPending = false;
  /** The pending clear is also remembered across reloads (the clear marker is stored). */
  let clearMarkerStored = false;
  /** True when an IDBFactory exists, i.e. an older copy of a key could be (or become) reachable on disk. */
  let persistenceAvailable = false;
  let persistentUsage: { bytes: number; records: number } | null = null;

  let db: IDBDatabase | null = null;
  let initPromise: Promise<KnowledgeCacheStatus> | null = null;
  let status: KnowledgeCacheStatus = {
    initialized: false,
    backend: null,
    degradedReason: null,
    lastError: null,
  };
  let tail: Promise<void> = Promise.resolve();

  // ---------------------------------------------------------------------------------------------------
  // Operation queue
  // ---------------------------------------------------------------------------------------------------

  /** Runs `task` after every earlier operation. Never rejects: an unexpected bug degrades to `fallback`. */
  function enqueue<T>(task: () => Promise<T>, fallback: () => T): Promise<T> {
    const run = tail.then(async () => {
      try {
        return await task();
      } catch (error) {
        status = { ...status, lastError: classifyError(error, 'TRANSACTION_FAILED') };
        return fallback();
      }
    });
    tail = run.then(() => undefined);
    return run;
  }

  // ---------------------------------------------------------------------------------------------------
  // Backend state
  // ---------------------------------------------------------------------------------------------------

  function resolveFactory(): IDBFactory | null {
    if (options.factory !== undefined) return options.factory;
    try {
      // Reading the global can itself throw (storage disabled); never touch it at import time.
      return typeof indexedDB !== 'undefined' ? indexedDB : null;
    } catch {
      return null;
    }
  }

  function degrade(reason: KnowledgeCacheErrorInfo) {
    const connection = db;
    db = null;
    if (connection) {
      try {
        connection.close();
      } catch {
        // already closed
      }
    }
    status = {
      ...status,
      initialized: true,
      backend: 'memory',
      degradedReason: reason,
      lastError: reason,
    };
  }

  /** Records a failed IndexedDB operation; a lost or wedged connection switches to memory for good. */
  function handleFailure(
    connection: IDBDatabase,
    error: unknown
  ): KnowledgeCacheErrorInfo {
    const info = classifyError(error, 'TRANSACTION_FAILED');
    if (
      (info.code === 'CONNECTION_LOST' || info.code === 'TIMEOUT') &&
      db === connection
    ) {
      degrade(info);
    } else {
      status = { ...status, lastError: info };
    }
    return info;
  }

  function applyUsage(usage: PersistentUsage) {
    persistentUsage = { bytes: usage.totalBytes, records: usage.recordCount };
  }

  // ---------------------------------------------------------------------------------------------------
  // In-memory fallback (bounded, LRU)
  // ---------------------------------------------------------------------------------------------------

  /**
   * Marks a clear of the persisted records as outstanding and, when it can, remembers that across reloads
   * *before* the clear is attempted — so a clear that fails (or is interrupted) cannot be undone by a reload.
   */
  function requestClear() {
    clearPending = true;
    if (clearMarker?.set()) clearMarkerStored = true;
  }

  /** Hides a key's IndexedDB copy until its removal is applied (bounded; overflow becomes one clear). */
  function tombstone(key: string) {
    if (!persistenceAvailable || clearPending) return;
    pendingDeletes.add(key);
    if (pendingDeletes.size > maxPendingDeletes) {
      pendingDeletes.clear();
      requestClear();
    }
  }

  function memoryRemove(key: string) {
    const existing = memory.get(key);
    if (!existing) return;
    memory.delete(key);
    memoryBytes -= existing.sizeBytes;
  }

  /** Stores a record, evicting least-recently-used entries to stay within the memory budget. */
  function memoryPut(record: KnowledgeCacheRecord): string[] {
    memoryRemove(record.key);
    const evicted: string[] = [];
    for (const [key, candidate] of memory) {
      if (memoryBytes + record.sizeBytes <= memoryBudgetBytes) break;
      memory.delete(key);
      memoryBytes -= candidate.sizeBytes;
      evicted.push(key);
      // This entry may have been shadowing an older persisted copy; make sure that copy cannot reappear.
      tombstone(key);
    }
    memory.set(record.key, record);
    memoryBytes += record.sizeBytes;
    return evicted;
  }

  // ---------------------------------------------------------------------------------------------------
  // Opening
  // ---------------------------------------------------------------------------------------------------

  function openDatabase(factory: IDBFactory): Promise<OpenOutcome> {
    return new Promise((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const finish = (outcome: OpenOutcome) => {
        if (settled) {
          // A late success (after a timeout/blocked/error verdict) must not leak an open connection.
          if (outcome.db) {
            try {
              outcome.db.close();
            } catch {
              // ignore
            }
          }
          return;
        }
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        resolve(outcome);
      };

      let request: IDBOpenDBRequest;
      try {
        request = factory.open(dbName, KNOWLEDGE_CACHE_DB_VERSION);
      } catch (error) {
        finish({ error: classifyError(error, 'OPEN_FAILED') });
        return;
      }

      timer = setTimeout(
        () =>
          finish({
            error: {
              code: 'TIMEOUT',
              message: `Opening IndexedDB database "${dbName}" timed out after ${openTimeoutMs} ms.`,
            },
          }),
        openTimeoutMs
      );

      request.onupgradeneeded = () => {
        try {
          const upgradeDb = request.result;
          if (!upgradeDb.objectStoreNames.contains(KNOWLEDGE_CACHE_STORE_NAME)) {
            const store = upgradeDb.createObjectStore(
              KNOWLEDGE_CACHE_STORE_NAME,
              { keyPath: 'key' }
            );
            // `lastAccessedAt` drives LRU eviction; the others let later stages query by provider/expiry.
            store.createIndex('provider', 'provider');
            store.createIndex('expiresAt', 'expiresAt');
            store.createIndex('lastAccessedAt', 'lastAccessedAt');
          }
        } catch (error) {
          finish({ error: classifyError(error, 'OPEN_FAILED') });
          try {
            request.transaction?.abort();
          } catch {
            // ignore
          }
        }
      };
      request.onsuccess = () => finish({ db: request.result });
      request.onerror = () =>
        finish({ error: classifyError(request.error, 'OPEN_FAILED') });
      request.onblocked = () =>
        finish({
          error: {
            code: 'BLOCKED',
            message: `Opening IndexedDB database "${dbName}" is blocked by another connection.`,
          },
        });
    });
  }

  function attachConnection(connection: IDBDatabase) {
    connection.onversionchange = () => {
      if (db !== connection) return;
      degrade({
        code: 'CONNECTION_LOST',
        message: 'The knowledge cache database was upgraded or deleted by another tab.',
      });
    };
    connection.onclose = () => {
      if (db !== connection) return;
      degrade({
        code: 'CONNECTION_LOST',
        message: 'The browser closed the knowledge cache database connection.',
      });
    };
  }

  function initialize(): Promise<KnowledgeCacheStatus> {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      const factory = resolveFactory();
      persistenceAvailable = factory !== null;
      // A clear that was never confirmed (this page load or an earlier one): nothing already on disk may be
      // served, and the clear is applied before the first operation proceeds.
      if (persistenceAvailable && clearMarker?.isSet()) {
        clearPending = true;
        clearMarkerStored = true;
      }
      if (!factory) {
        degrade({
          code: 'UNAVAILABLE',
          message: 'IndexedDB is not available; using the in-memory knowledge cache.',
        });
        return { ...status };
      }
      const outcome = await openDatabase(factory);
      if (outcome.db) {
        if (!outcome.db.objectStoreNames.contains(KNOWLEDGE_CACHE_STORE_NAME)) {
          try {
            outcome.db.close();
          } catch {
            // ignore
          }
          degrade({
            code: 'OPEN_FAILED',
            message: `Database "${dbName}" has no "${KNOWLEDGE_CACHE_STORE_NAME}" store.`,
          });
          return { ...status };
        }
        db = outcome.db;
        attachConnection(outcome.db);
        status = {
          initialized: true,
          backend: 'indexeddb',
          degradedReason: null,
          lastError: null,
        };
        return { ...status };
      }
      degrade(outcome.error);
      return { ...status };
    })();
    return initPromise;
  }

  // ---------------------------------------------------------------------------------------------------
  // Transactions
  // ---------------------------------------------------------------------------------------------------

  /**
   * Runs `work` in one transaction and resolves with the value passed to `io.setResult` once the transaction
   * has *completed* (so a write is durable when this resolves). Rejects on any failure, including a
   * `TimeoutError` after `transactionTimeoutMs`, in which case the transaction is aborted and every later
   * event for it is ignored — a transaction that finishes late cannot resolve or corrupt anything.
   */
  function runTransaction<R>(
    connection: IDBDatabase,
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore, io: TransactionIo<R>) => void
  ): Promise<R> {
    return new Promise<R>((resolve, reject) => {
      let settled = false;
      let result: R | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let transaction: IDBTransaction;

      const settle = (action: () => void): boolean => {
        if (settled) return false;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        action();
        return true;
      };

      try {
        transaction = connection.transaction(KNOWLEDGE_CACHE_STORE_NAME, mode);
      } catch (error) {
        reject(error);
        return;
      }

      const abort = () => {
        try {
          transaction.abort();
        } catch {
          // already finished
        }
      };
      const fail = (error: unknown) => {
        if (settle(() => reject(error))) abort();
      };

      timer = setTimeout(
        () =>
          fail(
            Object.assign(
              new Error(
                `IndexedDB transaction did not finish within ${transactionTimeoutMs} ms.`
              ),
              { name: 'TimeoutError' }
            )
          ),
        transactionTimeoutMs
      );

      transaction.oncomplete = () => {
        settle(() => resolve(result as R));
      };
      transaction.onerror = () => {
        settle(() =>
          reject(transaction.error ?? new Error('IndexedDB transaction failed.'))
        );
      };
      transaction.onabort = () => {
        settle(() =>
          reject(transaction.error ?? new Error('IndexedDB transaction aborted.'))
        );
      };

      const io: TransactionIo<R> = {
        step<V>(request: IDBRequest<V>, handler: (value: V) => void) {
          request.onsuccess = () => {
            if (settled) return;
            try {
              handler(request.result);
            } catch (error) {
              fail(error);
            }
          };
        },
        setResult(value) {
          result = value;
        },
        fail,
      };

      try {
        work(transaction.objectStore(KNOWLEDGE_CACHE_STORE_NAME), io);
      } catch (error) {
        fail(error);
      }
    });
  }

  /**
   * Loads the accounting record. If it is missing or malformed, rebuilds it with a single pass over the store
   * (dropping records that fail validation). This is the only full scan, and it is a one-off.
   */
  function loadMeta(
    store: IDBObjectStore,
    io: TransactionIo<unknown>,
    next: (meta: KnowledgeCacheMetaRecord, rebuilt: boolean) => void
  ) {
    io.step(store.get(KNOWLEDGE_CACHE_META_KEY), (value: unknown) => {
      if (isMetaRecord(value)) {
        next(value, false);
        return;
      }
      let totalBytes = 0;
      let recordCount = 0;
      io.step(
        store.openCursor(),
        (cursor: IDBCursorWithValue | null) => {
          if (!cursor) {
            next(
              { key: KNOWLEDGE_CACHE_META_KEY, kind: 'meta', totalBytes, recordCount },
              true
            );
            return;
          }
          const primaryKey = String(cursor.primaryKey);
          const stored: unknown = cursor.value;
          if (primaryKey !== KNOWLEDGE_CACHE_META_KEY && isRecordFor(stored, primaryKey)) {
            totalBytes += stored.sizeBytes;
            recordCount += 1;
          } else {
            cursor.delete(); // invalid or incompatible records are unusable; reclaim their space
          }
          cursor.continue();
        }
      );
    });
  }

  /** Persists one record and evicts least-recently-used records until the budget is met, all atomically. */
  function persistRecord(
    connection: IDBDatabase,
    record: KnowledgeCacheRecord
  ): Promise<PersistWriteOutcome> {
    return runTransaction<PersistWriteOutcome>(connection, 'readwrite', (store, io) => {
      loadMeta(store, io, (meta) => {
        io.step(store.get(record.key), (existing: unknown) => {
          let totalBytes =
            meta.totalBytes -
            (existing === undefined ? 0 : sizeOfStored(existing)) +
            record.sizeBytes;
          let recordCount = meta.recordCount + (existing === undefined ? 1 : 0);
          const evicted: string[] = [];

          const finish = () => {
            const next: KnowledgeCacheMetaRecord = {
              ...meta,
              totalBytes: Math.max(0, totalBytes),
              recordCount: Math.max(0, recordCount),
            };
            io.step(store.put(next), () =>
              io.setResult({
                evicted,
                totalBytes: next.totalBytes,
                recordCount: next.recordCount,
              })
            );
          };

          io.step(store.put(record), () => {
            if (totalBytes <= persistentBudgetBytes) {
              finish();
              return;
            }
            io.step(
              store.index('lastAccessedAt').openCursor(),
              (cursor: IDBCursorWithValue | null) => {
                if (!cursor) {
                  finish();
                  return;
                }
                const primaryKey = String(cursor.primaryKey);
                if (primaryKey === record.key) {
                  cursor.continue(); // never evict what we are writing, even on a timestamp tie
                  return;
                }
                totalBytes -= sizeOfStored(cursor.value);
                recordCount -= 1;
                evicted.push(primaryKey);
                cursor.delete();
                if (totalBytes <= persistentBudgetBytes) finish();
                else cursor.continue();
              }
            );
          });
        });
      });
    });
  }

  function persistDeletions(
    connection: IDBDatabase,
    keys: string[]
  ): Promise<PersistentUsage> {
    return runTransaction<PersistentUsage>(connection, 'readwrite', (store, io) => {
      loadMeta(store, io, (meta, rebuilt) => {
        let totalBytes = meta.totalBytes;
        let recordCount = meta.recordCount;

        const finish = () => {
          if (!rebuilt && totalBytes === meta.totalBytes && recordCount === meta.recordCount) {
            io.setResult({ totalBytes, recordCount });
            return;
          }
          const next: KnowledgeCacheMetaRecord = {
            ...meta,
            totalBytes: Math.max(0, totalBytes),
            recordCount: Math.max(0, recordCount),
          };
          io.step(store.put(next), () =>
            io.setResult({ totalBytes: next.totalBytes, recordCount: next.recordCount })
          );
        };

        const deleteAt = (index: number) => {
          if (index >= keys.length) {
            finish();
            return;
          }
          const key = keys[index];
          io.step(store.get(key), (existing: unknown) => {
            if (existing === undefined) {
              deleteAt(index + 1);
              return;
            }
            totalBytes -= sizeOfStored(existing);
            recordCount -= 1;
            io.step(store.delete(key), () => deleteAt(index + 1));
          });
        };
        deleteAt(0);
      });
    });
  }

  /** The accounting record's figures (rebuilding it once if it is missing); never scans a healthy store. */
  function readPersistentUsage(
    connection: IDBDatabase
  ): Promise<PersistentUsage> {
    return runTransaction<PersistentUsage>(connection, 'readwrite', (store, io) => {
      loadMeta(store, io, (meta, rebuilt) => {
        const usage = {
          totalBytes: meta.totalBytes,
          recordCount: meta.recordCount,
        };
        if (!rebuilt) {
          io.setResult(usage);
          return;
        }
        io.step(store.put(meta), () => io.setResult(usage));
      });
    });
  }

  function persistClear(connection: IDBDatabase): Promise<PersistentUsage> {
    return runTransaction<PersistentUsage>(connection, 'readwrite', (store, io) => {
      io.step(store.clear(), () => {
        const empty: KnowledgeCacheMetaRecord = {
          key: KNOWLEDGE_CACHE_META_KEY,
          kind: 'meta',
          totalBytes: 0,
          recordCount: 0,
        };
        io.step(store.put(empty), () =>
          io.setResult({ totalBytes: 0, recordCount: 0 })
        );
      });
    });
  }

  async function readFromDatabase<T>(
    connection: IDBDatabase,
    key: string,
    touch: boolean
  ): Promise<ReadOutcome<T>> {
    const readOnly = () =>
      runTransaction<ReadOutcome<T>>(connection, 'readonly', (store, io) => {
        io.step(store.get(key), (value: unknown) => {
          if (value === undefined) io.setResult({ kind: 'absent' });
          else if (isRecordFor(value, key)) {
            io.setResult({ kind: 'hit', record: value as KnowledgeCacheRecord<T> });
          } else io.setResult({ kind: 'incompatible' });
        });
      });
    if (!touch) return readOnly();

    // Read-and-touch in ONE readwrite transaction so a concurrent write can never be overwritten by a
    // stale copy. If touching fails (e.g. quota), fall back to a plain read: a hit must not become a miss.
    try {
      return await runTransaction<ReadOutcome<T>>(connection, 'readwrite', (store, io) => {
        io.step(store.get(key), (value: unknown) => {
          if (value === undefined) {
            io.setResult({ kind: 'absent' });
            return;
          }
          if (!isRecordFor(value, key)) {
            io.setResult({ kind: 'incompatible' });
            return;
          }
          const touched = { ...value, lastAccessedAt: now() };
          io.step(store.put(touched), () =>
            io.setResult({ kind: 'hit', record: touched as KnowledgeCacheRecord<T> })
          );
        });
      });
    } catch (error) {
      const { code } = classifyError(error, 'TRANSACTION_FAILED');
      // A lost or wedged connection will not answer a retry either.
      if (code === 'CONNECTION_LOST' || code === 'TIMEOUT') throw error;
      return readOnly();
    }
  }

  /**
   * Applies outstanding removals (a failed clear, then failed deletes) before any other work. Resolves `false`
   * only when a transaction was attempted and failed; with no connection there is nothing to attempt, and the
   * removals stay pending until the cache is reopened.
   */
  async function flushPending(): Promise<boolean> {
    const connection = db;
    if (!connection || (!clearPending && pendingDeletes.size === 0)) return true;
    try {
      if (clearPending) {
        applyUsage(await persistClear(connection));
        clearPending = false;
        pendingDeletes.clear();
        // The clear is on disk now: the reminder has done its job. (If it cannot be removed, the next load
        // simply clears again — never a stale record, at worst an empty cache.)
        if (clearMarker?.remove()) clearMarkerStored = false;
      } else {
        const keys = [...pendingDeletes];
        applyUsage(await persistDeletions(connection, keys));
        for (const key of keys) pendingDeletes.delete(key);
      }
      return true;
    } catch (error) {
      handleFailure(connection, error);
      return false;
    }
  }

  // ---------------------------------------------------------------------------------------------------
  // Operations
  // ---------------------------------------------------------------------------------------------------

  const notFound: KnowledgeCacheLookup<never> = {
    status: 'missing',
    reason: 'not-found',
  };

  function classifyRecord<T>(
    record: KnowledgeCacheRecord<T>
  ): KnowledgeCacheLookup<T> {
    return {
      status: getKnowledgeCacheFreshness(record, now()),
      record,
    };
  }

  async function lookupTask<T>(
    key: string,
    touch: boolean
  ): Promise<KnowledgeCacheLookup<T>> {
    if (typeof key !== 'string' || key.length === 0 || isReservedKey(key)) {
      return notFound;
    }
    await initialize();
    await flushPending();

    const inMemory = memory.get(key);
    if (inMemory) {
      if (touch) {
        inMemory.lastAccessedAt = now();
        memory.delete(key); // re-insert: most recently used goes last
        memory.set(key, inMemory);
      }
      return classifyRecord(structuredClone(inMemory) as KnowledgeCacheRecord<T>);
    }
    // A removal that IndexedDB has not applied yet must not let the older copy come back.
    if (clearPending || pendingDeletes.has(key)) return notFound;

    const connection = db;
    if (!connection) return notFound;
    try {
      const outcome = await readFromDatabase<T>(connection, key, touch);
      if (outcome.kind === 'hit') return classifyRecord(outcome.record);
      return {
        status: 'missing',
        reason: outcome.kind === 'incompatible' ? 'incompatible-schema' : 'not-found',
      };
    } catch (error) {
      handleFailure(connection, error);
      return { status: 'missing', reason: 'read-failed' };
    }
  }

  async function writeTask<T>(
    input: KnowledgeCacheWriteInput<T>
  ): Promise<KnowledgeCacheWriteResult<T>> {
    const invalid = (
      code: KnowledgeCacheErrorCode,
      message: string
    ): KnowledgeCacheWriteResult<T> => ({ ok: false, error: { code, message } });

    if (typeof input?.key !== 'string' || input.key.trim().length === 0) {
      return invalid('INVALID_INPUT', 'A cache key must be a non-empty string.');
    }
    if (isReservedKey(input.key)) {
      return invalid('INVALID_INPUT', 'Cache keys must not start with a NUL character.');
    }
    if (
      input.ttlMs !== undefined &&
      (!Number.isFinite(input.ttlMs) || input.ttlMs < 0)
    ) {
      return invalid('INVALID_INPUT', 'ttlMs must be a finite, non-negative number.');
    }
    if (
      input.expiresAt !== undefined &&
      input.expiresAt !== null &&
      !Number.isFinite(input.expiresAt)
    ) {
      return invalid('INVALID_INPUT', 'expiresAt must be a finite number or null.');
    }

    // Detach from the caller's object (also validates that the payload is storable at all).
    let payloadCopy: T;
    try {
      payloadCopy = structuredClone(input.payload);
    } catch (error) {
      return invalid(
        'INVALID_PAYLOAD',
        error instanceof Error
          ? `Payload cannot be cached: ${error.message}`
          : 'Payload cannot be cached.'
      );
    }

    const sizeBytes = estimateKnowledgeCacheRecordSize(input.key, payloadCopy);
    if (sizeBytes > maxRecordBytes) {
      return invalid(
        'RECORD_TOO_LARGE',
        `Record "${input.key}" is about ${sizeBytes} bytes; the limit is ${maxRecordBytes}.`
      );
    }

    const timestamp = now();
    const record: KnowledgeCacheRecord<T> = {
      key: input.key,
      provider: input.provider,
      dataType: input.dataType,
      payload: input.payload,
      schemaVersion: KNOWLEDGE_CACHE_SCHEMA_VERSION,
      createdAt: timestamp,
      expiresAt:
        input.expiresAt !== undefined
          ? input.expiresAt
          : input.ttlMs !== undefined
            ? timestamp + input.ttlMs
            : null,
      lastAccessedAt: timestamp,
      sizeBytes,
    };
    const stored: KnowledgeCacheRecord = { ...record, payload: payloadCopy };

    await initialize();
    await flushPending();

    const connection = db;
    if (connection && !clearPending) {
      try {
        const outcome = await persistRecord(connection, stored);
        applyUsage(outcome);
        memoryRemove(input.key); // storage is now the newest copy
        pendingDeletes.delete(input.key); // ...and it replaced whatever was awaiting removal
        status = { ...status, lastError: null };
        return {
          ok: true,
          record,
          backend: 'indexeddb',
          error: null,
          evictedKeys: outcome.evicted,
        };
      } catch (error) {
        const info = handleFailure(connection, error);
        return {
          ok: true,
          record,
          backend: 'memory',
          error: info,
          evictedKeys: memoryPut(stored),
        };
      }
    }

    // No usable connection, or a pending clear that must not be undone by new persisted data.
    const reason: KnowledgeCacheErrorInfo | null =
      status.degradedReason ??
      (clearPending
        ? {
            code: 'TRANSACTION_FAILED',
            message: 'A pending cache clear has not been applied yet; the record is held in memory.',
          }
        : null);
    return {
      ok: true,
      record,
      backend: 'memory',
      error: reason,
      evictedKeys: memoryPut(stored),
    };
  }

  async function deleteTask(key: string): Promise<boolean> {
    if (typeof key !== 'string' || key.length === 0 || isReservedKey(key)) {
      return true;
    }
    await initialize();
    memoryRemove(key);
    tombstone(key); // hide the persisted copy first, so a failed delete cannot expose it
    return flushPending();
  }

  async function clearTask(): Promise<boolean> {
    await initialize();
    memory.clear();
    memoryBytes = 0;
    pendingDeletes.clear(); // subsumed by the clear
    if (persistenceAvailable) requestClear();
    await flushPending();
    // Only "applied" counts as success: with no connection to apply it on, or a failed transaction, the clear is
    // still outstanding (everything reads as missing, and the clear marker covers a reload).
    return !clearPending;
  }

  async function refreshUsageTask(): Promise<KnowledgeCacheUsage> {
    await initialize();
    await flushPending();
    const connection = db;
    if (connection && !clearPending) {
      try {
        applyUsage(await readPersistentUsage(connection));
      } catch (error) {
        handleFailure(connection, error);
      }
    }
    return getUsage();
  }

  function getUsage(): KnowledgeCacheUsage {
    return {
      persistentBudgetBytes,
      memoryBudgetBytes,
      maxRecordBytes,
      persistentBytes: persistentUsage?.bytes ?? null,
      persistentRecords: persistentUsage?.records ?? null,
      memoryBytes,
      memoryRecords: memory.size,
      pendingDeletes: pendingDeletes.size,
      clearPending,
      clearDurable: clearPending && clearMarkerStored,
    };
  }

  function close() {
    const connection = db;
    db = null;
    initPromise = null;
    status = { initialized: false, backend: null, degradedReason: null, lastError: null };
    if (connection) {
      try {
        connection.close();
      } catch {
        // already closed
      }
    }
  }

  const lookup = <T = unknown>(
    key: string,
    lookupOptions: { touch?: boolean } = {}
  ): Promise<KnowledgeCacheLookup<T>> =>
    enqueue(
      () => lookupTask<T>(key, lookupOptions.touch !== false),
      (): KnowledgeCacheLookup<T> => ({ status: 'missing', reason: 'read-failed' })
    );

  return {
    initialize,
    getStatus: () => ({ ...status }),
    getUsage,
    refreshUsage: () => enqueue(refreshUsageTask, getUsage),
    lookup,
    read: async <T = unknown>(
      key: string,
      readOptions: { touch?: boolean } = {}
    ): Promise<KnowledgeCacheRecord<T> | null> => {
      const result = await lookup<T>(key, readOptions);
      return result.status === 'missing' ? null : result.record;
    },
    write: <T = unknown>(input: KnowledgeCacheWriteInput<T>) =>
      enqueue(
        () => writeTask<T>(input),
        (): KnowledgeCacheWriteResult<T> => ({
          ok: false,
          error: { code: 'TRANSACTION_FAILED', message: 'The cache write failed unexpectedly.' },
        })
      ),
    delete: (key: string) => enqueue(() => deleteTask(key), () => false),
    clear: () => enqueue(clearTask, () => false),
    close,
  };
}

let sharedCache: KnowledgeCache | null = null;

/** Lazily created shared instance for providers; creating it has no side effects until first use. */
export function getKnowledgeCache(): KnowledgeCache {
  sharedCache ??= createKnowledgeCache({
    clearMarker: createLocalStorageClearMarker(),
  });
  return sharedCache;
}
