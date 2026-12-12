/**
 * Stage 3E.7 regression tests for the caching milestone corrections:
 *  - Wikipedia search requests are shared between identical callers, each of which can cancel independently
 *  - search suggestions served from an expired saved copy say so
 *  - the enrichment memo expires with the oldest knowledge it was built from
 *  - expired saved labels and type data make the enrichment's delivery "expired saved copy"
 *  - callers that are already cancelled do not start Wikidata lookups
 */
import test, { after, before, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getKnowledgeCache, type KnowledgeCache } from '../src/services/knowledge/knowledgeCache.ts';
import { clearClassificationCache } from '../src/services/knowledge/classificationEngine.ts';
import { clearKnowledgeStorage } from '../src/services/knowledge/knowledgeStorage.ts';
import {
  clearWikidataEnrichmentCache,
  enrichTopicWithWikidata,
} from '../src/services/knowledge/wikidataEnrichment.ts';
import { WikidataProvider, wikidataProvider } from '../src/services/knowledge/wikidataProvider.ts';
import { WikipediaKnowledgeProvider } from '../src/services/knowledge/wikipediaProvider.ts';
import type { KnowledgeSearchResult } from '../src/types/knowledge.ts';
import {
  DAY,
  START,
  assertRejectsWith,
  createEnv,
  deferred,
  flush,
  hangUntilAborted,
  installBrowserGlobals,
  installNet,
  json,
  networkFailure,
  until,
  withoutDelivery,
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

const ISO_START = new Date(START).toISOString();

// ---------------------------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------------------------

const SEARCH_KEY = 'wikipedia:search-results:en:v1:limit=5:ada';

function searchBody(titles: string[]) {
  return {
    pages: titles.map((title, index) => ({
      id: index + 1,
      key: title.replace(/ /g, '_'),
      title,
      description: `${title} (description)`,
      thumbnail: null,
    })),
  };
}

function wikipedia(env: CacheEnv, cache: KnowledgeCache = env.openCache()) {
  return new WikipediaKnowledgeProvider({ cache, now: env.now });
}

const idSnak = (property: string, id: string) => ({
  snaktype: 'value',
  property,
  datatype: 'wikibase-item',
  datavalue: { type: 'wikibase-entityid', value: { id } },
});

const statement = (subject: string, property: string, target: string) => ({
  id: `${subject}$${property}`,
  rank: 'normal',
  mainsnak: idSnak(property, target),
});

const WIKIDATA: Record<string, Record<string, unknown>> = {
  Q100: {
    id: 'Q100',
    labels: { en: { value: 'Test Person' } },
    descriptions: { en: { value: 'a person' } },
    claims: {
      P31: [statement('Q100', 'P31', 'Q5')],
      P106: [statement('Q100', 'P106', 'Q170790')],
      P69: [statement('Q100', 'P69', 'Q888')],
    },
    sitelinks: {},
  },
  Q101: {
    id: 'Q101',
    labels: { en: { value: 'Other Person' } },
    descriptions: { en: { value: 'another person' } },
    claims: {
      P106: [statement('Q101', 'P106', 'Q170790')],
      P69: [statement('Q101', 'P69', 'Q888')],
    },
    sitelinks: {},
  },
  Q5: { id: 'Q5', labels: { en: { value: 'human' } }, claims: {} },
  Q170790: { id: 'Q170790', labels: { en: { value: 'mathematician' } } },
  Q888: { id: 'Q888', labels: { en: { value: 'Some College' } } },
  P31: { id: 'P31', labels: { en: { value: 'instance of' } } },
  P106: { id: 'P106', labels: { en: { value: 'occupation' } } },
  P69: { id: 'P69', labels: { en: { value: 'educated at' } } },
};

const idsOf = (url: URL) => (url.searchParams.get('ids') ?? '').split('|').filter(Boolean);

const wikidataNet = (): NetHandler => (url) =>
  json({
    entities: Object.fromEntries(
      idsOf(url).map((id) => [id, WIKIDATA[id] ?? { id, missing: '' }])
    ),
  });

/** wbgetentities for any id: a labelled entity. */
const anyLabelNet = (): NetHandler => (url) =>
  json({
    entities: Object.fromEntries(
      idsOf(url).map((id) => [id, { id, labels: { en: { value: `Label ${id}` } }, descriptions: {} }])
    ),
  });

const entityKey = (id: string) => `wikidata:entity:en:v1:entity:${id}`;
const labelKey = (id: string) => `wikidata:entity:en:v1:label:${id}`;
const rawClaimsKey = (id: string) => `wikidata:entity:en:v1:raw:claims:${id}`;

// ---------------------------------------------------------------------------------------------------------
// Search request sharing and independent cancellation
// ---------------------------------------------------------------------------------------------------------

/**
 * The harness shortens request timeouts to a few milliseconds, which would abort a pending request by itself and
 * blur whether a cancellation propagated. These tests turn timeouts off, so an abort can only be a cancellation.
 */
function withoutRequestTimeouts() {
  const bag = globalThis as unknown as { window: { setTimeout: unknown } };
  const original = bag.window.setTimeout;
  bag.window.setTimeout = () => 0;
  return () => {
    bag.window.setTimeout = original;
  };
}

/** A scripted search endpoint that records the signal each request was made with. */
function recordingNet(respond: NetHandler) {
  const signals: AbortSignal[] = [];
  const net = installNet((url, init) => {
    if (init?.signal) signals.push(init.signal);
    return respond(url, init);
  });
  return { net, signals };
}

test('cancelling one of several callers rejects only that caller; the shared request carries on and is saved', async () => {
  const restoreTimers = withoutRequestTimeouts();
  const env = createEnv();
  const gate = deferred<Response>();
  const { net, signals } = recordingNet(() => gate.promise);
  const cache = env.openCache();
  const p = wikipedia(env, cache);

  const leaving = new AbortController();
  const first = p.searchTopics('ada', { signal: leaving.signal });
  await until(() => net.calls.length === 1);
  const staying = p.searchTopics('ada');

  leaving.abort();
  await assertRejectsWith(first, 'ABORTED');
  assert.equal(signals[0].aborted, false, 'someone still wants the result, so the request is not cancelled');

  gate.resolve(json(searchBody(['Ada Lovelace'])));
  assert.equal((await staying)[0].title, 'Ada Lovelace');
  assert.equal(net.calls.length, 1);

  await flush(cache);
  assert.ok(env.records().has(SEARCH_KEY), 'the result was kept, because it was still wanted');
  restoreTimers();
});

test('when every caller cancels, the request is cancelled and nothing is saved; the next caller starts afresh', async () => {
  const restoreTimers = withoutRequestTimeouts();
  const env = createEnv();
  const { net, signals } = recordingNet((_url, init) => hangUntilAborted(init));
  const cache = env.openCache();
  const p = wikipedia(env, cache);

  const a = new AbortController();
  const b = new AbortController();
  const first = p.searchTopics('ada', { signal: a.signal });
  await until(() => net.calls.length === 1);
  const second = p.searchTopics('ada', { signal: b.signal });

  a.abort();
  await assertRejectsWith(first, 'ABORTED');
  assert.equal(signals[0].aborted, false, 'one caller is still waiting');
  b.abort();
  assert.equal(signals[0].aborted, true, 'the last caller leaving cancels the request itself, immediately');
  await assertRejectsWith(second, 'ABORTED');

  await flush(cache);
  assert.equal(env.records().size, 0, 'a cancelled search is never saved');

  net.handler = () => json(searchBody(['Ada Lovelace']));
  assert.equal((await p.searchTopics('ada'))[0].title, 'Ada Lovelace');
  assert.equal(net.calls.length, 2, 'the next caller did not join the cancelled request');
  restoreTimers();
});

test('a caller that is already cancelled starts nothing and does not disturb a shared request', async () => {
  const restoreTimers = withoutRequestTimeouts();
  const env = createEnv();
  const gate = deferred<Response>();
  const { net, signals } = recordingNet(() => gate.promise);
  const p = wikipedia(env);

  const cancelled = new AbortController();
  cancelled.abort();
  await assertRejectsWith(p.searchTopics('ada', { signal: cancelled.signal }), 'ABORTED');
  assert.equal(net.calls.length, 0, 'no request for a caller that has already given up');

  const live = p.searchTopics('ada');
  await until(() => net.calls.length === 1);
  await assertRejectsWith(p.searchTopics('ada', { signal: cancelled.signal }), 'ABORTED');
  assert.equal(signals[0].aborted, false);
  gate.resolve(json(searchBody(['Ada Lovelace'])));
  assert.equal((await live)[0].title, 'Ada Lovelace');
  assert.equal(net.calls.length, 1);
  restoreTimers();
});

test('searches that differ in text or limit are separate requests', async () => {
  const env = createEnv();
  const net = installNet(() => json(searchBody(['Result'])));
  const p = wikipedia(env);
  await Promise.all([
    p.searchTopics('ada', { limit: 5 }),
    p.searchTopics('ada', { limit: 3 }),
    p.searchTopics('grace', { limit: 5 }),
  ]);
  assert.equal(net.calls.length, 3);
});

test('a failed shared search fails every caller with the same error, and the next search tries again', async () => {
  const env = createEnv();
  const gate = deferred<Response>();
  const net = installNet(() => gate.promise);
  const p = wikipedia(env);

  const first = p.searchTopics('ada');
  await until(() => net.calls.length === 1);
  const second = p.searchTopics('ada');
  gate.reject(new TypeError('fetch failed'));
  await assertRejectsWith(first, 'OFFLINE');
  await assertRejectsWith(second, 'OFFLINE');
  assert.equal(net.calls.length, 1);

  net.handler = () => json(searchBody(['Ada Lovelace']));
  assert.equal((await p.searchTopics('ada'))[0].title, 'Ada Lovelace');
  assert.equal(net.calls.length, 2, 'a failure is not remembered or shared with later callers');
});

test('a cache clear during a shared search: callers still get results, nothing is saved, the next search is new', async () => {
  const env = createEnv();
  const gate = deferred<Response>();
  let started = 0;
  const net = installNet(() => (started++ === 0 ? gate.promise : json(searchBody(['Fresh']))));
  const cache = env.openCache();
  const p = wikipedia(env, cache);

  const before = p.searchTopics('ada');
  await until(() => net.calls.length === 1);
  p.invalidateCaches();
  await cache.clear();

  assert.equal((await p.searchTopics('ada'))[0].title, 'Fresh', 'a search after the clear does not join the old request');
  gate.resolve(json(searchBody(['Old'])));
  assert.equal((await before)[0].title, 'Old');
  await flush(cache);
  const saved = env.records().get(SEARCH_KEY)?.payload as KnowledgeSearchResult[] | undefined;
  assert.notEqual(saved?.[0]?.title, 'Old', 'a response from before the clear was not saved');
});

// ---------------------------------------------------------------------------------------------------------
// Stale search suggestions
// ---------------------------------------------------------------------------------------------------------

test('suggestions from an expired saved copy are tagged, are not remembered, and live ones carry no tag', async () => {
  const env = createEnv();
  const net = installNet(() => json(searchBody(['Ada Lovelace', 'Ada Palmer'])));
  const cache = env.openCache();
  const live = await wikipedia(env, cache).searchTopics('ada');
  assert.equal(live.every((result) => result.delivery === undefined), true, 'live results carry no tag');
  await flush(cache);

  // A fresh saved copy is not tagged either.
  const reloadedFresh = await wikipedia(env).searchTopics('ada');
  assert.equal(reloadedFresh.every((result) => result.delivery === undefined), true);
  assert.equal(net.calls.length, 1);

  env.clock.t = START + 3 * DAY;
  net.handler = () => networkFailure();
  const p = wikipedia(env);
  const stale = await p.searchTopics('ada');
  assert.deepEqual(stale.map(withoutDelivery), live);
  assert.deepEqual(
    stale.map((result) => result.delivery),
    [
      { origin: 'stale-cache', retrievedAt: ISO_START },
      { origin: 'stale-cache', retrievedAt: ISO_START },
    ]
  );

  // The tagged copy was not put in memory: the same provider retries the source, and recovers.
  net.handler = () => json(searchBody(['Ada Lovelace', 'Ada Palmer']));
  const recovered = await p.searchTopics('ada');
  assert.equal(recovered.every((result) => result.delivery === undefined), true, 'recovered results are live again');
  assert.equal(net.calls.length, 3);
});

async function loadSearchSuggestions() {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const mod = await server.ssrLoadModule('/src/components/SearchSuggestions.tsx');
    return mod.SearchSuggestions as React.ComponentType<Record<string, unknown>>;
  } finally {
    await server.close();
  }
}

test('UI: stale suggestions say so, with the date; live and fresh suggestions say nothing', async () => {
  const SearchSuggestions = await loadSearchSuggestions();
  const result = (extra: Partial<KnowledgeSearchResult> = {}): KnowledgeSearchResult => ({
    id: 'wiki:Ada_Lovelace',
    title: 'Ada Lovelace',
    description: 'English mathematician',
    provider: 'wikipedia',
    ...extra,
  });
  const render = (results: KnowledgeSearchResult[], extra: Record<string, unknown> = {}) =>
    renderToStaticMarkup(
      React.createElement(SearchSuggestions, {
        query: 'ada',
        results,
        isLoading: false,
        error: null,
        activeIndex: -1,
        onSelect: () => {},
        onRetry: () => {},
        ...extra,
      })
    );

  const live = render([result()]);
  assert.ok(live.includes('Ada Lovelace'));
  assert.equal(live.includes('data-knowledge-freshness'), false);

  const stale = render([
    result({ delivery: { origin: 'stale-cache', retrievedAt: ISO_START } }),
    result({ id: 'wiki:Ada_Palmer', title: 'Ada Palmer', delivery: { origin: 'stale-cache', retrievedAt: ISO_START } }),
  ]);
  assert.ok(stale.includes('Ada Lovelace') && stale.includes('Ada Palmer'), 'saved suggestions are still usable');
  assert.ok(stale.includes('data-knowledge-freshness="stale"'));
  assert.ok(stale.includes('Showing a saved copy retrieved'));
  assert.ok(stale.includes('Wikipedia could not be reached to check for updates'));
  assert.equal((stale.match(/data-knowledge-freshness/g) ?? []).length, 1, 'one note for the list, not one per row');

  // Never shown while loading or alongside an error.
  assert.equal(render([result({ delivery: { origin: 'stale-cache', retrievedAt: ISO_START } })], { isLoading: true }).includes('data-knowledge-freshness'), false);
  assert.equal(render([], { error: 'boom' }).includes('data-knowledge-freshness'), false);
});

// ---------------------------------------------------------------------------------------------------------
// Wikidata: callers that are already cancelled
// ---------------------------------------------------------------------------------------------------------

function countingProvider(env: CacheEnv) {
  const cache = env.openCache();
  let lookups = 0;
  const original = cache.lookup.bind(cache);
  cache.lookup = ((...args: Parameters<typeof original>) => {
    lookups += 1;
    return original(...args);
  }) as typeof cache.lookup;
  return { provider: new WikidataProvider({ cache, now: env.now }), lookups: () => lookups };
}

test('a cancelled caller does not start an entity lookup: no cache read, no request', async () => {
  const env = createEnv();
  const net = installNet(wikidataNet());
  const { provider, lookups } = countingProvider(env);
  const cancelled = new AbortController();
  cancelled.abort();

  await assertRejectsWith(provider.getEntity('Q100', cancelled.signal), 'ABORTED');
  assert.equal(net.calls.length, 0);
  assert.equal(lookups(), 0);

  assert.equal((await provider.getEntity('Q100')).label, 'Test Person', 'the entity can still be loaded by a caller that wants it');
  assert.equal(net.calls.length, 1);
});

test('cancelled callers do not start batch lookups: no cache read, no request', async () => {
  const env = createEnv();
  const net = installNet(anyLabelNet());
  const { provider, lookups } = countingProvider(env);
  const cancelled = new AbortController();
  cancelled.abort();
  const ids = ['Q1', 'Q2', 'Q3'];

  await assertRejectsWith(provider.getLabelsBatch(ids, cancelled.signal), 'ABORTED');
  await assertRejectsWith(provider.getLabelsBatchDetailed(ids, cancelled.signal), 'ABORTED');
  await assertRejectsWith(provider.getEntitiesLightBatch(ids, 'claims', cancelled.signal), 'ABORTED');
  await assertRejectsWith(provider.getEntitiesLightBatchDetailed(ids, 'claims', cancelled.signal), 'ABORTED');
  assert.equal(net.calls.length, 0);
  assert.equal(lookups(), 0);

  assert.equal((await provider.getLabelsBatch(ids)).size, 3);
  assert.equal(net.calls.length, 1);
});

// ---------------------------------------------------------------------------------------------------------
// Enrichment: memo expiry and stale label / type propagation (the app's own provider singletons)
// ---------------------------------------------------------------------------------------------------------

function withClock(start = START) {
  const clock = { t: start };
  const stub = mock.method(Date, 'now', () => clock.t);
  return { clock, restore: () => stub.mock.restore() };
}

async function sharedFlush() {
  await getKnowledgeCache().read('flush-marker', { touch: false });
}

/** Forgets everything held in memory (as a reload would), leaving the saved records. */
function forgetMemory() {
  wikidataProvider.invalidateCaches();
  clearWikidataEnrichmentCache();
  clearClassificationCache();
}

const idsRequested = (calls: string[], kind: (url: URL) => boolean) =>
  calls.map((call) => new URL(call)).filter(kind);
const requestedLabel = (id: string) => (url: URL) =>
  url.searchParams.get('props') === 'labels|descriptions' && idsOf(url).includes(id);
const requestedClaims = (id: string) => (url: URL) =>
  url.searchParams.get('props') === 'claims' && idsOf(url).includes(id);

test('the enrichment memo expires with the oldest knowledge it was built from, not just the entity', async () => {
  const { clock, restore } = withClock();
  try {
    const net = installNet(wikidataNet());
    await clearKnowledgeStorage();
    const cache = getKnowledgeCache();

    // Day 0: everything is retrieved, and everything expires on day 7.
    await enrichTopicWithWikidata('Q100');
    await sharedFlush();

    // Day 6: only the entity is retrieved again (it now stays fresh until day 13); labels and types are not.
    clock.t = START + 6 * DAY;
    await cache.delete(entityKey('Q100'));
    forgetMemory();
    const callsBefore = net.calls.length;
    const rebuilt = await enrichTopicWithWikidata('Q100');
    assert.equal(rebuilt.partial, false);
    assert.equal(net.calls.length, callsBefore + 1, 'only the entity was requested');
    await sharedFlush();

    // Day 6.5: still remembered, no requests.
    clock.t = START + 6.5 * DAY;
    const remembered = await enrichTopicWithWikidata('Q100');
    assert.equal(remembered.delivery?.origin, 'cache', 'a remembered result is never presented as fresh');
    assert.equal(net.calls.length, callsBefore + 1);

    // Day 8: the entity is still fresh, but the labels and type data behind the memo are not. It must not be served.
    clock.t = START + 8 * DAY;
    const afterExpiry = await enrichTopicWithWikidata('Q100');
    assert.equal(afterExpiry.partial, false);
    assert.ok(net.calls.length > callsBefore + 1, 'the memo was not served past the freshness of its labels');
    const requested = [...idsRequested(net.calls.slice(callsBefore + 1), () => true)];
    assert.ok(requested.some(requestedLabel('Q170790')), 'the relationship labels were requested again');
    assert.ok(requested.some(requestedClaims('Q5')), 'the type hierarchy was requested again, so it expires too');
    assert.equal(afterExpiry.relationships.length, 3);
  } finally {
    restore();
  }
});

test('labels reused from memory also bound the memo: a newer entity does not extend them', async () => {
  const { clock, restore } = withClock();
  try {
    const net = installNet(wikidataNet());
    await clearKnowledgeStorage();

    // Day 0: Q100's labels are retrieved (and held in memory until day 7).
    await enrichTopicWithWikidata('Q100');
    await sharedFlush();

    // Day 6: a different entity that needs the same labels. Its entity is new; its labels come from memory.
    clock.t = START + 6 * DAY;
    const callsBefore = net.calls.length;
    const other = await enrichTopicWithWikidata('Q101');
    assert.equal(other.relationships.length, 2);
    assert.equal(
      net.calls.length,
      callsBefore + 1,
      'only the new entity was requested; its labels came from memory'
    );

    // Day 8: the entity is fresh until day 13, but the labels behind the memo expired on day 7.
    clock.t = START + 8 * DAY;
    const calls = net.calls.length;
    const later = await enrichTopicWithWikidata('Q101');
    assert.equal(later.partial, false);
    assert.ok(net.calls.length > calls, 'the memo did not outlive the labels it was built from');
    assert.ok(
      idsRequested(net.calls.slice(calls), () => true).some(requestedLabel('Q170790')),
      'the labels were retrieved again'
    );
  } finally {
    restore();
  }
});

test('the enrichment memo is never kept beyond the entity itself', async () => {
  const { clock, restore } = withClock();
  try {
    const net = installNet(wikidataNet());
    await clearKnowledgeStorage();
    await enrichTopicWithWikidata('Q100');
    await sharedFlush();

    clock.t = START + 7 * DAY + 1;
    const calls = net.calls.length;
    const later = await enrichTopicWithWikidata('Q100');
    assert.ok(net.calls.length > calls, 'a week-old result is rebuilt');
    assert.equal(later.delivery?.origin, 'live');
  } finally {
    restore();
  }
});

for (const scenario of [
  {
    name: 'relationship labels',
    // Day 6 refresh: the entity and the type data are re-retrieved, so only the labels will have expired by day 8.
    refresh: async (cache: KnowledgeCache) => {
      await cache.delete(entityKey('Q100'));
      await cache.delete(rawClaimsKey('Q5'));
    },
  },
  {
    name: 'type data',
    // Day 6 refresh: the entity and every label are re-retrieved, so only the type hierarchy will have expired.
    refresh: async (cache: KnowledgeCache) => {
      await cache.delete(entityKey('Q100'));
      for (const id of ['Q5', 'Q170790', 'Q888', 'P31', 'P106', 'P69']) await cache.delete(labelKey(id));
    },
  },
]) {
  test(`expired saved ${scenario.name} make the whole enrichment an expired saved copy, dated by the oldest part`, async () => {
    const { clock, restore } = withClock();
    try {
      const net = installNet(wikidataNet());
      await clearKnowledgeStorage();
      const cache = getKnowledgeCache();
      await enrichTopicWithWikidata('Q100');
      await sharedFlush();

      clock.t = START + 6 * DAY;
      await scenario.refresh(cache);
      forgetMemory();
      await enrichTopicWithWikidata('Q100');
      await sharedFlush();

      // Day 8, source unreachable: the entity is a fresh saved copy; only the ${scenario.name} are expired.
      clock.t = START + 8 * DAY;
      forgetMemory();
      net.handler = () => networkFailure();
      const offline = await enrichTopicWithWikidata('Q100');
      assert.equal(offline.entity.delivery?.origin, 'cache', 'the entity itself is not expired');
      assert.equal(offline.partial, false, 'nothing is missing');
      assert.equal(offline.relationships.length, 3, 'the saved relationships are all still there');
      assert.deepEqual(
        offline.delivery,
        { origin: 'stale-cache', retrievedAt: ISO_START },
        'delivery says expired saved copy, dated when the expired part was retrieved'
      );

      // It was not remembered: once the source is back, the result is rebuilt from live knowledge.
      net.handler = wikidataNet();
      const calls = net.calls.length;
      const recovered = await enrichTopicWithWikidata('Q100');
      assert.ok(net.calls.length > calls, 'the expired result was not served from memory');
      assert.notEqual(recovered.delivery?.origin, 'stale-cache');
    } finally {
      restore();
    }
  });
}

test('an enrichment built only from fresh knowledge is still remembered and still not announced', async () => {
  const { restore } = withClock();
  try {
    const net = installNet(wikidataNet());
    await clearKnowledgeStorage();
    const first = await enrichTopicWithWikidata('Q100');
    assert.equal(first.delivery?.origin, 'live');
    const calls = net.calls.length;
    const again = await enrichTopicWithWikidata('Q100');
    assert.equal(net.calls.length, calls, 'no requests for a fresh, remembered result');
    assert.equal(again.delivery?.origin, 'cache');
    assert.equal(again.partial, false);
  } finally {
    restore();
  }
});

test('UI: an enrichment that is an expired saved copy because of its labels shows the expired-copy note', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const panel = await server.ssrLoadModule('/src/components/graph/TopicInfoPanel.tsx');
    const html = renderToStaticMarkup(
      React.createElement(panel.TopicInfoPanel as React.ComponentType<Record<string, unknown>>, {
        selectedNode: { id: 'Q7259', title: 'Ada Lovelace', category: 'Person', summary: 's', mode: 'real-world', wikidataId: 'Q7259' },
        knowledgeTopic: {
          id: 'Q7259', title: 'Ada Lovelace', description: 'd', summary: 's', mode: 'real-world', wikidataId: 'Q7259',
          retrievedAt: ISO_START, provenance: 'wikipedia',
          sources: [{ id: 'wikipedia:1', provider: 'wikipedia', title: 'Ada Lovelace', retrievedAt: ISO_START }],
        },
        wikidataState: {
          status: 'ready',
          error: null,
          data: {
            entity: {
              id: 'Q7259', label: 'Ada Lovelace', entityTypeIds: [], sitelinks: {}, statements: [], retrievedAt: ISO_START,
              delivery: { origin: 'cache', retrievedAt: ISO_START },
              source: { id: 'wikidata:Q7259', provider: 'wikidata', title: 'Ada Lovelace', retrievedAt: ISO_START, license: 'CC0 1.0' },
            },
            classification: 'real-world', contentMode: 'real-world', classificationLabel: 'Real-World Entity',
            classificationNote: 'n', relationships: [], partial: false,
            delivery: { origin: 'stale-cache', retrievedAt: ISO_START },
          },
        },
        connectedEntries: [],
        canExpand: false,
        expansionStatus: 'unexpanded',
        onExpandNode: () => {},
        onSelectNode: () => {},
        onClose: () => {},
      })
    );
    assert.ok(html.includes('data-knowledge-freshness="stale"'));
    assert.ok(html.includes('Wikidata could not be reached to check for updates'));
    assert.equal(html.includes('data-knowledge-partial'), false);
  } finally {
    await server.close();
  }
});

