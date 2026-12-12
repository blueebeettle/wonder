/**
 * A small, deterministic in-memory IndexedDB double for tests (Node has no `indexedDB`).
 *
 * It implements just the surface `knowledgeCache.ts` uses — open/upgrade, one object store with a key path,
 * indexes, get/put/delete/clear, store and index cursors, transactions with rollback, and the connection
 * events — plus failure injection so error paths can be tested without any timing dependence. Events are
 * delivered in microtasks, in the same order a real implementation would.
 *
 * Failure injection
 *  - `failNext(op, kind)`   one-shot, consumed by the next matching operation
 *  - `failAlways(op, kind)` sticky until `heal()`
 *  - kinds: `error`, `quota`, `abort`, `throw`, and `hang` (the request never completes until `releaseHung()`)
 *  - `abortIgnored = true` makes `transaction.abort()` a no-op, to model a transaction that cannot be stopped
 *
 * Not a general IndexedDB implementation: no key ranges or directions, and versioning only as far as needed
 * to exercise open/upgrade/downgrade.
 */

type Handler = ((event: any) => void) | null;

export type FakeOpenBehavior = 'ok' | 'throw' | 'error' | 'blocked' | 'hang';
export type FakeOperation =
  | 'transaction'
  | 'get'
  | 'put'
  | 'delete'
  | 'clear'
  | 'cursor';
export type FakeFailureKind =
  | 'error' //  request fails -> transaction error + abort
  | 'quota' //  request fails with QuotaExceededError -> abort
  | 'abort' //  transaction aborts with no request error
  | 'throw' //  the call itself throws synchronously (InvalidStateError for `transaction`)
  | 'hang'; //  the request never completes until `releaseHung()`

interface FakeIndexState {
  name: string;
  keyPath: string;
}

interface FakeStoreState {
  keyPath: string;
  records: Map<string, unknown>;
  indexes: FakeIndexState[];
}

interface FakeDatabaseState {
  version: number;
  stores: Map<string, FakeStoreState>;
}

interface CursorEntry {
  primaryKey: string;
  key: unknown;
}

function domError(name: string, message: string): Error {
  return new DOMException(message, name);
}

function compareKeys(a: unknown, b: unknown): number {
  const rank = (value: unknown) => (typeof value === 'number' ? 0 : 1);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if ((a as number | string) < (b as number | string)) return -1;
  if ((a as number | string) > (b as number | string)) return 1;
  return 0;
}

class FakeRequest {
  result: any = undefined;
  error: unknown = null;
  onsuccess: Handler = null;
  onerror: Handler = null;
  readyState: 'pending' | 'done' = 'pending';

  resolveWith(value: unknown) {
    this.result = value;
    this.readyState = 'done';
    this.onsuccess?.({ target: this });
  }
}

class FakeTransaction {
  oncomplete: Handler = null;
  onerror: Handler = null;
  onabort: Handler = null;
  error: unknown = null;

  private readonly owner: FakeIndexedDb;
  private readonly mode: string;
  private readonly storeState: FakeStoreState;
  private pending = 0;
  private finished = false;
  private undo: Array<() => void> = [];

  constructor(owner: FakeIndexedDb, mode: string, storeState: FakeStoreState) {
    this.owner = owner;
    this.mode = mode;
    this.storeState = storeState;
    queueMicrotask(() => this.maybeComplete());
  }

  objectStore(): FakeObjectStore {
    return new FakeObjectStore(this, this.storeState);
  }

  abort() {
    if (this.owner.abortIgnored) return;
    if (this.finished) throw domError('InvalidStateError', 'Transaction already finished.');
    this.fail(domError('AbortError', 'Transaction aborted.'), null);
  }

  assertWritable() {
    if (this.mode !== 'readwrite') {
      throw domError('ReadOnlyError', 'The transaction is read-only.');
    }
  }

  recordUndo(undo: () => void) {
    this.undo.push(undo);
  }

  recordCursor(kind: 'open' | 'step') {
    if (kind === 'open') this.owner.stats.cursorOpens += 1;
    else this.owner.stats.cursorSteps += 1;
  }

  /** Queue one request. Pass an existing request to deliver another result on it (cursor `continue`). */
  schedule(op: FakeOperation, run: () => unknown, request = new FakeRequest()): FakeRequest {
    const failure = this.owner.takeFailure(op);
    if (failure === 'throw') {
      throw domError('InvalidStateError', `Injected synchronous ${op} failure.`);
    }
    this.pending += 1;
    const execute = () => {
      if (this.finished) return;
      if (failure === 'abort') {
        this.pending -= 1;
        this.fail(domError('AbortError', `Injected ${op} abort.`), null);
        return;
      }
      if (failure === 'error' || failure === 'quota') {
        this.pending -= 1;
        this.fail(
          failure === 'quota'
            ? domError('QuotaExceededError', 'Injected quota exceeded.')
            : domError('UnknownError', `Injected ${op} failure.`),
          request
        );
        return;
      }
      try {
        request.resolveWith(run());
      } catch (error) {
        this.pending -= 1;
        this.fail(error, request);
        return;
      }
      this.pending -= 1;
      queueMicrotask(() => this.maybeComplete());
    };
    if (failure === 'hang') this.owner.hung.push(execute);
    else queueMicrotask(execute);
    return request;
  }

  private maybeComplete() {
    if (this.finished || this.pending > 0) return;
    this.finished = true;
    this.oncomplete?.({ target: this });
  }

  private fail(error: unknown, request: FakeRequest | null) {
    if (this.finished) return;
    this.finished = true;
    this.error = error;
    for (const undo of this.undo.reverse()) undo();
    if (request) {
      request.error = error;
      request.readyState = 'done';
      request.onerror?.({ target: request, preventDefault() {} });
    }
    this.onerror?.({ target: request ?? this });
    this.onabort?.({ target: this });
  }
}

class FakeCursor {
  readonly key: unknown;
  readonly primaryKey: string;

  private readonly store: FakeObjectStore;
  private readonly request: FakeRequest;
  private readonly entries: CursorEntry[];
  private readonly position: number;

  constructor(store: FakeObjectStore, request: FakeRequest, entries: CursorEntry[], position: number) {
    this.store = store;
    this.request = request;
    this.entries = entries;
    this.position = position;
    this.key = entries[position].key;
    this.primaryKey = entries[position].primaryKey;
  }

  get value() {
    return structuredClone(this.store.readValue(this.primaryKey));
  }

  continue() {
    this.store.advance(this.request, this.entries, this.position + 1);
  }

  delete() {
    return this.store.deleteRequest(this.primaryKey);
  }
}

class FakeObjectStore {
  private readonly tx: FakeTransaction;
  private readonly state: FakeStoreState;

  constructor(tx: FakeTransaction, state: FakeStoreState) {
    this.tx = tx;
    this.state = state;
  }

  get indexNames() {
    const names = this.state.indexes.map((index) => index.name);
    return { contains: (name: string) => names.includes(name) };
  }

  createIndex(name: string, keyPath: string = name) {
    this.state.indexes.push({ name, keyPath });
    return {};
  }

  index(name: string) {
    if (!this.state.indexes.some((index) => index.name === name)) {
      throw domError('NotFoundError', `No index named ${name}.`);
    }
    return { openCursor: () => this.cursorOver(name) };
  }

  openCursor() {
    return this.cursorOver(null);
  }

  get(key: unknown) {
    this.assertKey(key);
    return this.tx.schedule('get', () => {
      const value = this.state.records.get(key as string);
      return value === undefined ? undefined : structuredClone(value);
    });
  }

  put(value: unknown) {
    this.tx.assertWritable();
    const cloned = structuredClone(value) as Record<string, unknown>; // may throw DataCloneError (sync, like IDB)
    const key = cloned[this.state.keyPath];
    this.assertKey(key);
    return this.tx.schedule('put', () => {
      const had = this.state.records.has(key as string);
      const previous = this.state.records.get(key as string);
      this.state.records.set(key as string, cloned);
      this.tx.recordUndo(() => {
        if (had) this.state.records.set(key as string, previous);
        else this.state.records.delete(key as string);
      });
      return key;
    });
  }

  delete(key: unknown) {
    this.tx.assertWritable();
    this.assertKey(key);
    return this.deleteRequest(key as string);
  }

  clear() {
    this.tx.assertWritable();
    return this.tx.schedule('clear', () => {
      const snapshot = new Map(this.state.records);
      this.state.records.clear();
      this.tx.recordUndo(() => {
        for (const [k, v] of snapshot) this.state.records.set(k, v);
      });
      return undefined;
    });
  }

  // --- internals shared with FakeCursor -------------------------------------------------------------

  readValue(primaryKey: string) {
    return this.state.records.get(primaryKey);
  }

  deleteRequest(primaryKey: string) {
    this.tx.assertWritable();
    return this.tx.schedule('delete', () => {
      const had = this.state.records.has(primaryKey);
      const previous = this.state.records.get(primaryKey);
      this.state.records.delete(primaryKey);
      this.tx.recordUndo(() => {
        if (had) this.state.records.set(primaryKey, previous);
      });
      return undefined;
    });
  }

  advance(request: FakeRequest, entries: CursorEntry[], position: number) {
    this.tx.schedule('cursor', () => this.cursorAt(request, entries, position), request);
  }

  private cursorOver(indexName: string | null): FakeRequest {
    this.tx.recordCursor('open');
    const entries = this.buildEntries(indexName);
    const request = new FakeRequest();
    return this.tx.schedule('cursor', () => this.cursorAt(request, entries, 0), request);
  }

  private cursorAt(request: FakeRequest, entries: CursorEntry[], from: number): FakeCursor | null {
    this.tx.recordCursor('step');
    let position = from;
    // Skip entries deleted since the cursor was opened, as a live cursor would.
    while (position < entries.length && !this.state.records.has(entries[position].primaryKey)) {
      position += 1;
    }
    return position < entries.length ? new FakeCursor(this, request, entries, position) : null;
  }

  /** Index order is (index key, primary key); records without a valid index key are not indexed. */
  private buildEntries(indexName: string | null): CursorEntry[] {
    const keyPath =
      indexName === null
        ? this.state.keyPath
        : (this.state.indexes.find((index) => index.name === indexName) as FakeIndexState).keyPath;
    const entries: CursorEntry[] = [];
    for (const [primaryKey, value] of this.state.records) {
      if (indexName === null) {
        entries.push({ primaryKey, key: primaryKey });
        continue;
      }
      const key = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[keyPath] : undefined;
      if (typeof key === 'number' || typeof key === 'string') entries.push({ primaryKey, key });
    }
    return entries.sort(
      (a, b) => compareKeys(a.key, b.key) || compareKeys(a.primaryKey, b.primaryKey)
    );
  }

  private assertKey(key: unknown) {
    if (typeof key !== 'string' || key.length === 0) {
      throw domError('DataError', 'The key is not a valid IndexedDB key.');
    }
  }
}

class FakeDatabase {
  onversionchange: Handler = null;
  onclose: Handler = null;
  closed = false;

  private readonly owner: FakeIndexedDb;
  private readonly state: FakeDatabaseState;
  readonly name: string;

  constructor(owner: FakeIndexedDb, name: string, state: FakeDatabaseState) {
    this.owner = owner;
    this.name = name;
    this.state = state;
  }

  get version() {
    return this.state.version;
  }

  get objectStoreNames() {
    const names = this.state.stores;
    return { contains: (name: string) => names.has(name) };
  }

  createObjectStore(name: string, options: { keyPath: string }) {
    const store: FakeStoreState = { keyPath: options.keyPath, records: new Map(), indexes: [] };
    this.state.stores.set(name, store);
    // Upgrade-time store handle: index creation only needs the shared state.
    return new FakeObjectStore(new FakeTransaction(this.owner, 'versionchange', store), store);
  }

  transaction(storeName: string, mode: string = 'readonly') {
    if (this.owner.takeFailure('transaction') === 'throw') {
      throw domError('InvalidStateError', 'Injected: the database connection is closing.');
    }
    if (this.closed) throw domError('InvalidStateError', 'The database connection is closed.');
    const store = this.state.stores.get(storeName);
    if (!store) throw domError('NotFoundError', `No object store named ${storeName}.`);
    return new FakeTransaction(this.owner, mode, store);
  }

  close() {
    this.closed = true;
  }

  /** Test hook: another tab upgraded/deleted the database. */
  simulateVersionChange() {
    this.onversionchange?.({ target: this });
  }

  /** Test hook: the browser dropped the connection. */
  simulateUnexpectedClose() {
    this.closed = true;
    this.onclose?.({ target: this });
  }
}

class FakeOpenRequest {
  result: any = undefined;
  error: unknown = null;
  transaction: { abort(): void } | null = null;
  onsuccess: Handler = null;
  onerror: Handler = null;
  onupgradeneeded: Handler = null;
  onblocked: Handler = null;
}

export class FakeIndexedDb {
  openBehavior: FakeOpenBehavior = 'ok';
  /** When true, `transaction.abort()` does nothing (a transaction that cannot be stopped). */
  abortIgnored = false;
  /** Every database name passed to `open`, in order. */
  readonly openedNames: string[] = [];
  /** Connections handed out, so tests can drive connection-level events. */
  readonly connections: FakeDatabase[] = [];
  /** Cursor activity, to prove reads and writes do not scan the store. */
  readonly stats = { cursorOpens: 0, cursorSteps: 0 };
  /** Operations parked by `hang` failures. */
  readonly hung: Array<() => void> = [];

  private readonly databases = new Map<string, FakeDatabaseState>();
  private failures: Array<{ op: FakeOperation; kind: FakeFailureKind }> = [];
  private readonly sticky = new Map<FakeOperation, FakeFailureKind>();

  /** Queue a one-shot failure for the next matching operation. */
  failNext(op: FakeOperation, kind: FakeFailureKind = 'error') {
    this.failures.push({ op, kind });
  }

  /** Fail every matching operation until `heal()`. */
  failAlways(op: FakeOperation, kind: FakeFailureKind = 'error') {
    this.sticky.set(op, kind);
  }

  /** Remove all queued and sticky failures. */
  heal() {
    this.failures = [];
    this.sticky.clear();
  }

  /** Let every operation parked by a `hang` failure finish normally (if its transaction is still alive). */
  releaseHung() {
    for (const job of this.hung.splice(0)) job();
  }

  takeFailure(op: FakeOperation): FakeFailureKind | null {
    const index = this.failures.findIndex((f) => f.op === op);
    if (index !== -1) {
      const [failure] = this.failures.splice(index, 1);
      return failure.kind;
    }
    return this.sticky.get(op) ?? null;
  }

  /** Test setup: pre-create a database (e.g. an unrelated one, or one with a missing store). */
  createDatabase(name: string, version: number, stores: Record<string, { keyPath: string }> = {}) {
    const state: FakeDatabaseState = { version, stores: new Map() };
    for (const [storeName, { keyPath }] of Object.entries(stores)) {
      state.stores.set(storeName, { keyPath, records: new Map(), indexes: [] });
    }
    this.databases.set(name, state);
  }

  /** Test inspection: raw stored values, bypassing the cache service. */
  rawRecords(dbName: string, storeName: string): Map<string, unknown> {
    const store = this.databases.get(dbName)?.stores.get(storeName);
    if (!store) throw new Error(`No store ${dbName}/${storeName}`);
    return store.records;
  }

  rawIndexes(dbName: string, storeName: string): string[] {
    const store = this.databases.get(dbName)?.stores.get(storeName);
    if (!store) throw new Error(`No store ${dbName}/${storeName}`);
    return store.indexes.map((index) => index.name);
  }

  hasDatabase(name: string) {
    return this.databases.has(name);
  }

  databaseVersion(name: string) {
    return this.databases.get(name)?.version;
  }

  open(name: string, version = 1) {
    this.openedNames.push(name);
    if (this.openBehavior === 'throw') {
      throw domError('SecurityError', 'IndexedDB is disabled in this context.');
    }
    const request = new FakeOpenRequest();
    if (this.openBehavior === 'hang') return request;

    queueMicrotask(() => {
      if (this.openBehavior === 'error') {
        request.error = domError('UnknownError', 'Injected open failure.');
        request.onerror?.({ target: request, preventDefault() {} });
        return;
      }
      if (this.openBehavior === 'blocked') {
        request.onblocked?.({ target: request });
        // A real implementation may still succeed later; the cache must not use that connection.
        queueMicrotask(() => this.finishOpen(name, version, request));
        return;
      }
      this.finishOpen(name, version, request);
    });
    return request;
  }

  private finishOpen(name: string, version: number, request: FakeOpenRequest) {
    let state = this.databases.get(name);
    if (state && state.version > version) {
      request.error = domError('VersionError', 'The requested version is lower than the existing one.');
      request.onerror?.({ target: request, preventDefault() {} });
      return;
    }
    const oldVersion = state?.version ?? 0;
    const connection = (s: FakeDatabaseState) => {
      const db = new FakeDatabase(this, name, s);
      this.connections.push(db);
      return db;
    };
    if (!state || state.version < version) {
      state = state ?? { version, stores: new Map() };
      state.version = version;
      this.databases.set(name, state);
      request.result = connection(state);
      request.transaction = { abort: () => this.databases.delete(name) };
      request.onupgradeneeded?.({ target: request, oldVersion, newVersion: version });
    } else {
      request.result = connection(state);
    }
    request.onsuccess?.({ target: request });
  }
}
