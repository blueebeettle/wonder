import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { WikipediaKnowledgeProvider } from '../src/services/knowledge/wikipediaProvider.ts';
import type { KnowledgeCache } from '../src/services/knowledge/knowledgeCache.ts';
import type { KnowledgeSearchResult, KnowledgeTopic } from '../src/types/knowledge.ts';
import {
  DAY,
  HOUR,
  START,
  assertRejectsWith,
  brokenCaches,
  createEnv,
  deferred,
  flush,
  hangUntilAborted,
  installBrowserGlobals,
  installNet,
  json,
  networkFailure,
  stable,
  tick,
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

// ---------------------------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------------------------

const SEARCH_KEY = 'wikipedia:search-results:en:v1:limit=5:ada';
const SUMMARY_KEY = 'wikipedia:topic-summary:en:v1:Ada_Lovelace';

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

function summaryBody(overrides: Record<string, unknown> = {}) {
  return {
    type: 'standard',
    title: 'Ada Lovelace',
    titles: {
      canonical: 'Ada_Lovelace',
      normalized: 'Ada Lovelace',
      display: 'Ada Lovelace',
    },
    pageid: 984,
    wikibase_item: 'Q7259',
    description: 'English mathematician',
    extract: 'Augusta Ada King, Countess of Lovelace, was an English mathematician.',
    revision: '1234567890',
    content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Ada_Lovelace' } },
    ...overrides,
  };
}

const THUMBNAIL = {
  source: 'https://upload.wikimedia.org/ada.jpg',
  width: 320,
  height: 400,
};

const isSearch = (url: URL) => url.pathname.endsWith('/search/page');
const isSummary = (url: URL) => url.pathname.includes('/page/summary/');
const isPageImages = (url: URL) => url.searchParams.get('prop') === 'pageimages';
const isImageInfo = (url: URL) => url.searchParams.get('prop') === 'imageinfo';

function imageInfoBody(licenseShortName: string) {
  return {
    query: {
      pages: [
        {
          imageinfo: [
            {
              extmetadata: {
                LicenseShortName: { value: licenseShortName },
                LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
                Artist: { value: '<a href="https://example.org/u">Margaret Carpenter</a>' },
              },
            },
          ],
        },
      ],
    },
  };
}

/** Summary + thumbnail verification, with the licence of the page image configurable per test. */
function summaryNet(options: {
  body?: Record<string, unknown>;
  license?: string;
  imageCheck?: NetHandler;
}): NetHandler {
  return (url, init) => {
    if (isSummary(url)) return json(summaryBody(options.body));
    if (options.imageCheck && (isPageImages(url) || isImageInfo(url))) {
      return options.imageCheck(url, init);
    }
    if (isPageImages(url)) return json({ query: { pages: [{ pageimage: 'Ada.jpg' }] } });
    if (isImageInfo(url)) return json(imageInfoBody(options.license ?? 'CC BY-SA 4.0'));
    return json({}, 404);
  };
}

function stored(env: CacheEnv, key: string) {
  return stable(env.records().get(key)!);
}

function provider(env: CacheEnv, cache: KnowledgeCache | null = env.openCache()) {
  return new WikipediaKnowledgeProvider({ cache, now: env.now });
}

const summaryCalls = (calls: string[]) =>
  calls.filter((call) => call.includes('/page/summary/')).length;

// ---------------------------------------------------------------------------------------------------------
// Search results
// ---------------------------------------------------------------------------------------------------------

test('search results are persisted and reused by a new provider instance without a request', async () => {
  const env = createEnv();
  const net = installNet(() => json(searchBody(['Ada Lovelace', 'Ada (programming language)'])));
  const cache = env.openCache();
  const live = await provider(env, cache).searchTopics('Ada', { limit: 5 });
  await flush(cache);

  assert.equal(net.calls.length, 1);
  assert.deepEqual([...env.records().keys()], [SEARCH_KEY]);
  const record = env.records().get(SEARCH_KEY)!;
  assert.equal(record.provider, 'wikipedia');
  assert.equal(record.dataType, 'search-results');
  assert.equal(record.expiresAt, START + 24 * HOUR);

  const reloaded = await provider(env).searchTopics('  ADA ', { limit: 5 });
  assert.deepEqual(reloaded, live);
  assert.equal(net.calls.length, 1, 'served from the persistent cache');
});

test('search results stay fresh for 24 hours, in memory and on disk, then are fetched again', async () => {
  const env = createEnv();
  const net = installNet(() => json(searchBody(['Ada Lovelace'])));
  const cache = env.openCache();
  const warm = provider(env, cache);
  await warm.searchTopics('ada');
  await flush(cache);

  env.clock.t = START + 24 * HOUR - 1;
  await warm.searchTopics('ada');
  await provider(env).searchTopics('ada');
  assert.equal(net.calls.length, 1, 'still fresh one millisecond before expiry');

  env.clock.t = START + 24 * HOUR;
  await warm.searchTopics('ada');
  assert.equal(net.calls.length, 2, 'expired in memory and a fetch replaced it');
  await provider(env).searchTopics('ada');
  assert.equal(net.calls.length, 2, 'the refreshed record is fresh on disk too');
});

test('a record promoted from disk into memory keeps its original expiry', async () => {
  const env = createEnv();
  const net = installNet(() => json(searchBody(['Ada Lovelace'])));
  const cache = env.openCache();
  await provider(env, cache).searchTopics('ada');
  await flush(cache);

  env.clock.t = START + 23 * HOUR;
  const reloaded = provider(env);
  await reloaded.searchTopics('ada');
  assert.equal(net.calls.length, 1);

  env.clock.t = START + 24 * HOUR + 1;
  await reloaded.searchTopics('ada');
  assert.equal(net.calls.length, 2, 'promotion did not grant a fresh 24 hour lease');
});

test('the limit is part of the search cache key', async () => {
  const env = createEnv();
  const net = installNet(() => json(searchBody(['Ada Lovelace'])));
  const cache = env.openCache();
  const p = provider(env, cache);
  await p.searchTopics('ada', { limit: 5 });
  await p.searchTopics('ada', { limit: 3 });
  await flush(cache);
  assert.equal(net.calls.length, 2);
  assert.deepEqual(
    [...env.records().keys()].sort(),
    ['wikipedia:search-results:en:v1:limit=3:ada', SEARCH_KEY]
  );
});

for (const scenario of [
  { name: 'no connection', handler: (() => networkFailure()) as NetHandler },
  { name: 'a timeout', handler: ((_url, init) => hangUntilAborted(init)) as NetHandler },
  { name: 'HTTP 503', handler: (() => json({}, 503)) as NetHandler },
  { name: 'rate limiting', handler: (() => json({}, 429)) as NetHandler },
]) {
  test(`a stale search record answers ${scenario.name} and is kept`, async () => {
    const env = createEnv();
    const net = installNet(() => json(searchBody(['Ada Lovelace'])));
    const cache = env.openCache();
    const original = await provider(env, cache).searchTopics('ada');
    await flush(cache);
    const before = stored(env, SEARCH_KEY);

    env.clock.t = START + 3 * DAY;
    net.handler = scenario.handler;
    const reloadedCache = env.openCache();
    const served = await provider(env, reloadedCache).searchTopics('ada');
    await flush(reloadedCache);

    assert.deepEqual(served.map(withoutDelivery), original);
    assert.deepEqual(
      served.map((result) => result.delivery),
      original.map(() => ({ origin: 'stale-cache', retrievedAt: new Date(START).toISOString() })),
      'every suggestion says it is an expired saved copy, and when it was saved'
    );
    assert.equal(net.calls.length, 2, 'the live request was attempted first');
    assert.deepEqual(stored(env, SEARCH_KEY), before, 'the stale record is untouched');
  });
}

for (const scenario of [
  { name: 'a missing page (404)', handler: (() => json({}, 404)) as NetHandler, code: 'NOT_FOUND' },
  { name: 'a client error (400)', handler: (() => json({}, 400)) as NetHandler, code: 'HTTP_ERROR' },
  { name: 'a malformed response', handler: (() => json({ pages: 'nope' })) as NetHandler, code: 'INVALID_RESPONSE' },
]) {
  test(`a stale search record is not served for ${scenario.name}, and is not replaced`, async () => {
    const env = createEnv();
    const net = installNet(() => json(searchBody(['Ada Lovelace'])));
    const cache = env.openCache();
    await provider(env, cache).searchTopics('ada');
    await flush(cache);
    const before = stored(env, SEARCH_KEY);

    env.clock.t = START + 3 * DAY;
    net.handler = scenario.handler;
    const reloadedCache = env.openCache();
    await assertRejectsWith(provider(env, reloadedCache).searchTopics('ada'), scenario.code);
    await flush(reloadedCache);
    assert.deepEqual(stored(env, SEARCH_KEY), before);
  });
}

test('failed and malformed search responses are never persisted', async () => {
  const env = createEnv();
  const net = installNet(() => json({ pages: 'nope' }));
  const cache = env.openCache();
  const p = provider(env, cache);
  await assertRejectsWith(p.searchTopics('ada'), 'INVALID_RESPONSE');
  net.handler = () => json({}, 500);
  await assertRejectsWith(p.searchTopics('ada'), 'HTTP_ERROR');
  net.handler = () => networkFailure();
  await assertRejectsWith(p.searchTopics('ada'), 'OFFLINE');
  await flush(cache);
  assert.equal(env.records().size, 0);

  net.handler = () => json(searchBody(['Ada Lovelace']));
  assert.equal((await p.searchTopics('ada')).length, 1, 'later successful retries work');
});

test('a cancelled search is not persisted and cancellation is reported', async () => {
  const env = createEnv();
  const net = installNet((_url, init) => hangUntilAborted(init));
  const cache = env.openCache();
  const controller = new AbortController();
  const pending = provider(env, cache).searchTopics('ada', { signal: controller.signal });
  await until(() => net.calls.length === 1);
  controller.abort();
  await assertRejectsWith(pending, 'ABORTED');

  await flush(cache);
  assert.equal(env.records().size, 0);

  const aborted = new AbortController();
  aborted.abort();
  await assertRejectsWith(provider(env, cache).searchTopics('ada', { signal: aborted.signal }), 'ABORTED');
});

test('concurrent identical searches share one request, and everyone gets the same saved result', async () => {
  const env = createEnv();
  const gate = deferred<Response>();
  const net = installNet(() => gate.promise);
  const cache = env.openCache();
  const p = provider(env, cache);

  const first = p.searchTopics('ada');
  await until(() => net.calls.length === 1);
  const second = p.searchTopics('ada', { signal: new AbortController().signal });
  const third = p.searchTopics('  ADA  ');
  await tick();

  gate.resolve(json(searchBody(['Ada Lovelace'])));
  const [a, b, c] = await Promise.all([first, second, third]);
  assert.equal(net.calls.length, 1, 'one request served all three callers');
  assert.equal(a[0].title, 'Ada Lovelace');
  assert.deepEqual(b, a);
  assert.deepEqual(c, a);

  await flush(cache);
  const savedResults = env.records().get(SEARCH_KEY)!.payload as KnowledgeSearchResult[];
  assert.equal(savedResults[0].title, 'Ada Lovelace');
  assert.equal((await p.searchTopics('ada'))[0].title, 'Ada Lovelace', 'memory agrees');
  assert.equal(net.calls.length, 1);
});

test('a persisted search payload with an unexpected shape is ignored', async () => {
  const env = createEnv();
  const net = installNet(() => json(searchBody(['Ada Lovelace'])));
  const cache = env.openCache();
  await cache.write({
    key: SEARCH_KEY,
    provider: 'wikipedia',
    dataType: 'search-results',
    payload: [{ nonsense: true }],
    expiresAt: START + DAY,
  });
  const results = await provider(env, cache).searchTopics('ada');
  assert.equal(results[0].title, 'Ada Lovelace');
  assert.equal(net.calls.length, 1);
});

// ---------------------------------------------------------------------------------------------------------
// Topic summaries
// ---------------------------------------------------------------------------------------------------------

test('topic summaries persist for 7 days with canonical identity, revision, licence and thumbnail metadata', async () => {
  const env = createEnv();
  const net = installNet(summaryNet({ body: { thumbnail: THUMBNAIL } }));
  const cache = env.openCache();
  const live = await provider(env, cache).getTopicByTitle('Ada Lovelace');
  await flush(cache);

  assert.deepEqual(
    [...env.records().keys()].sort(),
    ['wikipedia:topic-summary:en:v1:Ada_Lovelace'],
    'the requested and canonical keys coincide here'
  );
  const record = env.records().get(SUMMARY_KEY)!;
  assert.equal(record.dataType, 'topic-summary');
  assert.equal(record.expiresAt, START + 7 * DAY);

  const callsAfterLive = net.calls.length;
  env.clock.t = START + 7 * DAY - 1;
  const cached = await provider(env).getTopicById('wiki:Ada_Lovelace');
  assert.equal(net.calls.length, callsAfterLive, 'no request at all, thumbnail check included');
  assert.deepEqual(withoutDelivery(cached), withoutDelivery(live));
  assert.equal(live.delivery?.origin, 'live');
  assert.deepEqual(cached.delivery, { origin: 'cache', retrievedAt: new Date(START).toISOString() });

  assert.equal(cached.id, 'wiki:Ada_Lovelace');
  assert.equal(cached.title, 'Ada Lovelace');
  assert.equal(cached.wikidataId, 'Q7259');
  assert.equal(cached.mode, 'real-world');
  assert.equal(cached.retrievedAt, new Date(START).toISOString(), 'the original retrieval time is kept');
  assert.equal(cached.sources[0].revisionId, '1234567890');
  assert.equal(cached.sources[0].license, 'CC BY-SA 4.0');
  assert.equal(cached.sources[0].licenseUrl, 'https://creativecommons.org/licenses/by-sa/4.0/');
  assert.equal(cached.sources[0].url, 'https://en.wikipedia.org/wiki/Ada_Lovelace');
  assert.equal(cached.thumbnail?.licenseShortName, 'CC BY-SA 4.0');
  assert.equal(cached.thumbnail?.artist, 'Margaret Carpenter');
  assert.match(cached.sources[0].mediaLicenseNote ?? '', /CC BY-SA 4\.0/);

  env.clock.t = START + 7 * DAY;
  await provider(env).getTopicById('wiki:Ada_Lovelace');
  assert.equal(summaryCalls(net.calls), 2, 'expired after exactly 7 days');
});

test('a redirected title is cached under both the requested and the canonical key', async () => {
  const env = createEnv();
  const net = installNet(
    summaryNet({ body: { title: 'Ada Lovelace', titles: { canonical: 'Ada_Lovelace' } } })
  );
  const cache = env.openCache();
  await provider(env, cache).getTopicByTitle('Countess of Lovelace');
  await flush(cache);
  assert.deepEqual(
    [...env.records().keys()].sort(),
    ['wikipedia:topic-summary:en:v1:Ada_Lovelace', 'wikipedia:topic-summary:en:v1:Countess_of_Lovelace']
  );

  const reloaded = provider(env);
  assert.equal((await reloaded.getTopicByTitle('Countess of Lovelace')).id, 'wiki:Ada_Lovelace');
  assert.equal((await reloaded.getTopicById('wiki:Ada_Lovelace')).title, 'Ada Lovelace');
  assert.equal(summaryCalls(net.calls), 1);
});

test('fictional classification and notes survive the cache unchanged', async () => {
  const env = createEnv();
  const net = installNet(
    summaryNet({
      body: {
        title: 'Monkey D. Luffy',
        titles: { canonical: 'Monkey_D._Luffy' },
        description: 'Fictional character in One Piece',
        extract: 'Monkey D. Luffy is a fictional character in the One Piece manga.',
        wikibase_item: 'Q1111',
      },
    })
  );
  const cache = env.openCache();
  const live = await provider(env, cache).getTopicByTitle('Monkey D. Luffy');
  await flush(cache);
  const cached = await provider(env).getTopicByTitle('Monkey D. Luffy');
  assert.equal(net.calls.length, 1);
  assert.equal(cached.mode, 'fictional');
  assert.equal(cached.classificationNote, live.classificationNote);
  assert.equal(cached.wikidataId, 'Q1111');
  assert.equal(cached.provenance, 'wikipedia');
});

test('titles that differ in more than their first letter are cached separately', async () => {
  const env = createEnv();
  const net = installNet((url) => {
    const key = decodeURIComponent(url.pathname.split('/').pop() ?? '');
    return json(
      summaryBody({ title: key, titles: { canonical: key }, description: `About ${key}` })
    );
  });
  const cache = env.openCache();
  const p = provider(env, cache);
  assert.equal((await p.getTopicByTitle('ATM')).title, 'ATM');
  assert.equal((await p.getTopicByTitle('Atm')).title, 'Atm');
  assert.equal(summaryCalls(net.calls), 2);
  assert.equal((await p.getTopicByTitle('aTM')).title, 'ATM', 'first letter is case-insensitive');
  assert.equal(summaryCalls(net.calls), 2);
});

for (const scenario of [
  { name: 'no connection', handler: (() => networkFailure()) as NetHandler },
  { name: 'a timeout', handler: ((_url, init) => hangUntilAborted(init)) as NetHandler },
  { name: 'HTTP 500', handler: (() => json({}, 500)) as NetHandler },
  { name: 'rate limiting', handler: (() => json({}, 429)) as NetHandler },
]) {
  test(`a stale topic summary answers ${scenario.name} and is kept`, async () => {
    const env = createEnv();
    const net = installNet(summaryNet({}));
    const cache = env.openCache();
    const original = await provider(env, cache).getTopicByTitle('Ada Lovelace');
    await flush(cache);
    const before = stored(env, SUMMARY_KEY);

    env.clock.t = START + 8 * DAY;
    net.handler = scenario.handler;
    const reloadedCache = env.openCache();
    const served = await provider(env, reloadedCache).getTopicByTitle('Ada Lovelace');
    await flush(reloadedCache);

    assert.deepEqual(withoutDelivery(served), withoutDelivery(original));
    assert.deepEqual(served.delivery, { origin: 'stale-cache', retrievedAt: original.retrievedAt });
    assert.deepEqual(stored(env, SUMMARY_KEY), before);
  });
}

for (const scenario of [
  { name: 'a missing article (404)', handler: (() => json({}, 404)) as NetHandler, code: 'NOT_FOUND' },
  { name: 'a client error (403)', handler: (() => json({}, 403)) as NetHandler, code: 'HTTP_ERROR' },
  { name: 'an incomplete summary', handler: (() => json({ extract: 'no title' })) as NetHandler, code: 'INVALID_RESPONSE' },
]) {
  test(`a stale topic summary is not served for ${scenario.name}, and is not replaced`, async () => {
    const env = createEnv();
    const net = installNet(summaryNet({}));
    const cache = env.openCache();
    await provider(env, cache).getTopicByTitle('Ada Lovelace');
    await flush(cache);
    const before = stored(env, SUMMARY_KEY);

    env.clock.t = START + 8 * DAY;
    net.handler = scenario.handler;
    const reloadedCache = env.openCache();
    await assertRejectsWith(
      provider(env, reloadedCache).getTopicByTitle('Ada Lovelace'),
      scenario.code
    );
    await flush(reloadedCache);
    assert.deepEqual(stored(env, SUMMARY_KEY), before);
  });
}

test('failed and malformed summaries are never persisted', async () => {
  const env = createEnv();
  const net = installNet(() => json({ extract: 'no title' }));
  const cache = env.openCache();
  const p = provider(env, cache);
  await assertRejectsWith(p.getTopicByTitle('Ada Lovelace'), 'INVALID_RESPONSE');
  net.handler = () => json({}, 404);
  await assertRejectsWith(p.getTopicByTitle('Ada Lovelace'), 'NOT_FOUND');
  net.handler = () => networkFailure();
  await assertRejectsWith(p.getTopicByTitle('Ada Lovelace'), 'OFFLINE');
  await flush(cache);
  assert.equal(env.records().size, 0);
});

test('concurrent summary requests share one lookup and one network request', async () => {
  const env = createEnv();
  const gate = deferred<Response>();
  const net = installNet((url) => (isSummary(url) ? gate.promise : json({}, 404)));
  const p = provider(env);

  const first = p.getTopicByTitle('Ada Lovelace');
  const second = p.getTopicById('wiki:Ada_Lovelace');
  const third = p.getTopicByTitle('ada Lovelace');
  await until(() => net.calls.length === 1);
  gate.resolve(json(summaryBody()));
  const [a, b, c] = await Promise.all([first, second, third]);

  assert.equal(a, b);
  assert.equal(b, c);
  assert.equal(summaryCalls(net.calls), 1);
});

test('a cancelled summary request is not persisted and does not disturb other callers', async () => {
  const env = createEnv();
  const net = installNet((_url, init) => hangUntilAborted(init));
  const cache = env.openCache();
  const p = provider(env, cache);
  const controller = new AbortController();
  const cancelled = p.getTopicByTitle('Ada Lovelace', { signal: controller.signal });
  await until(() => net.calls.length === 1);
  controller.abort();
  await assertRejectsWith(cancelled, 'ABORTED');
  await flush(cache);
  assert.equal(env.records().size, 0);

  net.handler = summaryNet({}) as NetHandler;
  assert.equal((await p.getTopicByTitle('Ada Lovelace')).title, 'Ada Lovelace');
  await flush(cache);
  assert.equal(env.records().size, 1);
});

test('a request cancelled while the thumbnail is being verified is returned but not cached', async () => {
  const env = createEnv();
  const net = installNet(
    summaryNet({ body: { thumbnail: THUMBNAIL }, imageCheck: (_url, init) => hangUntilAborted(init) })
  );
  const cache = env.openCache();
  const p = provider(env, cache);
  const controller = new AbortController();
  const pending = p.getTopicByTitle('Ada Lovelace', { signal: controller.signal });
  await until(() => net.calls.some((call) => call.includes('pageimages')));
  controller.abort();
  const topic = await pending;
  assert.equal(topic.thumbnail, undefined);

  await flush(cache);
  assert.equal(env.records().size, 0);
  await p.getTopicByTitle('Ada Lovelace');
  assert.equal(summaryCalls(net.calls), 2, 'nothing was remembered in memory either');
});

test('a summary whose thumbnail licence could not be checked is not persisted, and does not replace a stored one', async () => {
  const env = createEnv();
  const net = installNet(summaryNet({ body: { thumbnail: THUMBNAIL } }));
  const cache = env.openCache();
  await provider(env, cache).getTopicByTitle('Ada Lovelace');
  await flush(cache);
  const before = stored(env, SUMMARY_KEY);
  assert.equal((before.payload as KnowledgeTopic).thumbnail?.licenseShortName, 'CC BY-SA 4.0');

  // Past expiry, the article loads but the image check fails (offline halfway through).
  env.clock.t = START + 8 * DAY;
  net.handler = summaryNet({
    body: { thumbnail: THUMBNAIL },
    imageCheck: () => networkFailure(),
  });
  const reloadedCache = env.openCache();
  const degraded = provider(env, reloadedCache);
  const topic = await degraded.getTopicByTitle('Ada Lovelace');
  await flush(reloadedCache);
  assert.equal(topic.thumbnail, undefined, 'returned without an unverified image, as before');
  assert.match(topic.sources[0].mediaLicenseNote ?? '', /could not be verified/);
  assert.deepEqual(stored(env, SUMMARY_KEY), before, 'the complete record on disk is untouched');

  const callsBefore = summaryCalls(net.calls);
  await degraded.getTopicByTitle('Ada Lovelace');
  assert.equal(summaryCalls(net.calls), callsBefore, 'briefly remembered in memory');
  env.clock.t += 5 * 60 * 1000;
  net.handler = summaryNet({ body: { thumbnail: THUMBNAIL } });
  const recovered = await degraded.getTopicByTitle('Ada Lovelace');
  assert.equal(recovered.thumbnail?.licenseShortName, 'CC BY-SA 4.0', 'the next fetch is complete again');
});

test('a thumbnail that is definitely not usable (non-free licence) is a complete, persisted result', async () => {
  const env = createEnv();
  const net = installNet(summaryNet({ body: { thumbnail: THUMBNAIL }, license: 'Fair use' }));
  const cache = env.openCache();
  const live = await provider(env, cache).getTopicByTitle('Ada Lovelace');
  await flush(cache);
  assert.equal(live.thumbnail, undefined);
  assert.equal(env.records().size, 1);

  const callsBefore = net.calls.length;
  await provider(env).getTopicByTitle('Ada Lovelace');
  assert.equal(net.calls.length, callsBefore);
});

test('an older summary request never overwrites the result of a newer one', async () => {
  const env = createEnv();
  const gates = [deferred<Response>(), deferred<Response>()];
  let started = 0;
  const net = installNet((url) => (isSummary(url) ? gates[started++].promise : json({}, 404)));
  const cache = env.openCache();
  const p = provider(env, cache);
  const controllerA = new AbortController();
  const controllerB = new AbortController();

  const older = p.getTopicByTitle('Ada Lovelace', { signal: controllerA.signal });
  await until(() => net.calls.length === 1);
  const newer = p.getTopicByTitle('Ada Lovelace', { signal: controllerB.signal });
  await until(() => net.calls.length === 2);

  gates[1].resolve(json(summaryBody({ extract: 'Newer extract.' })));
  assert.equal((await newer).summary, 'Newer extract.');
  gates[0].resolve(json(summaryBody({ extract: 'Older extract.' })));
  assert.equal((await older).summary, 'Older extract.');

  await flush(cache);
  assert.equal((env.records().get(SUMMARY_KEY)!.payload as KnowledgeTopic).summary, 'Newer extract.');
  assert.equal((await p.getTopicByTitle('Ada Lovelace')).summary, 'Newer extract.');
});

test('a persisted summary with an unexpected shape is ignored', async () => {
  const env = createEnv();
  const net = installNet(summaryNet({}));
  const cache = env.openCache();
  await cache.write({
    key: SUMMARY_KEY,
    provider: 'wikipedia',
    dataType: 'topic-summary',
    payload: { id: 'wiki:Ada_Lovelace', title: 'No sources or mode' },
    expiresAt: START + DAY,
  });
  const topic = await provider(env, cache).getTopicByTitle('Ada Lovelace');
  assert.equal(topic.mode, 'real-world');
  assert.equal(summaryCalls(net.calls), 1);
});

// ---------------------------------------------------------------------------------------------------------
// Storage failures never get in the way of ordinary retrieval
// ---------------------------------------------------------------------------------------------------------

for (const { name, cache, lookups } of brokenCaches()) {
  test(`searches and summaries still work with ${name}`, async () => {
    const env = createEnv();
    const net = installNet(summaryNet({}));
    net.handler = (url, init) =>
      isSearch(url) ? json(searchBody(['Ada Lovelace'])) : (summaryNet({}) as NetHandler)(url, init);
    const p = new WikipediaKnowledgeProvider({ cache, now: env.now, readBudgetMs: 20 });

    const started = Date.now();
    assert.equal((await p.searchTopics('ada'))[0].title, 'Ada Lovelace');
    assert.equal((await p.getTopicByTitle('Ada Lovelace')).title, 'Ada Lovelace');
    assert.ok(Date.now() - started < 2000);
    assert.equal(net.calls.length, 2);
    if (name === 'a cache that never answers') {
      assert.equal(lookups(), 1, 'after one slow read the cache is bypassed, not waited on again');
    }
  });
}

test('failing IndexedDB operations degrade to memory and never fail a request', async () => {
  for (const failure of ['error', 'quota', 'abort', 'throw'] as const) {
    const env = createEnv();
    const net = installNet(summaryNet({}));
    env.fake.failAlways('transaction', failure);
    env.fake.failAlways('put', failure);
    env.fake.failAlways('get', failure);
    const cache = env.openCache();
    const p = provider(env, cache);
    assert.equal((await p.getTopicByTitle('Ada Lovelace')).title, 'Ada Lovelace', failure);
    assert.equal((await p.getTopicByTitle('Ada Lovelace')).title, 'Ada Lovelace');
    assert.equal(summaryCalls(net.calls), 1, `${failure}: the in-memory layer still works`);
  }
});

test('a provider with a null cache never touches persistent storage', async () => {
  const env = createEnv();
  const net = installNet(summaryNet({}));
  const p = provider(env, null);
  await p.getTopicByTitle('Ada Lovelace');
  await p.getTopicByTitle('Ada Lovelace');
  assert.equal(summaryCalls(net.calls), 1);
  assert.equal(env.fake.hasDatabase('wonder-knowledge-cache'), false);
});
