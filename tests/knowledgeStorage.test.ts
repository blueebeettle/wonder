import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  KNOWLEDGE_CACHE_CLEAR_MARKER_KEY,
  KNOWLEDGE_CACHE_DB_NAME,
  KNOWLEDGE_CACHE_META_KEY,
  KNOWLEDGE_CACHE_STORE_NAME,
  buildKnowledgeCacheKey,
  createKnowledgeCache,
  createLocalStorageClearMarker,
  estimateKnowledgeCacheRecordSize,
  type KnowledgeCacheClearMarker,
} from '../src/services/knowledge/knowledgeCache.ts';
import {
  clearKnowledgeStorage,
  formatStorageSize,
  loadKnowledgeStorageSnapshot,
  type KnowledgeStorageSnapshot,
} from '../src/services/knowledge/knowledgeStorage.ts';
import { WikidataProvider } from '../src/services/knowledge/wikidataProvider.ts';
import { WikipediaKnowledgeProvider, wikipediaProvider } from '../src/services/knowledge/wikipediaProvider.ts';
import { FakeIndexedDb } from './helpers/fakeIndexedDb.ts';
import {
  START,
  createEnv,
  deferred,
  flush,
  installBrowserGlobals,
  installNet,
  json,
  tick,
  until,
  type CacheEnv,
  type NetHandler,
} from './helpers/providerHarness.ts';

let restoreGlobals: () => void = () => {};
before(() => {
  restoreGlobals = installBrowserGlobals();
});
after(() => {
  restoreGlobals();
});

// ---------------------------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------------------------

const SUMMARY_KEY = 'wikipedia:topic-summary:en:v1:Ada_Lovelace';
const ENTITY_KEY = 'wikidata:entity:en:v1:entity:Q100';

const summaryBody = {
  type: 'standard',
  title: 'Ada Lovelace',
  titles: { canonical: 'Ada_Lovelace', normalized: 'Ada Lovelace' },
  pageid: 984,
  wikibase_item: 'Q7259',
  description: 'English mathematician',
  extract: 'Augusta Ada King, Countess of Lovelace, was an English mathematician.',
  revision: '1234567890',
  content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Ada_Lovelace' } },
};

const wikipediaNet = (): NetHandler => (url) =>
  url.pathname.includes('/page/summary/') ? json(summaryBody) : json({}, 404);

const entityNet = (): NetHandler => (url) => {
  const ids = (url.searchParams.get('ids') ?? '').split('|').filter(Boolean);
  return json({
    entities: Object.fromEntries(
      ids.map((id) => [id, { id, labels: { en: { value: `Label ${id}` } }, descriptions: {}, claims: {}, sitelinks: {} }])
    ),
  });
};

/** A stand-in for localStorage that records every key it was asked about. */
class FakeStorage {
  readonly data = new Map<string, string>();
  readonly touched = new Set<string>();
  getItem(key: string) {
    this.touched.add(key);
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.touched.add(key);
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.touched.add(key);
    this.data.delete(key);
  }
}

function markerOver(storage: FakeStorage): KnowledgeCacheClearMarker {
  return createLocalStorageClearMarker(() => storage);
}

function dataRecords(fake: FakeIndexedDb) {
  return new Map(
    [...fake.rawRecords(KNOWLEDGE_CACHE_DB_NAME, KNOWLEDGE_CACHE_STORE_NAME)].filter(
      ([key]) => key !== KNOWLEDGE_CACHE_META_KEY
    )
  );
}

function entry(identifier: string, extra = 0) {
  return {
    key: buildKnowledgeCacheKey('wikipedia', 'topic-summary', identifier),
    provider: 'wikipedia' as const,
    dataType: 'topic-summary' as const,
    payload: { title: identifier, text: 'x'.repeat(200 + extra) },
    ttlMs: 60_000,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------------------------------------

test('statistics are the cache’s real figures: the accounting record is not counted as knowledge', async () => {
  const env = createEnv();
  const cache = env.openCache();
  const inputs = [entry('A'), entry('B', 50), entry('C', 400)];
  for (const input of inputs) await cache.write(input);

  const snapshot = await loadKnowledgeStorageSnapshot(cache);
  assert.equal(snapshot.backend, 'indexeddb');
  assert.equal(snapshot.recordCount, 3);
  assert.equal(
    env.fake.rawRecords(KNOWLEDGE_CACHE_DB_NAME, KNOWLEDGE_CACHE_STORE_NAME).size,
    4,
    'the store holds one extra internal record; it is excluded from the count'
  );
  assert.equal(
    snapshot.usedBytes,
    inputs.reduce((sum, input) => sum + estimateKnowledgeCacheRecordSize(input.key, input.payload), 0),
    'the size is the sum of what each saved record costs, not a placeholder'
  );
  assert.equal(snapshot.limitBytes, cache.getUsage().persistentBudgetBytes);
  assert.equal(snapshot.limitBytes, 50 * 1024 * 1024);
  assert.equal(snapshot.clearPending, false);
  assert.equal(snapshot.degradedCode, null);

  await cache.delete(inputs[1].key);
  const after = await loadKnowledgeStorageSnapshot(cache);
  assert.equal(after.recordCount, 2, 'the figures follow what is actually stored');
  assert.ok((after.usedBytes ?? 0) < (snapshot.usedBytes ?? 0));
});

test('statistics are read from the accounting record: refreshing never scans the saved records', async () => {
  const env = createEnv();
  const cache = env.openCache();
  for (const id of ['A', 'B', 'C', 'D', 'E']) await cache.write(entry(id));
  await flush(cache);

  const before = { ...env.fake.stats };
  for (let i = 0; i < 5; i++) await loadKnowledgeStorageSnapshot(cache);
  assert.equal(env.fake.stats.cursorOpens, before.cursorOpens, 'no cursor is opened to produce the figures');
  assert.equal(env.fake.stats.cursorSteps, before.cursorSteps);

  // A reload reads the same figures without scanning either.
  const reloaded = env.openCache();
  const reopened = { ...env.fake.stats };
  const snapshot = await loadKnowledgeStorageSnapshot(reloaded);
  assert.equal(snapshot.recordCount, 5);
  assert.equal(env.fake.stats.cursorOpens, reopened.cursorOpens);
});

test('statistics in degraded memory mode say so, and describe the memory cache', async () => {
  const cache = createKnowledgeCache({ factory: null, memoryBudgetBytes: 4096 });
  await cache.write(entry('A'));
  const snapshot = await loadKnowledgeStorageSnapshot(cache);
  assert.equal(snapshot.backend, 'memory');
  assert.equal(snapshot.degradedCode, 'UNAVAILABLE');
  assert.equal(snapshot.recordCount, 1);
  assert.equal(snapshot.limitBytes, 4096, 'the limit shown is the limit actually enforced');
  assert.equal(snapshot.usedBytes, estimateKnowledgeCacheRecordSize(entry('A').key, entry('A').payload));
});

test('statistics when the database fails to open: memory mode with the failure reason, no crash', async () => {
  const fake = new FakeIndexedDb();
  fake.failAlways('transaction', 'throw');
  const cache = createKnowledgeCache({ factory: fake as unknown as IDBFactory, now: () => START });
  await cache.write(entry('A'));
  const snapshot = await loadKnowledgeStorageSnapshot(cache);
  assert.equal(snapshot.backend, 'memory');
  assert.ok(snapshot.degradedCode, 'the reason persistent storage is not in use is reported');
  assert.equal(snapshot.recordCount, 1);
});

test('size formatting is approximate and readable', () => {
  assert.equal(formatStorageSize(0), '0 B');
  assert.equal(formatStorageSize(-5), '0 B');
  assert.equal(formatStorageSize(Number.NaN), '0 B');
  assert.equal(formatStorageSize(812), '812 B');
  assert.equal(formatStorageSize(14_540), '14 KB');
  assert.equal(formatStorageSize(5 * 1024), '5.0 KB');
  assert.equal(formatStorageSize(3.5 * 1024 * 1024), '3.5 MB');
  assert.equal(formatStorageSize(50 * 1024 * 1024), '50 MB');
});

// ---------------------------------------------------------------------------------------------------------
// Clearing: provider memory + persistent storage
// ---------------------------------------------------------------------------------------------------------

function pair(env: CacheEnv) {
  const cache = env.openCache();
  const wikipedia = new WikipediaKnowledgeProvider({ cache, now: env.now });
  const wikidata = new WikidataProvider({ cache, now: env.now });
  return {
    cache,
    wikipedia,
    wikidata,
    deps: {
      cache,
      invalidators: [() => wikipedia.invalidateCaches(), () => wikidata.invalidateCaches()],
    },
  };
}

test('clearing empties provider memory and persistent storage, so the next request goes back to the source', async () => {
  const env = createEnv();
  const wikiNet = installNet((url, init) =>
    url.hostname.includes('wikipedia') ? wikipediaNet()(url, init) : entityNet()(url, init)
  );
  const { cache, wikipedia, wikidata, deps } = pair(env);

  await wikipedia.getTopicByTitle('Ada Lovelace');
  await wikidata.getEntity('Q100');
  await flush(cache);
  assert.ok(env.records().has(SUMMARY_KEY) && env.records().has(ENTITY_KEY));
  const callsBefore = wikiNet.calls.length;

  // Both are now served from provider memory without touching the network.
  assert.equal((await wikipedia.getTopicByTitle('Ada Lovelace')).delivery?.origin, 'cache');
  assert.equal((await wikidata.getEntity('Q100')).delivery?.origin, 'cache');
  assert.equal(wikiNet.calls.length, callsBefore);

  assert.deepEqual(await clearKnowledgeStorage(deps), { status: 'cleared' });
  assert.equal(env.records().size, 0, 'nothing is left in persistent storage');

  const snapshot = await loadKnowledgeStorageSnapshot(cache);
  assert.equal(snapshot.recordCount, 0);
  assert.equal(snapshot.usedBytes, 0);
  assert.equal(snapshot.clearPending, false);

  // Provider memory was cleared too: both go back to the network and say it is live data.
  assert.equal((await wikipedia.getTopicByTitle('Ada Lovelace')).delivery?.origin, 'live');
  assert.equal((await wikidata.getEntity('Q100')).delivery?.origin, 'live');
  assert.equal(wikiNet.calls.length, callsBefore + 2);
});

test('clearing with the default dependencies reaches the app’s provider singletons', async () => {
  const restore = installBrowserGlobals();
  try {
    const net = installNet(wikipediaNet());
    await clearKnowledgeStorage();
    const first = await wikipediaProvider.getTopicByTitle('Ada Lovelace');
    assert.equal(first.delivery?.origin, 'live');
    assert.equal((await wikipediaProvider.getTopicByTitle('Ada Lovelace')).delivery?.origin, 'cache');
    assert.equal(net.calls.length, 1);

    assert.deepEqual(await clearKnowledgeStorage(), { status: 'cleared' });
    assert.equal((await wikipediaProvider.getTopicByTitle('Ada Lovelace')).delivery?.origin, 'live');
    assert.equal(net.calls.length, 2, 'the singleton did not keep serving its memory copy');

    // Concurrent requests to clear share one clear.
    const a = clearKnowledgeStorage();
    const b = clearKnowledgeStorage();
    assert.strictEqual(a, b);
    await a;
    await clearKnowledgeStorage();
  } finally {
    restore();
  }
});

test('a response that arrives while clearing is delivered but never written back to storage', async () => {
  const env = createEnv();
  const gate = deferred<Response>();
  const net = installNet((url, init) =>
    url.pathname.includes('/page/summary/') ? gate.promise : wikipediaNet()(url, init)
  );
  const { cache, wikipedia, deps } = pair(env);

  const inFlight = wikipedia.getTopicByTitle('Ada Lovelace');
  await until(() => net.calls.length === 1);

  assert.deepEqual(await clearKnowledgeStorage(deps), { status: 'cleared' });
  gate.resolve(json(summaryBody));
  const topic = await inFlight;
  assert.equal(topic.title, 'Ada Lovelace', 'the person who asked still gets their answer');
  await flush(cache);
  await tick();
  await flush(cache);

  assert.equal(env.records().has(SUMMARY_KEY), false, 'the pre-clear response did not repopulate storage');
  assert.equal((await loadKnowledgeStorageSnapshot(cache)).recordCount, 0);

  // …and it did not repopulate the provider's memory either: the next request is a fresh one.
  net.handler = wikipediaNet();
  assert.equal((await wikipedia.getTopicByTitle('Ada Lovelace')).delivery?.origin, 'live');
  assert.equal(net.calls.length, 2);
  await flush(cache);
  assert.equal(env.records().has(SUMMARY_KEY), true, 'requests started after the clear are saved normally');
});

test('writes still queued when the clear runs cannot outlive it', async () => {
  const env = createEnv();
  const cache = env.openCache();
  const writes = Promise.all([cache.write(entry('A')), cache.write(entry('B'))]);
  const clear = clearKnowledgeStorage({ cache, invalidators: [] });
  await writes;
  assert.deepEqual(await clear, { status: 'cleared' });
  assert.equal(dataRecords(env.fake).size, 0, 'the clear ran after the writes that were already queued');
  assert.equal((await loadKnowledgeStorageSnapshot(cache)).recordCount, 0);
});

test('a hook that throws does not stop the rest of the clear', async () => {
  const env = createEnv();
  const cache = env.openCache();
  await cache.write(entry('A'));
  let ran = 0;
  const outcome = await clearKnowledgeStorage({
    cache,
    invalidators: [
      () => {
        ran += 1;
        throw new Error('boom');
      },
      () => {
        ran += 1;
      },
    ],
  });
  assert.equal(ran, 2);
  assert.deepEqual(outcome, { status: 'cleared' });
  assert.equal(dataRecords(env.fake).size, 0);
});

// ---------------------------------------------------------------------------------------------------------
// Failed clears
// ---------------------------------------------------------------------------------------------------------

test('a failed clear that cannot be remembered is reported as failed, never as success', async () => {
  const env = createEnv();
  const cache = env.openCache(); // no marker: nothing remembers the clear across a reload
  await cache.write(entry('A'));
  await flush(cache);

  env.fake.failAlways('clear', 'error');
  const outcome = await clearKnowledgeStorage({ cache, invalidators: [] });
  assert.deepEqual(outcome, { status: 'failed' });
  assert.equal(dataRecords(env.fake).size, 1, 'the record is still on disk');

  const snapshot = await loadKnowledgeStorageSnapshot(cache);
  assert.equal(snapshot.clearPending, true);
  assert.equal(snapshot.clearDurable, false);

  // This is the known hazard: a reload brings the old record back. It was reported, not hidden.
  env.fake.heal();
  const reloaded = env.openCache();
  assert.ok(await reloaded.read(entry('A').key, { touch: false }));
});

test('a failed clear that is remembered keeps knowledge hidden across a reload until storage is cleared', async () => {
  const env = createEnv();
  const storage = new FakeStorage();
  storage.setItem('rh.theme', 'dark');
  const cache = env.openCache({ clearMarker: markerOver(storage) });
  await cache.write(entry('A'));
  await cache.write(entry('B'));
  await flush(cache);

  env.fake.failAlways('clear', 'error');
  const outcome = await clearKnowledgeStorage({ cache, invalidators: [] });
  assert.deepEqual(outcome, { status: 'hidden' }, 'honest: hidden, not "cleared"');
  assert.equal(dataRecords(env.fake).size, 2, 'storage has not actually been cleared');
  assert.equal(await cache.read(entry('A').key, { touch: false }), null, 'but nothing is served from it');
  assert.equal(storage.getItem(KNOWLEDGE_CACHE_CLEAR_MARKER_KEY), '1');

  const snapshot = await loadKnowledgeStorageSnapshot(cache);
  assert.equal(snapshot.clearPending, true);
  assert.equal(snapshot.clearDurable, true);
  assert.equal(
    snapshot.recordCount,
    2,
    'the figures describe what storage still holds; clearPending is what tells the UI those records are hidden'
  );

  // Reload while storage still refuses the clear: the old records stay invisible.
  const reloadedBroken = env.openCache({ clearMarker: markerOver(storage) });
  assert.equal(await reloadedBroken.read(entry('A').key, { touch: false }), null);
  assert.equal(reloadedBroken.getUsage().clearPending, true);
  assert.equal(storage.getItem(KNOWLEDGE_CACHE_CLEAR_MARKER_KEY), '1', 'the marker stays until the clear is applied');

  // Reload after storage recovers: the clear is applied first, the marker is removed, new data is kept.
  env.fake.heal();
  const reloaded = env.openCache({ clearMarker: markerOver(storage) });
  assert.equal(await reloaded.read(entry('A').key, { touch: false }), null);
  await reloaded.write(entry('C'));
  await flush(reloaded);
  assert.deepEqual([...dataRecords(env.fake).keys()], [entry('C').key], 'old records are gone; the new one is kept');
  assert.equal(storage.getItem(KNOWLEDGE_CACHE_CLEAR_MARKER_KEY), null);
  assert.equal(storage.getItem('rh.theme'), 'dark');
});

test('clearing while storage is unavailable still clears memory and reports honestly', async () => {
  const cache = createKnowledgeCache({ factory: null });
  await cache.write(entry('A'));
  const outcome = await clearKnowledgeStorage({ cache, invalidators: [] });
  assert.deepEqual(outcome, { status: 'cleared' }, 'there is no persistent store to be left behind');
  assert.equal((await loadKnowledgeStorageSnapshot(cache)).recordCount, 0);

  const fake = new FakeIndexedDb();
  fake.failAlways('transaction', 'throw');
  const degraded = createKnowledgeCache({ factory: fake as unknown as IDBFactory, now: () => START });
  await degraded.write(entry('A'));
  const degradedOutcome = await clearKnowledgeStorage({ cache: degraded, invalidators: [] });
  assert.notDeepEqual(degradedOutcome, { status: 'cleared' }, 'a store that could not be reached cannot be called cleared');
  assert.equal(await degraded.read(entry('A').key, { touch: false }), null, 'memory was cleared regardless');
});

// ---------------------------------------------------------------------------------------------------------
// The clear marker and unrelated data
// ---------------------------------------------------------------------------------------------------------

test('the clear marker only ever touches its own key, and storage trouble is never an error', () => {
  const storage = new FakeStorage();
  const marker = markerOver(storage);
  assert.equal(marker.isSet(), false);
  assert.equal(marker.set(), true);
  assert.equal(marker.isSet(), true);
  assert.equal(marker.remove(), true);
  assert.equal(marker.isSet(), false);
  assert.deepEqual([...storage.touched], [KNOWLEDGE_CACHE_CLEAR_MARKER_KEY]);

  const throwing = createLocalStorageClearMarker(() => {
    throw new Error('storage disabled');
  });
  assert.equal(throwing.isSet(), false);
  assert.equal(throwing.set(), false, 'a flag that could not be stored is reported as not stored');
  assert.equal(throwing.remove(), false);

  const readOnly = createLocalStorageClearMarker(() => ({
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  }));
  assert.equal(readOnly.set(), false, 'a write that did not stick is not trusted');

  const absent = createLocalStorageClearMarker(() => null);
  assert.equal(absent.isSet(), false);
  assert.equal(absent.set(), false);
  assert.equal(absent.remove(), true);
});

test('clearing preserves preferences, spoiler settings, exploration history and unrelated databases', async () => {
  const env = createEnv();
  const storage = new FakeStorage();
  const userData: Record<string, string> = {
    'rh.spoilerPolicy': '"cautious"',
    'rh.preferences': '{"theme":"dark"}',
    'rh.explorationHistory': '["wiki:Ada_Lovelace"]',
    'rh.savedTopics': '["wiki:Ada_Lovelace"]',
  };
  for (const [key, value] of Object.entries(userData)) storage.setItem(key, value);
  storage.touched.clear();
  env.fake.createDatabase('some-other-db', 1, { things: { keyPath: 'id' } });

  const { cache, wikipedia, deps } = (() => {
    const cache = env.openCache({ clearMarker: markerOver(storage) });
    const wikipedia = new WikipediaKnowledgeProvider({ cache, now: env.now });
    return { cache, wikipedia, deps: { cache, invalidators: [() => wikipedia.invalidateCaches()] } };
  })();
  installNet(wikipediaNet());
  await wikipedia.getTopicByTitle('Ada Lovelace');
  await flush(cache);

  assert.deepEqual(await clearKnowledgeStorage(deps), { status: 'cleared' });

  assert.deepEqual(Object.fromEntries([...storage.data].filter(([key]) => key.startsWith('rh.'))), userData);
  assert.deepEqual(
    [...storage.touched].filter((key) => key !== KNOWLEDGE_CACHE_CLEAR_MARKER_KEY),
    [],
    'no other localStorage key was even read'
  );
  assert.equal(storage.getItem(KNOWLEDGE_CACHE_CLEAR_MARKER_KEY), null, 'the marker is gone once the clear applied');
  assert.deepEqual(env.fake.openedNames.filter((name) => name !== KNOWLEDGE_CACHE_DB_NAME), []);
});

// ---------------------------------------------------------------------------------------------------------
// Interface
// ---------------------------------------------------------------------------------------------------------

async function loadView() {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const mod = await server.ssrLoadModule('/src/components/KnowledgeStorageSection.tsx');
    return mod.KnowledgeStorageView as React.ComponentType<Record<string, unknown>>;
  } finally {
    await server.close();
  }
}

const READY: KnowledgeStorageSnapshot = {
  backend: 'indexeddb',
  usedBytes: 14_540,
  limitBytes: 50 * 1024 * 1024,
  recordCount: 12,
  degradedCode: null,
  clearPending: false,
  clearDurable: false,
};

test('UI: Knowledge Storage shows the real figures, the limit, and a confirmation before clearing', async () => {
  const View = await loadView();
  const noop = () => {};
  const render = (props: Record<string, unknown>) =>
    renderToStaticMarkup(
      React.createElement(View, {
        snapshot: READY,
        confirming: false,
        clearing: false,
        result: null,
        onRequestClear: noop,
        onCancelClear: noop,
        onConfirmClear: noop,
        ...props,
      })
    );

  const idle = render({});
  assert.ok(idle.includes('aria-label="Knowledge Storage"'));
  assert.ok(idle.includes('Saved on this device'));
  assert.ok(idle.includes('About 14 KB'));
  assert.ok(idle.includes('of 50 MB limit'));
  assert.match(idle, /Saved items<\/dt><dd[^>]*>12</);
  assert.ok(idle.includes('Clear knowledge cache'));
  assert.equal(idle.includes('Clear all saved knowledge?'), false, 'nothing is cleared without a confirmation step');
  assert.ok(idle.includes('not a full offline mode'));

  const loading = render({ snapshot: null });
  assert.ok(loading.includes('Reading storage'));
  assert.ok(/<button[^>]*disabled/.test(loading), 'cannot clear while the figures are still loading');

  const confirming = render({ confirming: true });
  assert.ok(confirming.includes('aria-label="Confirm clearing saved knowledge"'));
  assert.ok(confirming.includes('Clear all saved knowledge?'));
  assert.ok(confirming.includes('preferences, spoiler settings and exploration history are kept'));
  assert.ok(confirming.includes('Clear saved knowledge'));
  assert.ok(confirming.includes('Cancel'));

  assert.ok(render({ clearing: true }).includes('Clearing…'));

  const unknown = render({ snapshot: { ...READY, usedBytes: null, recordCount: null } });
  assert.ok(unknown.includes('Unknown'), 'a figure that could not be read is not invented');
});

test('UI: memory mode, pending clears and each clear outcome are described plainly', async () => {
  const View = await loadView();
  const noop = () => {};
  const render = (props: Record<string, unknown>) =>
    renderToStaticMarkup(
      React.createElement(View, {
        snapshot: READY,
        confirming: false,
        clearing: false,
        result: null,
        onRequestClear: noop,
        onCancelClear: noop,
        onConfirmClear: noop,
        ...props,
      })
    );

  const memory = render({
    snapshot: { ...READY, backend: 'memory', degradedCode: 'UNAVAILABLE', limitBytes: 10 * 1024 * 1024 },
  });
  assert.ok(memory.includes('Memory only (this session)'));
  assert.ok(memory.includes('isn’t available in this browser'));
  assert.ok(memory.includes('of 10 MB limit'));
  assert.equal(memory.includes('Saved on this device'), false);

  const memoryOpenFailure = render({ snapshot: { ...READY, backend: 'memory', degradedCode: 'OPEN_FAILED' } });
  assert.ok(memoryOpenFailure.includes('couldn’t be opened right now'));

  const durable = render({ snapshot: { ...READY, clearPending: true, clearDurable: true } });
  assert.ok(durable.includes('will stay hidden after a reload'));
  const notDurable = render({ snapshot: { ...READY, clearPending: true, clearDurable: false } });
  assert.ok(notDurable.includes('may reappear after a reload'));

  assert.ok(render({ result: { status: 'cleared' } }).includes('Saved knowledge cleared.'));
  const hidden = render({ result: { status: 'hidden' } });
  assert.ok(hidden.includes('is hidden, but storage couldn’t be cleared yet'));
  assert.equal(hidden.includes('Saved knowledge cleared.'), false, 'a hidden-but-not-cleared state is never called cleared');
  const failed = render({ result: { status: 'failed' } });
  assert.ok(failed.includes('Couldn’t clear saved knowledge. Some of it may reappear after you reload.'));
  assert.equal(failed.includes('Saved knowledge cleared.'), false);
  assert.ok(render({ result: { status: 'cleared' } }).includes('aria-live="polite"'));
});
