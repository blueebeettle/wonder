import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildKnowledgeCacheKey,
  createKnowledgeCache,
  getKnowledgeCache,
  estimateKnowledgeCacheRecordSize,
  estimateKnowledgeCacheSize,
  getKnowledgeCacheFreshness,
  isKnowledgeCacheRecordExpired,
  KNOWLEDGE_CACHE_DB_NAME,
  KNOWLEDGE_CACHE_DB_VERSION,
  KNOWLEDGE_CACHE_SCHEMA_VERSION,
  KNOWLEDGE_CACHE_META_KEY,
  KNOWLEDGE_CACHE_STORE_NAME,
  type KnowledgeCacheErrorCode,
  type KnowledgeCacheLookup,
  type KnowledgeCacheOptions,
  type KnowledgeCacheRecord,
  type KnowledgeCacheWriteInput,
  type KnowledgeCacheWriteResult,
} from '../src/services/knowledge/knowledgeCache.ts';
import { FakeIndexedDb } from './helpers/fakeIndexedDb.ts';

const NAME = KNOWLEDGE_CACHE_DB_NAME;
const STORE = KNOWLEDGE_CACHE_STORE_NAME;

// ---------------------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------------------

function setup(overrides: KnowledgeCacheOptions = {}) {
  const fake = new FakeIndexedDb();
  const clock = { t: 1_000 };
  const cache = createKnowledgeCache({
    factory: fake as unknown as IDBFactory,
    now: () => clock.t,
    ...overrides,
  });
  return { fake, clock, cache };
}

function sample(
  overrides: Partial<KnowledgeCacheWriteInput<unknown>> = {}
): KnowledgeCacheWriteInput<unknown> {
  return {
    key: buildKnowledgeCacheKey('wikipedia', 'topic-summary', 'Ada Lovelace'),
    provider: 'wikipedia',
    dataType: 'topic-summary',
    payload: { title: 'Ada Lovelace', nested: { years: [1815, 1852] } },
    ...overrides,
  };
}

function okResult<T>(result: KnowledgeCacheWriteResult<T>) {
  assert.equal(result.ok, true, 'write should succeed');
  return result as Extract<KnowledgeCacheWriteResult<T>, { ok: true }>;
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Raw stored cache records, excluding the reserved storage-accounting record. */
function dataRecords(fake: FakeIndexedDb) {
  return new Map([...fake.rawRecords(NAME, STORE)].filter(([key]) => key !== KNOWLEDGE_CACHE_META_KEY));
}

async function withLocalStorageGuard(run: () => Promise<void>) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const accessed: string[] = [];
  const record = (prop: string | symbol) => {
    accessed.push(String(prop));
  };
  const guard = new Proxy(
    {},
    {
      get: (_t, p) => (record(p), undefined),
      set: (_t, p) => (record(p), true),
      has: (_t, p) => (record(p), false),
      deleteProperty: (_t, p) => (record(p), true),
      ownKeys: () => (record('ownKeys'), []),
    }
  );
  Object.defineProperty(globalThis, 'localStorage', {
    value: guard,
    configurable: true,
    writable: true,
  });
  try {
    await run();
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete (globalThis as Record<string, unknown>).localStorage;
  }
  assert.deepEqual(accessed, [], 'the cache must never touch localStorage');
}

// ---------------------------------------------------------------------------------------------------------
// Initialization & schema
// ---------------------------------------------------------------------------------------------------------

test('initialize opens only the dedicated database and creates the store and indexes', async () => {
  const { fake, cache } = setup();
  assert.deepEqual(cache.getStatus(), {
    initialized: false,
    backend: null,
    degradedReason: null,
    lastError: null,
  });

  const status = await cache.initialize();
  assert.deepEqual(status, {
    initialized: true,
    backend: 'indexeddb',
    degradedReason: null,
    lastError: null,
  });
  assert.deepEqual(fake.openedNames, [NAME]);
  assert.equal(fake.databaseVersion(NAME), KNOWLEDGE_CACHE_DB_VERSION);
  assert.deepEqual(fake.rawIndexes(NAME, STORE).sort(), ['expiresAt', 'lastAccessedAt', 'provider']);
});

test('concurrent first use opens the database exactly once', async () => {
  const { fake, cache } = setup();
  await Promise.all([cache.initialize(), cache.initialize(), cache.read('x'), cache.write(sample())]);
  assert.equal(fake.openedNames.length, 1);
  assert.equal(fake.connections.length, 1);
});

// ---------------------------------------------------------------------------------------------------------
// Basic operations
// ---------------------------------------------------------------------------------------------------------

test('write then read round-trips a fully typed record', async () => {
  const { fake, clock, cache } = setup();
  const input = sample({ ttlMs: 60_000 });
  const written = okResult(await cache.write(input));

  const expected = {
    key: input.key,
    provider: 'wikipedia',
    dataType: 'topic-summary',
    payload: input.payload,
    schemaVersion: KNOWLEDGE_CACHE_SCHEMA_VERSION,
    createdAt: 1_000,
    expiresAt: 61_000,
    lastAccessedAt: 1_000,
    sizeBytes: estimateKnowledgeCacheRecordSize(input.key, input.payload),
  };
  assert.ok(expected.sizeBytes > 0);
  assert.equal(written.backend, 'indexeddb');
  assert.equal(written.error, null);
  assert.deepEqual(written.record, expected);
  assert.deepEqual(fake.rawRecords(NAME, STORE).get(input.key), expected, 'persisted as typed');

  clock.t = 1_000; // unchanged clock → touch writes the same lastAccessedAt
  assert.deepEqual(await cache.read(input.key), expected);
  assert.equal(await cache.read('wikipedia:topic-summary:missing'), null);
});

test('expiry input: default is "never", ttl is relative to now, explicit expiresAt wins', async () => {
  const { clock, cache } = setup();
  clock.t = 10_000;
  assert.equal(okResult(await cache.write(sample({ key: 'a' }))).record.expiresAt, null);
  assert.equal(okResult(await cache.write(sample({ key: 'b', ttlMs: 500 }))).record.expiresAt, 10_500);
  assert.equal(okResult(await cache.write(sample({ key: 'c', ttlMs: 500, expiresAt: 99 }))).record.expiresAt, 99);
  assert.equal(okResult(await cache.write(sample({ key: 'd', ttlMs: 500, expiresAt: null }))).record.expiresAt, null);
});

test('read refreshes lastAccessedAt (persisted); touch:false leaves it alone', async () => {
  const { fake, clock, cache } = setup();
  const input = sample();
  await cache.write(input);

  clock.t = 2_000;
  const peeked = await cache.read(input.key, { touch: false });
  assert.equal(peeked?.lastAccessedAt, 1_000);
  assert.equal((fake.rawRecords(NAME, STORE).get(input.key) as { lastAccessedAt: number }).lastAccessedAt, 1_000);

  const touched = await cache.read(input.key);
  assert.equal(touched?.lastAccessedAt, 2_000);
  assert.equal(touched?.createdAt, 1_000, 'creation time is never changed by a read');
  assert.equal((fake.rawRecords(NAME, STORE).get(input.key) as { lastAccessedAt: number }).lastAccessedAt, 2_000);
});

test('writing an existing key replaces it; delete removes one key; clear removes only this cache', async () => {
  const { fake, clock, cache } = setup();
  fake.createDatabase('unrelated-app', 3, { items: { keyPath: 'id' } });
  fake.rawRecords('unrelated-app', 'items').set('1', { id: '1', value: 'keep me' });

  await cache.write(sample({ key: 'k1', payload: 'v1' }));
  clock.t = 5_000;
  await cache.write(sample({ key: 'k1', payload: 'v2' }));
  await cache.write(sample({ key: 'k2', payload: 'other' }));

  const replaced = await cache.read('k1');
  assert.equal(replaced?.payload, 'v2');
  assert.equal(replaced?.createdAt, 5_000, 'a replaced record is a fresh record');
  assert.equal(dataRecords(fake).size, 2);

  assert.equal(await cache.delete('k1'), true);
  assert.equal(await cache.read('k1'), null);
  assert.equal(await cache.delete('never-existed'), true, 'deleting a missing key is not a failure');
  assert.equal((await cache.read('k2'))?.payload, 'other');

  assert.equal(await cache.clear(), true);
  assert.equal(dataRecords(fake).size, 0);
  assert.equal(await cache.read('k2'), null);
  assert.deepEqual(fake.rawRecords('unrelated-app', 'items').get('1'), { id: '1', value: 'keep me' });
});

test('records persist across cache instances sharing one IndexedDB (a page reload)', async () => {
  const { fake, cache } = setup();
  const input = sample();
  await cache.write(input);
  cache.close();

  const reloaded = createKnowledgeCache({ factory: fake as unknown as IDBFactory, now: () => 9_999 });
  const record = await reloaded.read(input.key, { touch: false });
  assert.deepEqual(record?.payload, input.payload);
  assert.equal(record?.createdAt, 1_000);
  assert.equal(fake.databaseVersion(NAME), KNOWLEDGE_CACHE_DB_VERSION);
});

test('payloads are isolated from caller mutation in both directions', async () => {
  const { cache } = setup();
  const input = sample({ payload: { list: [1, 2, 3] } });
  await cache.write(input);
  (input.payload as { list: number[] }).list.push(99); // mutate after writing

  const first = await cache.read<{ list: number[] }>(input.key);
  assert.deepEqual(first?.payload.list, [1, 2, 3]);
  first?.payload.list.push(100); // mutate what was returned

  const second = await cache.read<{ list: number[] }>(input.key);
  assert.deepEqual(second?.payload.list, [1, 2, 3]);
});

test('an incompatible schema version or malformed record is a miss, is not deleted, and can be overwritten', async () => {
  const { fake, cache } = setup();
  await cache.initialize();
  const store = fake.rawRecords(NAME, STORE);
  const old = { ...sample({ key: 'old' }), schemaVersion: 0, createdAt: 1, expiresAt: null, lastAccessedAt: 1 };
  store.set('old', old);
  store.set('junk', { key: 'junk' });
  store.set('wrongkey', { ...old, schemaVersion: KNOWLEDGE_CACHE_SCHEMA_VERSION, key: 'someone-else' });

  assert.equal(await cache.read('old'), null);
  assert.equal(await cache.read('junk'), null);
  assert.equal(await cache.read('wrongkey'), null);
  assert.deepEqual(store.get('old'), old, 'no eviction: the incompatible record is left in place');

  await cache.write(sample({ key: 'old', payload: 'fresh' }));
  assert.equal((await cache.read('old'))?.payload, 'fresh');
  assert.equal((store.get('old') as { schemaVersion: number }).schemaVersion, KNOWLEDGE_CACHE_SCHEMA_VERSION);
});

test('expired records are still returned (no automatic expiration yet); the pure helper reports expiry', async () => {
  const { clock, cache } = setup();
  await cache.write(sample({ key: 'ttl', ttlMs: 10 }));
  clock.t = 1_000_000;

  const record = await cache.read('ttl');
  assert.ok(record, 'expiry is recorded, not enforced');
  assert.equal(isKnowledgeCacheRecordExpired(record, clock.t), true);
  assert.equal(isKnowledgeCacheRecordExpired({ expiresAt: 1_000_000 }, 1_000_000), true, 'boundary counts as expired');
  assert.equal(isKnowledgeCacheRecordExpired({ expiresAt: 1_000_001 }, 1_000_000), false);
  assert.equal(isKnowledgeCacheRecordExpired({ expiresAt: null }, Number.MAX_SAFE_INTEGER), false);
});

test('buildKnowledgeCacheKey gives providers a stable provider:type:identifier key', () => {
  assert.equal(buildKnowledgeCacheKey('wikidata', 'entity', 'Q2010'), 'wikidata:entity:Q2010');
  assert.equal(buildKnowledgeCacheKey('wikipedia', 'search-results', 'one piece'), 'wikipedia:search-results:one piece');
});

test('localStorage and unrelated databases are never touched', async () => {
  await withLocalStorageGuard(async () => {
    const { fake, cache } = setup();
    fake.createDatabase('some-other-db', 1, { things: { keyPath: 'id' } });
    await cache.write(sample());
    await cache.read(sample().key);
    await cache.delete(sample().key);
    await cache.clear();
    cache.close();
    assert.deepEqual(fake.openedNames, [NAME], 'only the dedicated database is ever opened');

    // memory-only mode must not fall back to localStorage either
    const memoryOnly = createKnowledgeCache({ factory: null });
    await memoryOnly.write(sample());
    await memoryOnly.read(sample().key);
    await memoryOnly.clear();
  });
});

test('close releases the connection and the next operation transparently reopens', async () => {
  const { fake, cache } = setup();
  await cache.write(sample());
  cache.close();
  assert.equal(fake.connections[0].closed, true);
  assert.equal(cache.getStatus().initialized, false);

  assert.ok(await cache.read(sample().key, { touch: false }));
  assert.equal(fake.openedNames.length, 2);
  assert.equal(cache.getStatus().backend, 'indexeddb');
});

// ---------------------------------------------------------------------------------------------------------
// Opening failures → in-memory fallback
// ---------------------------------------------------------------------------------------------------------

const OPEN_FAILURES: Array<{
  name: string;
  code: KnowledgeCacheErrorCode;
  noFactory?: boolean;
  arrange?: (fake: FakeIndexedDb) => void;
}> = [
  { name: 'IndexedDB unavailable (memory-only requested)', code: 'UNAVAILABLE', noFactory: true },
  { name: 'open() throws synchronously (SecurityError)', code: 'OPEN_FAILED', arrange: (f) => (f.openBehavior = 'throw') },
  { name: 'open request errors', code: 'OPEN_FAILED', arrange: (f) => (f.openBehavior = 'error') },
  { name: 'open is blocked by another connection', code: 'BLOCKED', arrange: (f) => (f.openBehavior = 'blocked') },
  { name: 'open never responds (timeout)', code: 'TIMEOUT', arrange: (f) => (f.openBehavior = 'hang') },
  {
    name: 'existing database is newer than this build (VersionError)',
    code: 'OPEN_FAILED',
    arrange: (f) => f.createDatabase(NAME, 5, { [STORE]: { keyPath: 'key' } }),
  },
  { name: 'existing database lacks the records store', code: 'OPEN_FAILED', arrange: (f) => f.createDatabase(NAME, 1, {}) },
];

for (const scenario of OPEN_FAILURES) {
  test(`opening failure — ${scenario.name} — falls back to a fully working in-memory cache`, async () => {
    const fake = new FakeIndexedDb();
    const clock = { t: 1_000 };
    const real = createKnowledgeCache({
      factory: scenario.noFactory ? null : (fake as unknown as IDBFactory),
      now: () => clock.t,
      openTimeoutMs: 5,
    });
    scenario.arrange?.(fake);

    const status = await real.initialize();
    assert.equal(status.initialized, true);
    assert.equal(status.backend, 'memory');
    assert.equal(status.degradedReason?.code, scenario.code);
    assert.ok(status.degradedReason?.message);

    const input = sample({ payload: { n: 1 } });
    const written = okResult(await real.write(input));
    assert.equal(written.backend, 'memory');
    assert.equal(written.error?.code, scenario.code, 'the write explains why it is not persisted');

    clock.t = 5_000;
    const read = await real.read<{ n: number }>(input.key);
    assert.deepEqual(read?.payload, { n: 1 });
    assert.equal(read?.lastAccessedAt, 5_000, 'touch works in memory too');
    assert.equal((await real.read(input.key, { touch: false }))?.lastAccessedAt, 5_000);

    await real.write(sample({ key: 'second', payload: 'x' }));
    assert.equal(await real.delete(input.key), true);
    assert.equal(await real.read(input.key), null);
    // The clear empties what this session holds. It only counts as *applied* when there is no persistent
    // storage that might still hold records (no IndexedDB at all); otherwise it stays outstanding (3E.6).
    assert.equal(await real.clear(), Boolean(scenario.noFactory));
    assert.equal(real.getUsage().clearPending, !scenario.noFactory);
    assert.equal(await real.read('second'), null);

    // a late success from a connection we already gave up on must be closed, not leaked
    await tick();
    assert.ok(fake.connections.every((c) => c.closed), 'no open connection is left behind');
  });
}

test('with no IndexedDB global at all (this Node process), the default cache degrades quietly to memory', async () => {
  if (typeof (globalThis as Record<string, unknown>).indexedDB !== 'undefined') return;
  const cache = createKnowledgeCache();
  const status = await cache.initialize();
  assert.equal(status.backend, 'memory');
  assert.equal(status.degradedReason?.code, 'UNAVAILABLE');
  assert.equal(okResult(await cache.write(sample())).backend, 'memory');

  const shared = getKnowledgeCache();
  assert.equal(shared, getKnowledgeCache(), 'providers share one lazily-created instance');
});

// ---------------------------------------------------------------------------------------------------------
// Transaction / storage failures
// ---------------------------------------------------------------------------------------------------------

test('a quota failure keeps the record readable from memory, reports it, and recovers on the next healthy write', async () => {
  const { fake, cache } = setup();
  const key = sample().key;

  fake.failNext('put', 'quota');
  const failed = okResult(await cache.write(sample({ payload: 'A' })));
  assert.equal(failed.backend, 'memory');
  assert.equal(failed.error?.code, 'QUOTA_EXCEEDED');
  assert.equal(cache.getStatus().backend, 'indexeddb', 'a transient failure does not abandon IndexedDB');
  assert.equal(cache.getStatus().lastError?.code, 'QUOTA_EXCEEDED');
  assert.equal(fake.rawRecords(NAME, STORE).has(key), false, 'the failed transaction was rolled back');
  assert.equal((await cache.read(key))?.payload, 'A', 'still readable');

  const healthy = okResult(await cache.write(sample({ payload: 'B' })));
  assert.equal(healthy.backend, 'indexeddb');
  assert.equal(cache.getStatus().lastError, null);
  assert.equal((await cache.read(key))?.payload, 'B', 'the stale in-memory copy no longer shadows storage');
  assert.equal((fake.rawRecords(NAME, STORE).get(key) as { payload: string }).payload, 'B');
});

test('an aborted transaction is reported as a transaction failure and the data stays available', async () => {
  const { fake, cache } = setup();
  fake.failNext('put', 'abort');
  const result = okResult(await cache.write(sample({ payload: 'kept' })));
  assert.equal(result.backend, 'memory');
  assert.equal(result.error?.code, 'TRANSACTION_FAILED');
  assert.equal((await cache.read(sample().key))?.payload, 'kept');
});

test('data newer than storage wins: a failed overwrite is served from memory and delete clears both copies', async () => {
  const { fake, cache } = setup();
  const key = sample().key;
  await cache.write(sample({ payload: 'v1' }));
  fake.failNext('put', 'quota');
  await cache.write(sample({ payload: 'v2' }));

  assert.equal((fake.rawRecords(NAME, STORE).get(key) as { payload: string }).payload, 'v1', 'storage still has v1');
  assert.equal((await cache.read(key))?.payload, 'v2', 'readers see the newest write');

  assert.equal(await cache.delete(key), true);
  assert.equal(fake.rawRecords(NAME, STORE).has(key), false);
  assert.equal(await cache.read(key), null);
});

test('a single transient read failure is retried without touching; repeated failure is a miss, never an exception', async () => {
  const { fake, cache } = setup();
  const input = sample();
  await cache.write(input);

  fake.failNext('get', 'error');
  const survived = await cache.read(input.key);
  assert.deepEqual(survived?.payload, input.payload, 'the hit is not turned into a miss by one failure');
  assert.equal(cache.getStatus().lastError, null);

  fake.failNext('get', 'error');
  fake.failNext('get', 'error');
  assert.equal(await cache.read(input.key), null);
  assert.equal(cache.getStatus().lastError?.code, 'TRANSACTION_FAILED');
  assert.ok(await cache.read(input.key), 'and it recovers afterwards');
});

test('if only updating lastAccessedAt fails, the read still returns the record and nothing is corrupted', async () => {
  const { fake, clock, cache } = setup();
  const input = sample();
  await cache.write(input);

  clock.t = 7_000;
  fake.failNext('put', 'quota');
  const record = await cache.read(input.key);
  assert.deepEqual(record?.payload, input.payload);
  assert.equal(record?.lastAccessedAt, 1_000, 'the untouched record is returned');
  assert.equal((fake.rawRecords(NAME, STORE).get(input.key) as { lastAccessedAt: number }).lastAccessedAt, 1_000);
});

test('failed delete and clear report false, roll back, and succeed when retried', async () => {
  const { fake, cache } = setup();
  await cache.write(sample({ key: 'a', payload: 1 }));
  await cache.write(sample({ key: 'b', payload: 2 }));

  fake.failNext('delete', 'error');
  assert.equal(await cache.delete('a'), false);
  assert.ok(fake.rawRecords(NAME, STORE).has('a'));
  assert.equal(cache.getStatus().lastError?.code, 'TRANSACTION_FAILED');
  assert.equal(await cache.delete('a'), true);
  assert.equal(fake.rawRecords(NAME, STORE).has('a'), false);

  fake.failNext('clear', 'error');
  assert.equal(await cache.clear(), false);
  assert.equal(dataRecords(fake).size, 1, 'the failed clear rolled back');
  assert.equal(await cache.clear(), true);
  assert.equal(dataRecords(fake).size, 0);
});

test('a lost connection (InvalidStateError) permanently degrades to memory and keeps serving', async () => {
  const { fake, cache } = setup();
  await cache.write(sample({ key: 'before', payload: 'persisted' }));

  fake.failNext('transaction', 'throw');
  const result = okResult(await cache.write(sample({ key: 'during', payload: 'live' })));
  assert.equal(result.backend, 'memory');
  assert.equal(result.error?.code, 'CONNECTION_LOST');

  const status = cache.getStatus();
  assert.equal(status.backend, 'memory');
  assert.equal(status.degradedReason?.code, 'CONNECTION_LOST');
  assert.equal(fake.connections[0].closed, true, 'the dead connection is released');

  assert.equal((await cache.read('during'))?.payload, 'live');
  assert.equal(await cache.read('before'), null, 'persisted data is unreachable until the cache is reopened');

  cache.close();
  assert.equal((await cache.read('before', { touch: false }))?.payload, 'persisted', 'reopening recovers it');
});

test('connection events from the browser (versionchange, unexpected close) degrade to memory', async () => {
  for (const event of ['simulateVersionChange', 'simulateUnexpectedClose'] as const) {
    const { fake, cache } = setup();
    await cache.write(sample({ payload: 'x' }));
    fake.connections[0][event]();

    const status = cache.getStatus();
    assert.equal(status.backend, 'memory', event);
    assert.equal(status.degradedReason?.code, 'CONNECTION_LOST', event);
    assert.equal(fake.connections[0].closed, true, event);
    assert.equal(okResult(await cache.write(sample({ key: 'later', payload: 'y' }))).backend, 'memory');
    assert.equal((await cache.read('later'))?.payload, 'y');
  }
});

// ---------------------------------------------------------------------------------------------------------
// Input validation & "never rejects"
// ---------------------------------------------------------------------------------------------------------

test('invalid input is rejected with a typed error and nothing is stored', async () => {
  const { fake, cache } = setup();

  const cases: Array<[string, KnowledgeCacheWriteInput<unknown>, KnowledgeCacheErrorCode]> = [
    ['empty key', sample({ key: '' }), 'INVALID_INPUT'],
    ['blank key', sample({ key: '   ' }), 'INVALID_INPUT'],
    ['negative ttl', sample({ ttlMs: -1 }), 'INVALID_INPUT'],
    ['NaN ttl', sample({ ttlMs: Number.NaN }), 'INVALID_INPUT'],
    ['infinite expiresAt', sample({ expiresAt: Number.POSITIVE_INFINITY }), 'INVALID_INPUT'],
    ['function payload', sample({ payload: { run: () => 1 } }), 'INVALID_PAYLOAD'],
  ];
  for (const [label, input, code] of cases) {
    const result = await cache.write(input);
    assert.equal(result.ok, false, label);
    assert.equal(result.ok === false && result.error.code, code, label);
  }
  assert.equal(fake.openedNames.length, 0, 'invalid input is rejected before the database is even opened');

  await cache.initialize();
  assert.equal(dataRecords(fake).size, 0);
  assert.equal(await cache.read(sample().key), null);
});

test('no operation ever rejects, even when everything underneath is failing', async () => {
  const broken = new FakeIndexedDb();
  broken.openBehavior = 'error';
  const failingOpen = createKnowledgeCache({ factory: broken as unknown as IDBFactory });

  const { fake, cache: failingTransactions } = setup();
  await failingTransactions.write(sample());
  for (let i = 0; i < 12; i += 1) fake.failNext(i % 2 ? 'get' : 'put', 'error');

  for (const cache of [failingOpen, failingTransactions]) {
    const settled = await Promise.allSettled([
      cache.initialize(),
      cache.read('a'),
      cache.read('a', { touch: false }),
      cache.write(sample({ key: 'a' })),
      cache.write(sample({ key: '', payload: () => 1 })),
      cache.delete('a'),
      cache.clear(),
    ]);
    assert.deepEqual(
      settled.map((s) => s.status),
      settled.map(() => 'fulfilled')
    );
  }
});

// =========================================================================================================
// Stage 3E.2 — cache lifecycle: freshness, bounded storage, timeouts, no resurrection
// =========================================================================================================

const blob = (length: number, char = 'x') => char.repeat(length);
const entry = (
  key: string,
  payload: unknown,
  extra: Partial<KnowledgeCacheWriteInput<unknown>> = {}
) => sample({ key, payload, ...extra });
const sizeFor = (key: string, payload: unknown) => estimateKnowledgeCacheRecordSize(key, payload);
const storedKeys = (fake: FakeIndexedDb) => [...dataRecords(fake).keys()].sort();

function hit<T>(result: KnowledgeCacheLookup<T>): KnowledgeCacheRecord<T> {
  assert.notEqual(result.status, 'missing', 'expected a record');
  return (result as { record: KnowledgeCacheRecord<T> }).record;
}

// --- Freshness -------------------------------------------------------------------------------------------

test('lookup distinguishes fresh, stale and missing records, with an exact expiry boundary', async () => {
  const { clock, cache } = setup();
  clock.t = 10_000;
  await cache.write(entry('ttl', 'v', { ttlMs: 500 })); // expires at 10_500
  await cache.write(entry('forever', 'v'));
  await cache.write(entry('instant', 'v', { ttlMs: 0 }));

  clock.t = 10_499;
  assert.equal((await cache.lookup('ttl', { touch: false })).status, 'fresh');
  clock.t = 10_500;
  assert.equal((await cache.lookup('ttl', { touch: false })).status, 'stale', 'the boundary instant is stale');
  clock.t = 10_000;
  assert.equal((await cache.lookup('instant', { touch: false })).status, 'stale', 'ttl 0 is stale at once');
  clock.t = 999_999_999;
  assert.equal((await cache.lookup('forever')).status, 'fresh', 'no expiry never goes stale');
  assert.deepEqual(await cache.lookup('absent'), { status: 'missing', reason: 'not-found' });
});

test('stale records are preserved and keep being served; using one keeps it recent', async () => {
  const { fake, clock, cache } = setup();
  await cache.write(entry('K', { n: 1 }, { ttlMs: 10 })); // expires at 1_010
  clock.t = 50_000;

  const first = await cache.lookup<{ n: number }>('K');
  assert.equal(first.status, 'stale');
  assert.deepEqual(hit(first).payload, { n: 1 });
  assert.equal(hit(first).lastAccessedAt, 50_000, 'serving a stale record counts as use');
  assert.equal((await cache.read('K', { touch: false }))?.expiresAt, 1_010);
  assert.ok(dataRecords(fake).has('K'), 'never deleted for being stale');
  assert.equal(cache.getUsage().persistentRecords, 1);

  const memoryOnly = createKnowledgeCache({ factory: null, now: () => clock.t });
  await memoryOnly.write(entry('M', 'm', { ttlMs: 1 }));
  clock.t = 90_000;
  assert.equal((await memoryOnly.lookup('M')).status, 'stale', 'the in-memory fallback classifies the same way');
});

test('freshness helpers are pure and agree with each other', () => {
  assert.equal(getKnowledgeCacheFreshness({ expiresAt: 5 }, 4), 'fresh');
  assert.equal(getKnowledgeCacheFreshness({ expiresAt: 5 }, 5), 'stale');
  assert.equal(getKnowledgeCacheFreshness({ expiresAt: 5 }, 6), 'stale');
  assert.equal(getKnowledgeCacheFreshness({ expiresAt: null }, Number.MAX_SAFE_INTEGER), 'fresh');
  assert.equal(isKnowledgeCacheRecordExpired({ expiresAt: 5 }, 5), true);
  assert.equal(isKnowledgeCacheRecordExpired({ expiresAt: 5 }, 4), false);
});

// --- Schema compatibility ----------------------------------------------------------------------------------

test('records with an incompatible schema are rejected, left in place, and replaced by the next write', async () => {
  const { fake, cache } = setup();
  await cache.write(entry('good', 'g'));
  const raw = fake.rawRecords(NAME, STORE);
  const good = raw.get('good') as Record<string, unknown>;

  raw.set('older', { ...good, key: 'older', schemaVersion: KNOWLEDGE_CACHE_SCHEMA_VERSION - 1 });
  raw.set('newer', { ...good, key: 'newer', schemaVersion: KNOWLEDGE_CACHE_SCHEMA_VERSION + 1 });
  const legacy: Record<string, unknown> = { ...good, key: 'legacy', schemaVersion: 1 };
  delete legacy.sizeBytes; // the Stage 3E.1 shape
  raw.set('legacy', legacy);
  const before = structuredClone([...raw]);

  for (const key of ['older', 'newer', 'legacy']) {
    assert.deepEqual(await cache.lookup(key), { status: 'missing', reason: 'incompatible-schema' }, key);
    assert.equal(await cache.read(key), null, key);
  }
  assert.deepEqual([...raw], before, 'rejecting never modifies or deletes the stored record');
  assert.equal(hit(await cache.lookup('good')).payload, 'g', 'compatible neighbours are unaffected');

  await cache.write(entry('older', 'rewritten'));
  assert.equal(hit(await cache.lookup('older')).payload, 'rewritten');
});

// --- Size estimation -------------------------------------------------------------------------------------

test('size estimates are deterministic, count shared and cyclic data once, and survive deep nesting', () => {
  assert.equal(estimateKnowledgeCacheSize('a'.repeat(100)), 100);
  assert.equal(estimateKnowledgeCacheSize('é'.repeat(10)), 10, 'Latin-1 is one byte per character');
  assert.equal(estimateKnowledgeCacheSize('€'.repeat(10)), 20, 'anything else is two');
  assert.equal(estimateKnowledgeCacheSize(42), 8);
  assert.equal(estimateKnowledgeCacheSize(null), 1);
  assert.equal(estimateKnowledgeCacheSize({ a: 'xy' }), 16 + 1 + 2);
  assert.equal(estimateKnowledgeCacheSize([1, 2]), 16 + 8 + 8);
  assert.equal(estimateKnowledgeCacheSize(new Uint8Array(100)), 16 + 100);
  assert.equal(estimateKnowledgeCacheSize(new Map([['k', 'v']])), 16 + 1 + 1);
  assert.equal(estimateKnowledgeCacheSize(new Set([1])), 16 + 8);

  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  assert.equal(estimateKnowledgeCacheSize(cyclic), 16 + 4);
  const shared = { v: blob(50) };
  assert.equal(estimateKnowledgeCacheSize([shared, shared]), 16 + (16 + 1 + 50));

  let deep: unknown[] = [];
  for (let i = 0; i < 100_000; i += 1) deep = [deep];
  assert.equal(estimateKnowledgeCacheSize(deep), 16 * 100_001, 'no recursion, so no stack overflow');

  assert.equal(estimateKnowledgeCacheRecordSize('abc', 'xy'), 128 + 3 + 2);
});

// --- Persistent budget & LRU eviction ---------------------------------------------------------------------

test('persisted size is tracked in one accounting record and follows replace, delete and clear', async () => {
  const { fake, cache } = setup();
  const a = sizeFor('A', blob(1000));
  const b = sizeFor('B', blob(500));
  await cache.write(entry('A', blob(1000)));
  await cache.write(entry('B', blob(500)));
  assert.equal(cache.getUsage().persistentBytes, a + b);
  assert.equal(cache.getUsage().persistentRecords, 2);
  assert.deepEqual(fake.rawRecords(NAME, STORE).get(KNOWLEDGE_CACHE_META_KEY), {
    key: KNOWLEDGE_CACHE_META_KEY,
    kind: 'meta',
    totalBytes: a + b,
    recordCount: 2,
  });

  await cache.write(entry('A', blob(200)));
  assert.equal(cache.getUsage().persistentBytes, sizeFor('A', blob(200)) + b, 'replacing swaps the size, never adds');
  assert.equal(cache.getUsage().persistentRecords, 2);

  assert.equal(await cache.delete('B'), true);
  assert.equal(cache.getUsage().persistentBytes, sizeFor('A', blob(200)));
  assert.equal(cache.getUsage().persistentRecords, 1);

  assert.equal(await cache.clear(), true);
  assert.equal(cache.getUsage().persistentBytes, 0);
  assert.equal(cache.getUsage().persistentRecords, 0);
  assert.equal(fake.stats.cursorSteps, 1, 'none of this scanned the store (one bootstrap of the empty store)');
});

test('exceeding the persistent budget evicts the least recently used record first', async () => {
  const rec = sizeFor('A', blob(1000));
  const { fake, clock, cache } = setup({ persistentBudgetBytes: rec * 3 + 10 });
  for (const [i, key] of ['A', 'B', 'C'].entries()) {
    clock.t = 1_000 + i * 10;
    assert.deepEqual(okResult(await cache.write(entry(key, blob(1000)))).evictedKeys, []);
  }
  clock.t = 2_000;
  assert.ok(await cache.read('A'), 'reading A makes it the most recently used');

  clock.t = 3_000;
  const result = okResult(await cache.write(entry('D', blob(1000))));
  assert.equal(result.backend, 'indexeddb');
  assert.deepEqual(result.evictedKeys, ['B']);
  assert.deepEqual(storedKeys(fake), ['A', 'C', 'D']);
  assert.deepEqual(await cache.lookup('B'), { status: 'missing', reason: 'not-found' });
  assert.equal(cache.getUsage().persistentBytes, rec * 3);
  assert.ok(cache.getUsage().persistentBytes! <= cache.getUsage().persistentBudgetBytes);
});

test('a large record can evict several, and the newest record is never evicted even on a timestamp tie', async () => {
  const rec = sizeFor('A', blob(1000));
  {
    const { fake, clock, cache } = setup({ persistentBudgetBytes: rec * 3 + 10 });
    for (const [i, key] of ['A', 'B', 'C'].entries()) {
      clock.t = 1_000 + i;
      await cache.write(entry(key, blob(1000)));
    }
    clock.t = 2_000;
    const result = okResult(await cache.write(entry('E', blob(2000))));
    assert.deepEqual(result.evictedKeys, ['A', 'B'], 'oldest first, until the budget is met');
    assert.deepEqual(storedKeys(fake), ['C', 'E']);
  }
  {
    const { fake, cache } = setup({ persistentBudgetBytes: rec * 3 + 10 }); // clock never moves: every timestamp ties
    for (const key of ['B', 'C', 'D']) await cache.write(entry(key, blob(1000)));
    const result = okResult(await cache.write(entry('A', blob(1000)))); // sorts first on the tie
    assert.deepEqual(result.evictedKeys, ['B']);
    assert.deepEqual(storedKeys(fake), ['A', 'C', 'D'], 'the record just written survives');
  }
});

test('reads and writes never scan the store, and eviction visits only what it evicts', async () => {
  const rec = sizeFor('k00', blob(100));
  const { fake, clock, cache } = setup({ persistentBudgetBytes: rec * 30 + 10 });
  const key = (i: number) => `k${String(i).padStart(2, '0')}`;
  for (let i = 0; i < 30; i += 1) {
    clock.t = 1_000 + i;
    await cache.write(entry(key(i), blob(100)));
  }
  for (let i = 0; i < 30; i += 1) {
    clock.t = 2_000 + i;
    assert.ok(await cache.read(key(i)));
  }
  await cache.write(entry(key(7), blob(100))); // overwrite
  await cache.lookup(key(8), { touch: false });
  await cache.delete('never-written');
  assert.equal(fake.stats.cursorOpens, 1, 'only the one-off bootstrap of the empty store opened a cursor');
  assert.equal(fake.stats.cursorSteps, 1);
  assert.equal(cache.getUsage().persistentRecords, 30);

  const result = okResult(await cache.write(entry(key(30), blob(100))));
  assert.deepEqual(result.evictedKeys, [key(0)]);
  assert.equal(fake.stats.cursorOpens, 2);
  assert.equal(fake.stats.cursorSteps, 2, 'a single step: the oldest record');
  assert.equal(dataRecords(fake).size, 30);
});

test('lowering the budget takes effect on the next write and evicts oldest first', async () => {
  const { fake, clock, cache } = setup();
  for (let i = 0; i < 6; i += 1) {
    clock.t = 1_000 + i;
    await cache.write(entry(`k${i}`, blob(1000)));
  }
  const rec = sizeFor('k0', blob(1000));
  cache.close();

  const smaller = createKnowledgeCache({
    factory: fake as unknown as IDBFactory,
    now: () => 5_000,
    persistentBudgetBytes: rec * 3 + 10,
  });
  const stepsBefore = fake.stats.cursorSteps;
  const result = okResult(await smaller.write(entry('k6', blob(1000))));
  assert.deepEqual(result.evictedKeys, ['k0', 'k1', 'k2', 'k3']);
  assert.deepEqual(storedKeys(fake), ['k4', 'k5', 'k6']);
  assert.equal(fake.stats.cursorSteps - stepsBefore, 4, 'only the evicted records were visited');
  assert.equal(smaller.getUsage().persistentBytes, rec * 3);
});

test('the accounting record is rebuilt once when missing, dropping records that cannot be used', async () => {
  const { fake, clock, cache } = setup();
  for (let i = 1; i <= 3; i += 1) {
    clock.t = 1_000 + i;
    await cache.write(entry(`k${i}`, blob(300)));
  }
  cache.close();
  const raw = fake.rawRecords(NAME, STORE);
  raw.delete(KNOWLEDGE_CACHE_META_KEY);
  raw.set('junk', { key: 'junk' });
  raw.set('old', { ...(raw.get('k1') as object), key: 'old', schemaVersion: 1 });

  const second = createKnowledgeCache({ factory: fake as unknown as IDBFactory, now: () => 9_000 });
  const opensBefore = fake.stats.cursorOpens;
  okResult(await second.write(entry('k4', blob(300))));
  assert.equal(fake.stats.cursorOpens, opensBefore + 1, 'one pass to rebuild');
  assert.deepEqual(storedKeys(fake), ['k1', 'k2', 'k3', 'k4'], 'unusable records were dropped');

  const expectedBytes = [...dataRecords(fake).values()].reduce<number>(
    (sum, value) => sum + (value as { sizeBytes: number }).sizeBytes,
    0
  );
  assert.equal(second.getUsage().persistentRecords, 4);
  assert.equal(second.getUsage().persistentBytes, expectedBytes);
  assert.deepEqual(raw.get(KNOWLEDGE_CACHE_META_KEY), {
    key: KNOWLEDGE_CACHE_META_KEY,
    kind: 'meta',
    totalBytes: expectedBytes,
    recordCount: 4,
  });

  await second.write(entry('k5', blob(300)));
  assert.equal(fake.stats.cursorOpens, opensBefore + 1, 'and never again');
});

test('the reserved accounting key cannot be used, read or deleted through the cache', async () => {
  const { fake, cache } = setup();
  const rejected = await cache.write(entry(KNOWLEDGE_CACHE_META_KEY, 'x'));
  assert.equal(rejected.ok === false && rejected.error.code, 'INVALID_INPUT');
  await cache.write(entry('real', 'r'));
  const meta = structuredClone(fake.rawRecords(NAME, STORE).get(KNOWLEDGE_CACHE_META_KEY));

  assert.equal(await cache.read(KNOWLEDGE_CACHE_META_KEY), null);
  assert.equal(await cache.delete(KNOWLEDGE_CACHE_META_KEY), true);
  assert.deepEqual(fake.rawRecords(NAME, STORE).get(KNOWLEDGE_CACHE_META_KEY), meta);
});

// --- Oversized records -----------------------------------------------------------------------------------

test('oversized records are rejected gracefully and leave existing data untouched', async () => {
  const limit = sizeFor('K', blob(1000));
  const { fake, cache } = setup({ maxRecordBytes: limit });
  assert.equal(cache.getUsage().maxRecordBytes, limit);
  okResult(await cache.write(entry('K', blob(1000)))); // exactly at the limit is accepted

  const tooBig = await cache.write(entry('K', blob(1001)));
  assert.equal(tooBig.ok, false);
  assert.equal(tooBig.ok === false && tooBig.error.code, 'RECORD_TOO_LARGE');
  assert.equal(hit(await cache.lookup('K')).payload, blob(1000), 'the previous value is still there');
  assert.equal(dataRecords(fake).size, 1);

  const untouched = new FakeIndexedDb();
  const fresh = createKnowledgeCache({ factory: untouched as unknown as IDBFactory, maxRecordBytes: 100 });
  assert.equal((await fresh.write(entry('K', blob(500)))).ok, false);
  assert.equal(untouched.openedNames.length, 0, 'rejected before the database is even opened');
});

test('the per-record limit never exceeds either budget, and the defaults are 50 MiB / 10 MiB', async () => {
  const defaults = createKnowledgeCache({ factory: null }).getUsage();
  assert.equal(defaults.persistentBudgetBytes, 50 * 1024 * 1024);
  assert.equal(defaults.memoryBudgetBytes, 10 * 1024 * 1024);
  assert.equal(defaults.maxRecordBytes, 5 * 1024 * 1024);

  const tinyPersistent = createKnowledgeCache({ factory: null, persistentBudgetBytes: 500, maxRecordBytes: 9_000 });
  assert.equal(tinyPersistent.getUsage().maxRecordBytes, 500);
  const tinyMemory = createKnowledgeCache({ factory: null, memoryBudgetBytes: 400 });
  assert.equal(tinyMemory.getUsage().maxRecordBytes, 400);
  const result = await tinyMemory.write(entry('K', blob(600)));
  assert.equal(result.ok === false && result.error.code, 'RECORD_TOO_LARGE');
  assert.equal(tinyMemory.getUsage().memoryBytes, 0);

  const invalid = createKnowledgeCache({ factory: null, persistentBudgetBytes: -5, memoryBudgetBytes: Number.NaN });
  assert.equal(invalid.getUsage().persistentBudgetBytes, 50 * 1024 * 1024, 'nonsense budgets fall back to defaults');
  assert.equal(invalid.getUsage().memoryBudgetBytes, 10 * 1024 * 1024);
});

// --- Memory fallback budget ------------------------------------------------------------------------------

test('the in-memory fallback is bounded and evicts least recently used records', async () => {
  const rec = sizeFor('A', blob(1000));
  const cache = createKnowledgeCache({ factory: null, memoryBudgetBytes: rec * 3 + 10 });
  for (const key of ['A', 'B', 'C']) {
    const written = okResult(await cache.write(entry(key, blob(1000))));
    assert.equal(written.backend, 'memory');
    assert.deepEqual(written.evictedKeys, []);
  }
  assert.ok(await cache.read('A'), 'touch: A becomes the most recently used'); // order is now B, C, A

  assert.deepEqual(okResult(await cache.write(entry('D', blob(1000)))).evictedKeys, ['B']);
  assert.equal(await cache.read('B'), null);
  assert.ok(await cache.read('C', { touch: false }), 'a peek does not refresh recency'); // order: C, A, D
  assert.deepEqual(okResult(await cache.write(entry('E', blob(1000)))).evictedKeys, ['C']);

  const usage = cache.getUsage();
  assert.equal(usage.memoryRecords, 3);
  assert.equal(usage.memoryBytes, rec * 3);
  assert.ok(usage.memoryBytes <= usage.memoryBudgetBytes);
});

test('records that fail to persist count against the memory budget, not the persistent one', async () => {
  const rec = sizeFor('A', blob(1000));
  const { fake, cache } = setup({ memoryBudgetBytes: rec * 2 + 10 });
  fake.failAlways('put', 'quota');
  okResult(await cache.write(entry('A', blob(1000))));
  okResult(await cache.write(entry('B', blob(1000))));
  const third = okResult(await cache.write(entry('C', blob(1000))));
  assert.equal(third.backend, 'memory');
  assert.deepEqual(third.evictedKeys, ['A']);
  assert.equal(cache.getUsage().memoryRecords, 2);
  assert.equal(cache.getUsage().memoryBytes, rec * 2);
  assert.equal(await cache.read('A'), null);
  assert.equal(cache.getStatus().backend, 'indexeddb', 'a full or failing store does not abandon IndexedDB');
});

// --- Delete / clear cannot resurrect older records -------------------------------------------------------

test('a failed delete hides the record, is retried before the next operation, and cannot resurrect it', async () => {
  const { fake, cache } = setup();
  await cache.write(entry('K', 'v1'));
  await cache.write(entry('other', 'o'));

  fake.failAlways('delete', 'error');
  assert.equal(await cache.delete('K'), false);
  assert.ok(dataRecords(fake).has('K'), 'still on disk');
  assert.equal(await cache.read('K'), null, 'but never served again');
  assert.deepEqual(await cache.lookup('K'), { status: 'missing', reason: 'not-found' });
  assert.equal(cache.getUsage().pendingDeletes, 1);
  assert.equal(hit(await cache.lookup('other')).payload, 'o', 'other keys are unaffected');

  fake.heal();
  assert.equal(await cache.read('K'), null);
  assert.equal(dataRecords(fake).has('K'), false, 'the retry removed it from disk');
  assert.equal(cache.getUsage().pendingDeletes, 0);
  assert.equal(cache.getUsage().persistentRecords, 1);
});

test('writing a key whose delete is pending replaces the old copy for good', async () => {
  const { fake, cache } = setup();
  await cache.write(entry('K', 'v1'));
  fake.failAlways('delete', 'error');
  assert.equal(await cache.delete('K'), false);

  const written = okResult(await cache.write(entry('K', 'v2')));
  assert.equal(written.backend, 'indexeddb');
  assert.equal(cache.getUsage().pendingDeletes, 0, 'the new write superseded the pending removal');
  fake.heal();
  assert.equal((await cache.read('K'))?.payload, 'v2', 'the retry has nothing left to remove');
});

test('a failed clear hides every persisted record, keeps new writes out of storage, and applies on retry', async () => {
  const { fake, cache } = setup();
  await cache.write(entry('a', 'A'));
  await cache.write(entry('b', 'B'));

  fake.failAlways('clear', 'error');
  assert.equal(await cache.clear(), false);
  assert.equal(cache.getUsage().clearPending, true);
  assert.equal(dataRecords(fake).size, 2, 'still on disk');
  assert.equal(await cache.read('a'), null);
  assert.equal(await cache.read('b'), null);

  const during = okResult(await cache.write(entry('c', 'C')));
  assert.equal(during.backend, 'memory', 'new data is not written next to records that are about to be cleared');
  assert.equal(during.error?.code, 'TRANSACTION_FAILED');
  assert.equal((await cache.read('c'))?.payload, 'C');
  assert.equal(dataRecords(fake).has('c'), false);

  fake.heal();
  assert.equal(await cache.read('a'), null, 'the retry runs first, so the old record is gone, not back');
  assert.equal(dataRecords(fake).size, 0);
  assert.equal(cache.getUsage().clearPending, false);
  assert.equal(cache.getUsage().persistentBytes, 0);
  assert.equal((await cache.read('c'))?.payload, 'C', 'the in-memory copy written meanwhile survives');
  assert.equal(okResult(await cache.write(entry('d', 'D'))).backend, 'indexeddb', 'persisting resumes');
});

test('a memory record evicted from the fallback cannot expose the older persisted copy it replaced', async () => {
  const rec = sizeFor('K', blob(500));
  const { fake, cache } = setup({ memoryBudgetBytes: rec * 2 + 10 });
  await cache.write(entry('K', blob(500, 'a'))); // v1, persisted

  fake.failAlways('put', 'quota');
  okResult(await cache.write(entry('K', blob(500, 'b')))); // v2: only in memory, shadowing v1
  okResult(await cache.write(entry('X', blob(500))));
  const pushed = okResult(await cache.write(entry('Y', blob(500)))); // evicts v2 from memory
  assert.deepEqual(pushed.evictedKeys, ['K']);

  assert.equal(await cache.read('K'), null, 'v1 must not come back');
  assert.equal(
    (dataRecords(fake).get('K') as { payload: string }).payload,
    blob(500, 'a'),
    'v1 is still on disk (storage is failing)'
  );

  fake.heal();
  assert.equal(await cache.read('K'), null);
  assert.equal(dataRecords(fake).has('K'), false, 'removed as soon as storage recovers');
});

test('too many outstanding deletes collapse into one pending clear', async () => {
  const { fake, cache } = setup({ maxPendingDeletes: 2 });
  for (const key of ['a', 'b', 'c', 'd']) await cache.write(entry(key, key));

  fake.failAlways('delete', 'error');
  fake.failAlways('clear', 'error');
  assert.equal(await cache.delete('a'), false);
  assert.equal(await cache.delete('b'), false);
  assert.equal(cache.getUsage().pendingDeletes, 2);
  assert.equal(await cache.delete('c'), false);
  assert.equal(cache.getUsage().pendingDeletes, 0);
  assert.equal(cache.getUsage().clearPending, true);
  assert.equal(await cache.read('d'), null, 'everything persisted is hidden until the clear lands');
  assert.equal(dataRecords(fake).size, 4);

  fake.heal();
  assert.equal(await cache.read('d'), null);
  assert.equal(dataRecords(fake).size, 0);
  assert.equal(cache.getUsage().clearPending, false);
});

// --- Transaction timeouts --------------------------------------------------------------------------------

test('a write whose transaction hangs is aborted at the timeout and falls back to memory', async () => {
  const { fake, cache } = setup({ transactionTimeoutMs: 20 });
  fake.failNext('put', 'hang');
  const result = okResult(await cache.write(entry('K', 'v')));
  assert.equal(result.backend, 'memory');
  assert.equal(result.error?.code, 'TIMEOUT');
  assert.equal(dataRecords(fake).size, 0, 'the aborted transaction left nothing behind');

  const status = cache.getStatus();
  assert.equal(status.backend, 'memory');
  assert.equal(status.degradedReason?.code, 'TIMEOUT');
  assert.equal(fake.connections[0].closed, true, 'the wedged connection is released');
  assert.equal((await cache.read('K'))?.payload, 'v', 'the record is still served from memory');

  cache.close();
  assert.equal(okResult(await cache.write(entry('K2', 'v2'))).backend, 'indexeddb', 'reopening recovers persistence');
});

test('a read that hangs times out, degrades to memory and reports a miss instead of throwing', async () => {
  const { fake, cache } = setup({ transactionTimeoutMs: 20 });
  await cache.write(entry('K', 'v'));
  fake.failNext('get', 'hang');

  assert.deepEqual(await cache.lookup('K'), { status: 'missing', reason: 'read-failed' });
  assert.equal(cache.getStatus().backend, 'memory');
  assert.equal(cache.getStatus().lastError?.code, 'TIMEOUT');
});

test('a hung transaction never blocks the operations queued behind it', async () => {
  const { fake, cache } = setup({ transactionTimeoutMs: 20 });
  fake.failNext('put', 'hang');
  const [a, b, readA, deleted, cleared] = await Promise.all([
    cache.write(entry('A', 1)),
    cache.write(entry('B', 2)),
    cache.read('A'),
    cache.delete('Z'),
    cache.clear(),
  ]);
  assert.equal(okResult(a).error?.code, 'TIMEOUT');
  assert.equal(okResult(b).backend, 'memory');
  assert.equal(readA?.payload, 1);
  assert.equal(deleted, true);
  assert.equal(cleared, false, 'the connection was lost, so the clear could not be applied and stays outstanding');
  assert.equal(cache.getUsage().clearPending, true);
});

test('a transaction that finishes after its timeout is ignored and storage self-heals', async () => {
  const { fake, cache } = setup({ transactionTimeoutMs: 20 });
  fake.abortIgnored = true; // the transaction cannot be stopped
  fake.failNext('put', 'hang');
  const result = okResult(await cache.write(entry('K', 'v')));
  assert.equal(result.error?.code, 'TIMEOUT');

  const before = cache.getStatus();
  fake.releaseHung(); // ...and now it completes anyway
  await tick();
  await tick();
  assert.deepEqual(cache.getStatus(), before, 'the late completion changes nothing');
  assert.equal((await cache.read('K'))?.payload, 'v');

  // The late commit left a record without matching accounting; the next instance rebuilds it.
  fake.abortIgnored = false;
  cache.close();
  const next = createKnowledgeCache({ factory: fake as unknown as IDBFactory, now: () => 5_000 });
  assert.equal((await next.read('K', { touch: false }))?.payload, 'v');
  okResult(await next.write(entry('K2', 'v2')));
  assert.equal(next.getUsage().persistentRecords, 2);
});

test('lookup, delete, clear and getUsage never reject, even when every storage operation fails', async () => {
  const { fake, cache } = setup({ transactionTimeoutMs: 20 });
  await cache.write(entry('K', 'v'));
  for (const op of ['get', 'put', 'delete', 'clear', 'cursor'] as const) fake.failAlways(op, 'error');

  const settled = await Promise.allSettled([
    cache.lookup('K'),
    cache.lookup('K', { touch: false }),
    cache.write(entry('L', 'l')),
    cache.delete('K'),
    cache.clear(),
    cache.lookup('K'),
  ]);
  assert.deepEqual(
    settled.map((s) => s.status),
    settled.map(() => 'fulfilled')
  );
  assert.doesNotThrow(() => cache.getUsage());
});
