import test, { after, before, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { getKnowledgeCache } from '../src/services/knowledge/knowledgeCache.ts';
import {
  SAVED_COPY_NOTICE_AFTER_MS,
  describeIncompleteness,
  describeKnowledgeFreshness,
  describeKnowledgeNotice,
  formatRetrievalDate,
} from '../src/services/knowledge/knowledgeFreshness.ts';
import { clearKnowledgeStorage } from '../src/services/knowledge/knowledgeStorage.ts';
import { lookupTopicWithRecovery } from '../src/services/knowledge/topicLookup.ts';
import { enrichTopicWithWikidata } from '../src/services/knowledge/wikidataEnrichment.ts';
import { WikidataProvider, wikidataProvider } from '../src/services/knowledge/wikidataProvider.ts';
import { WikipediaKnowledgeProvider } from '../src/services/knowledge/wikipediaProvider.ts';
import type {
  KnowledgeDelivery,
  KnowledgeTopic,
  WikidataEnrichmentResult,
} from '../src/types/knowledge.ts';
import {
  DAY,
  HOUR,
  START,
  assertRejectsWith,
  createEnv,
  flush,
  installBrowserGlobals,
  installNet,
  json,
  networkFailure,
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
const FORMAT = { locale: 'en-GB', timeZone: 'UTC' } as const;

// ---------------------------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------------------------

const SUMMARY_KEY = 'wikipedia:topic-summary:en:v1:Ada_Lovelace';
const entityKey = (id: string) => `wikidata:entity:en:v1:entity:${id}`;
const labelKey = (id: string) => `wikidata:entity:en:v1:label:${id}`;
const rawClaimsKey = (id: string) => `wikidata:entity:en:v1:raw:claims:${id}`;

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

/** The Wikipedia summary endpoint (no thumbnail, so there is no image verification to script). */
const wikipediaNet = (): NetHandler => (url) =>
  url.pathname.includes('/page/summary/') ? json(summaryBody) : json({}, 404);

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

/** One person (Q100) with two readable relationships: occupation and education. */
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
  Q5: { id: 'Q5', labels: { en: { value: 'human' } }, claims: {} },
  Q170790: { id: 'Q170790', labels: { en: { value: 'mathematician' } } },
  Q888: { id: 'Q888', labels: { en: { value: 'Some College' } } },
  P106: { id: 'P106', labels: { en: { value: 'occupation' } } },
  P69: { id: 'P69', labels: { en: { value: 'educated at' } } },
};

const wikidataNet = (): NetHandler => (url) => {
  const ids = (url.searchParams.get('ids') ?? '').split('|').filter(Boolean);
  return json({
    entities: Object.fromEntries(
      ids.map((id) => [id, WIKIDATA[id] ?? { id, missing: '' }])
    ),
  });
};

function wikipedia(env: CacheEnv, cache = env.openCache()) {
  return new WikipediaKnowledgeProvider({ cache, now: env.now });
}

function wikidata(env: CacheEnv, cache = env.openCache()) {
  return new WikidataProvider({ cache, now: env.now });
}

// ---------------------------------------------------------------------------------------------------------
// Where knowledge came from: live, saved, expired saved
// ---------------------------------------------------------------------------------------------------------

test('Wikipedia: live, saved and expired saved copies are labelled, and the label is never stored', async () => {
  const env = createEnv();
  const net = installNet(wikipediaNet());
  const cache = env.openCache();
  const first = wikipedia(env, cache);

  const live = await first.getTopicByTitle('Ada Lovelace');
  assert.deepEqual(live.delivery, { origin: 'live', retrievedAt: ISO_START });

  env.clock.t = START + HOUR;
  const again = await first.getTopicByTitle('Ada Lovelace');
  assert.deepEqual(
    again.delivery,
    { origin: 'cache', retrievedAt: ISO_START },
    'a repeat is not presented as freshly retrieved, and keeps the original retrieval time'
  );

  await flush(cache);
  assert.equal(
    Object.hasOwn(env.records().get(SUMMARY_KEY)!.payload as object, 'delivery'),
    false,
    'delivery describes one hand-over; it is not part of the saved data'
  );

  const reloaded = await wikipedia(env).getTopicByTitle('Ada Lovelace');
  assert.deepEqual(reloaded.delivery, { origin: 'cache', retrievedAt: ISO_START });

  env.clock.t = START + 8 * DAY;
  net.handler = () => networkFailure();
  const stale = await wikipedia(env).getTopicByTitle('Ada Lovelace');
  assert.deepEqual(
    stale.delivery,
    { origin: 'stale-cache', retrievedAt: ISO_START },
    'an expired copy served after a failed request says so, with its original date'
  );
  assert.deepEqual(withoutDelivery(stale), withoutDelivery(live), 'the knowledge itself is unchanged');

  net.handler = wikipediaNet();
  const renewed = await wikipedia(env).getTopicByTitle('Ada Lovelace');
  assert.deepEqual(renewed.delivery, {
    origin: 'live',
    retrievedAt: new Date(START + 8 * DAY).toISOString(),
  });
});

test('Wikidata: live, saved and expired saved entities are labelled, and the label is never stored', async () => {
  const env = createEnv();
  const net = installNet(wikidataNet());
  const cache = env.openCache();
  const provider = wikidata(env, cache);

  const live = await provider.getEntity('Q100');
  assert.deepEqual(live.delivery, { origin: 'live', retrievedAt: ISO_START });
  assert.equal((await provider.getEntity('Q100')).delivery?.origin, 'cache');

  await flush(cache);
  assert.equal(Object.hasOwn(env.records().get(entityKey('Q100'))!.payload as object, 'delivery'), false);

  env.clock.t = START + 9 * DAY;
  net.handler = () => networkFailure();
  const stale = await wikidata(env).getEntity('Q100');
  assert.deepEqual(stale.delivery, { origin: 'stale-cache', retrievedAt: ISO_START });
  assert.deepEqual(withoutDelivery(stale), withoutDelivery(live));
});

// ---------------------------------------------------------------------------------------------------------
// What the interface says about it
// ---------------------------------------------------------------------------------------------------------

const delivery = (origin: KnowledgeDelivery['origin'], retrievedAt: string): KnowledgeDelivery => ({
  origin,
  retrievedAt,
});

test('policy: live data and ordinary fresh saved copies say nothing', () => {
  const now = START + 10 * DAY;
  assert.deepEqual(describeKnowledgeFreshness(undefined, { now }), { kind: 'none' });
  assert.deepEqual(describeKnowledgeFreshness(delivery('live', ISO_START), { now }), { kind: 'none' });

  const recent = new Date(now - 2 * HOUR).toISOString();
  assert.deepEqual(describeKnowledgeFreshness(delivery('cache', recent), { now }), { kind: 'none' });
  const justUnderADay = new Date(now - SAVED_COPY_NOTICE_AFTER_MS + 1).toISOString();
  assert.deepEqual(describeKnowledgeFreshness(delivery('cache', justUnderADay), { now }), { kind: 'none' });
});

test('policy: an older saved copy gets a quiet dated tag; an expired one an explicit, dated notice', () => {
  const now = START + 10 * DAY;
  const threeDays = new Date(now - 3 * DAY).toISOString();
  const saved = describeKnowledgeFreshness(delivery('cache', threeDays), { now, ...FORMAT });
  assert.equal(saved.kind, 'saved');
  assert.equal(saved.kind === 'saved' && saved.text, 'Saved copy · retrieved 8 Jan 2026');

  const stale = describeKnowledgeFreshness(delivery('stale-cache', ISO_START), { now, source: 'Wikipedia', ...FORMAT });
  assert.equal(stale.kind, 'stale');
  assert.match(stale.kind === 'stale' ? stale.text : '', /saved copy retrieved 1 Jan 2026/);
  assert.match(stale.kind === 'stale' ? stale.text : '', /Wikipedia could not be reached to check for updates/);
  assert.doesNotMatch(stale.kind === 'stale' ? stale.text : '', /live|fresh|just now/i);

  const undated = describeKnowledgeFreshness(delivery('stale-cache', 'not a date'), { now });
  assert.equal(undated.kind, 'stale', 'an unreadable date never hides an expired copy');
  assert.match(undated.kind === 'stale' ? undated.text : '', /retrieval date unknown/);

  assert.equal(formatRetrievalDate('not a date'), null);
  assert.deepEqual(
    describeKnowledgeFreshness(delivery('cache', 'not a date'), { now }),
    { kind: 'none' },
    'a fresh saved copy with no readable date needs no notice'
  );
});

test('policy: partial Wikidata results are always described, in terms of what is missing', () => {
  assert.equal(describeIncompleteness(undefined), null);
  assert.equal(describeIncompleteness([]), null);
  assert.equal(
    describeIncompleteness(['relationship-labels', 'relationship-labels']),
    'Partial result: some relationship labels could not be loaded, so those relationships are missing.'
  );
  assert.match(describeIncompleteness(['classification', 'universe']) ?? '', /classification may be less specific; fictional-universe/);
});

test('policy: one workspace notice — completeness first, then expired copies, never for fresh data', () => {
  const ready = (data: Partial<WikidataEnrichmentResult> & { partial: boolean }) => ({
    status: 'ready' as const,
    data,
  });
  const opts = { ...FORMAT };

  assert.equal(describeKnowledgeNotice({ topicDelivery: delivery('live', ISO_START), wikidata: ready({ partial: false, delivery: delivery('live', ISO_START) }), ...opts }), null);
  assert.equal(describeKnowledgeNotice({ topicDelivery: delivery('cache', ISO_START), wikidata: ready({ partial: false, delivery: delivery('cache', ISO_START) }), ...opts }), null);
  assert.equal(describeKnowledgeNotice({ wikidata: { status: 'loading', data: null }, ...opts }), null);
  assert.equal(describeKnowledgeNotice({ wikidata: { status: 'error', data: null }, ...opts }), null, 'errors have their own message');

  const partial = describeKnowledgeNotice({
    topicDelivery: delivery('stale-cache', ISO_START),
    wikidata: ready({ partial: true, incompleteReasons: ['relationship-labels'], delivery: delivery('stale-cache', ISO_START) }),
    ...opts,
  });
  assert.match(partial?.text ?? '', /^Partial result: some relationship labels could not be loaded/);
  assert.match(partial?.text ?? '', /Wikidata details are from a saved copy retrieved 1 Jan 2026/);
  assert.equal(partial?.retryable, true);

  const staleTopic = describeKnowledgeNotice({ topicDelivery: delivery('stale-cache', ISO_START), ...opts });
  assert.match(staleTopic?.text ?? '', /saved copy of this topic retrieved 1 Jan 2026\. Wikipedia could not be reached/);
  assert.equal(staleTopic?.retryable, true);

  const staleEntity = describeKnowledgeNotice({ wikidata: ready({ partial: false, delivery: delivery('stale-cache', ISO_START) }), ...opts });
  assert.match(staleEntity?.text ?? '', /Wikidata details are from a saved copy retrieved 1 Jan 2026/);
});

// ---------------------------------------------------------------------------------------------------------
// Partial cached relationships
// ---------------------------------------------------------------------------------------------------------

/**
 * The enrichment pipeline uses the app's own provider singletons and shared cache, so these tests drive those:
 * time comes from a controlled `Date.now`, and every test starts from an empty cache.
 */
function withClock(start = START) {
  const clock = { t: start };
  const stub = mock.method(Date, 'now', () => clock.t);
  return { clock, restore: () => stub.mock.restore() };
}

async function sharedFlush() {
  await getKnowledgeCache().read('flush-marker', { touch: false });
}

test('offline with saved copies: the saved entity and the relationships whose labels are saved stay available, flagged partial', async () => {
  const { clock, restore } = withClock();
  try {
    const net = installNet(wikidataNet());
    await clearKnowledgeStorage();

    // Online: a complete result with both relationships, retrieved live.
    const online = await enrichTopicWithWikidata('Q100');
    assert.equal(online.partial, false);
    assert.equal(online.incompleteReasons, undefined);
    assert.deepEqual(online.delivery, { origin: 'live', retrievedAt: ISO_START });
    assert.deepEqual(online.relationships.map((r) => r.label).sort(), ['educated at', 'occupation']);
    await sharedFlush();

    // Later, with the network down, two label records have been evicted and everything else has expired.
    const cache = getKnowledgeCache();
    await cache.delete(labelKey('Q888'));
    await cache.delete(labelKey('P69'));
    clock.t = START + 9 * DAY;
    net.handler = () => networkFailure();
    wikidataProvider.invalidateCaches();
    const { clearWikidataEnrichmentCache } = await import('../src/services/knowledge/wikidataEnrichment.ts');
    clearWikidataEnrichmentCache();

    const offline = await enrichTopicWithWikidata('Q100');
    assert.equal(offline.entity.label, 'Test Person');
    assert.deepEqual(offline.delivery, { origin: 'stale-cache', retrievedAt: ISO_START });
    assert.equal(offline.classification, online.classification, 'classification is preserved from saved type data');
    assert.equal(offline.partial, true, 'missing labels are reported, not hidden');
    assert.deepEqual(offline.incompleteReasons, ['relationship-labels']);
    assert.deepEqual(
      offline.relationships.map((r) => [r.label, r.targetLabel, r.provenance.provider]),
      [['occupation', 'mathematician', 'wikidata']],
      'the relationship whose labels are saved is still there, with its attribution'
    );

    // Back online: the partial, expired result was not remembered, so the full picture returns.
    net.handler = wikidataNet();
    const recovered = await enrichTopicWithWikidata('Q100');
    assert.equal(recovered.partial, false);
    assert.equal(recovered.delivery?.origin, 'live');
    assert.equal(recovered.relationships.length, 2);
  } finally {
    restore();
  }
});

test('offline with a saved entity but no saved type data: the classification is flagged, not silently weaker', async () => {
  const { clock, restore } = withClock();
  try {
    const net = installNet(wikidataNet());
    await clearKnowledgeStorage();
    await enrichTopicWithWikidata('Q100');
    await sharedFlush();

    await getKnowledgeCache().delete(rawClaimsKey('Q5'));
    clock.t = START + 9 * DAY;
    net.handler = () => networkFailure();
    wikidataProvider.invalidateCaches();
    const { clearWikidataEnrichmentCache } = await import('../src/services/knowledge/wikidataEnrichment.ts');
    clearWikidataEnrichmentCache();
    const { clearClassificationCache } = await import('../src/services/knowledge/classificationEngine.ts');
    clearClassificationCache();

    const offline = await enrichTopicWithWikidata('Q100');
    assert.equal(offline.partial, true);
    assert.ok(offline.incompleteReasons?.includes('classification'));
    assert.equal(offline.entity.label, 'Test Person', 'the saved entity is still delivered');
    assert.ok(offline.relationships.length > 0, 'saved relationships remain explorable');
  } finally {
    restore();
  }
});

async function resetEnrichmentMemory() {
  wikidataProvider.invalidateCaches();
  const { clearWikidataEnrichmentCache } = await import('../src/services/knowledge/wikidataEnrichment.ts');
  clearWikidataEnrichmentCache();
}

test('a partial result for a fresh entity is not remembered: once the labels load, the full picture returns', async () => {
  const { restore } = withClock();
  try {
    const net = installNet(wikidataNet());
    await clearKnowledgeStorage();
    await enrichTopicWithWikidata('Q100');
    await sharedFlush();

    // The entity is saved and fresh; two label records are gone and the source cannot supply them right now.
    const cache = getKnowledgeCache();
    await cache.delete(labelKey('Q888'));
    await cache.delete(labelKey('P69'));
    await resetEnrichmentMemory();
    const requested = (url: URL) => (url.searchParams.get('ids') ?? '').split('|');
    net.handler = (url, init) =>
      requested(url).some((id) => id === 'Q888' || id === 'P69')
        ? networkFailure()
        : wikidataNet()(url, init);

    const degraded = await enrichTopicWithWikidata('Q100');
    assert.equal(degraded.partial, true);
    assert.deepEqual(degraded.incompleteReasons, ['relationship-labels']);
    assert.notEqual(degraded.delivery?.origin, 'stale-cache', 'the entity itself is a fresh saved copy');
    assert.equal(degraded.relationships.length, 1);

    net.handler = wikidataNet();
    const recovered = await enrichTopicWithWikidata('Q100');
    assert.equal(recovered.partial, false, 'the partial result was not served again');
    assert.equal(recovered.relationships.length, 2);

    // Complete results are remembered: no further requests for the same topic.
    const calls = net.calls.length;
    const again = await enrichTopicWithWikidata('Q100');
    assert.equal(again.partial, false);
    assert.equal(again.delivery?.origin, 'cache', 'a remembered result is never presented as freshly retrieved');
    assert.equal(net.calls.length, calls);
  } finally {
    restore();
  }
});

test('a complete result built from an expired entity is not remembered: the live one replaces it', async () => {
  const { clock, restore } = withClock();
  try {
    const net = installNet(wikidataNet());
    await clearKnowledgeStorage();
    await enrichTopicWithWikidata('Q100');
    await sharedFlush();

    // Everything else is saved and fresh; only the entity record has expired.
    const cache = getKnowledgeCache();
    const record = await cache.read(entityKey('Q100'), { touch: false });
    assert.ok(record);
    await cache.write({
      key: record.key,
      provider: record.provider,
      dataType: record.dataType,
      payload: record.payload,
      expiresAt: clock.t - 1,
    });
    await resetEnrichmentMemory();
    const entityRequested = (url: URL) => (url.searchParams.get('ids') ?? '').split('|').includes('Q100');
    net.handler = (url, init) => (entityRequested(url) ? networkFailure() : wikidataNet()(url, init));

    const offline = await enrichTopicWithWikidata('Q100');
    assert.equal(offline.delivery?.origin, 'stale-cache');
    assert.equal(offline.partial, false, 'nothing is missing; it is just not confirmed current');
    assert.equal(offline.relationships.length, 2);

    net.handler = wikidataNet();
    const recovered = await enrichTopicWithWikidata('Q100');
    assert.equal(recovered.delivery?.origin, 'live', 'the expired copy was not remembered over the live one');
  } finally {
    restore();
  }
});

test('offline with nothing saved: enrichment fails honestly instead of returning an empty "complete" result', async () => {
  const { restore } = withClock();
  try {
    installNet(() => networkFailure());
    await clearKnowledgeStorage();
    await assertRejectsWith(enrichTopicWithWikidata('Q100'), 'OFFLINE');
  } finally {
    restore();
  }
});

// ---------------------------------------------------------------------------------------------------------
// Offline recovery for topics that were never saved
// ---------------------------------------------------------------------------------------------------------

test('uncached topic with no connection: a retryable recovery state that keeps the original query', async () => {
  const env = createEnv();
  installNet(() => networkFailure());
  const outcome = await lookupTopicWithRecovery({
    provider: wikipedia(env),
    query: 'Zzyzx Road',
  });

  assert.equal(outcome.status, 'failed');
  if (outcome.status !== 'failed') return;
  assert.equal(outcome.failure.kind, 'offline');
  assert.equal(outcome.failure.query, 'Zzyzx Road');
  assert.equal(outcome.failure.retryable, true);
  assert.doesNotMatch(outcome.failure.message, /appear to be offline|you are offline/i, 'a failed request cannot prove the user is offline');
  assert.match(outcome.failure.message, /could not be reached/);
});

test('a saved topic stays openable when the source cannot be reached, even after it expired', async () => {
  const env = createEnv();
  const net = installNet(wikipediaNet());
  const cache = env.openCache();
  await wikipedia(env, cache).getTopicByTitle('Ada Lovelace');
  await flush(cache);

  env.clock.t = START + 30 * DAY;
  net.handler = () => networkFailure();
  const outcome = await lookupTopicWithRecovery({ provider: wikipedia(env), query: 'Ada Lovelace' });
  assert.equal(outcome.status, 'found');
  if (outcome.status !== 'found') return;
  assert.equal(outcome.topic.title, 'Ada Lovelace');
  assert.deepEqual(outcome.topic.delivery, { origin: 'stale-cache', retrievedAt: ISO_START });
  assert.equal(outcome.topic.sources[0].license, 'CC BY-SA 4.0', 'attribution survives');
});

test('navigator.onLine is not treated as proof of availability, in either direction', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const setOnline = (onLine: boolean) =>
    Object.defineProperty(globalThis, 'navigator', { value: { onLine }, configurable: true, writable: true });
  try {
    // The browser claims there is no network, yet the request succeeds: the provider must try.
    setOnline(false);
    const env = createEnv();
    const net = installNet(wikipediaNet());
    const topic = await wikipedia(env).getTopicByTitle('Ada Lovelace');
    assert.equal(topic.delivery?.origin, 'live');
    assert.equal(net.calls.length, 1, 'the request was attempted despite onLine === false');

    const entityNet = installNet(wikidataNet());
    assert.equal((await wikidata(env).getEntity('Q100')).delivery?.origin, 'live');
    assert.equal(entityNet.calls.length, 1);

    // The browser claims it is online, but the request fails: the failure is reported as it happened.
    setOnline(true);
    installNet(() => networkFailure());
    await assertRejectsWith(wikipedia(createEnv()).getTopicByTitle('Other Topic'), 'OFFLINE');
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else Reflect.deleteProperty(globalThis, 'navigator');
  }
});

// ---------------------------------------------------------------------------------------------------------
// Interface: indicators and the recovery screen
// ---------------------------------------------------------------------------------------------------------

type Components = {
  TopicInfoPanel: React.ComponentType<Record<string, unknown>>;
  TopicLookupRecovery: React.ComponentType<Record<string, unknown>>;
};

async function loadComponents(): Promise<Components> {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const panel = await server.ssrLoadModule('/src/components/graph/TopicInfoPanel.tsx');
    const recovery = await server.ssrLoadModule('/src/components/TopicLookupRecovery.tsx');
    return { TopicInfoPanel: panel.TopicInfoPanel, TopicLookupRecovery: recovery.TopicLookupRecovery };
  } finally {
    await server.close();
  }
}

function topicWith(deliveryTag: KnowledgeDelivery | undefined): KnowledgeTopic {
  return {
    id: 'wiki:Ada_Lovelace',
    title: 'Ada Lovelace',
    description: 'English mathematician',
    summary: 'Augusta Ada King was an English mathematician.',
    mode: 'real-world',
    wikidataId: 'Q7259',
    retrievedAt: ISO_START,
    provenance: 'wikipedia',
    sources: [
      {
        id: 'wikipedia:984',
        provider: 'wikipedia',
        title: 'Ada Lovelace',
        url: 'https://en.wikipedia.org/wiki/Ada_Lovelace',
        retrievedAt: ISO_START,
        license: 'CC BY-SA 4.0',
      },
    ],
    ...(deliveryTag ? { delivery: deliveryTag } : {}),
  };
}

function enrichmentWith(extra: Partial<WikidataEnrichmentResult>): WikidataEnrichmentResult {
  return {
    entity: {
      id: 'Q7259',
      label: 'Ada Lovelace',
      entityTypeIds: [],
      sitelinks: {},
      statements: [],
      retrievedAt: ISO_START,
      source: {
        id: 'wikidata:Q7259',
        provider: 'wikidata',
        title: 'Ada Lovelace',
        url: 'https://www.wikidata.org/wiki/Q7259',
        retrievedAt: ISO_START,
        license: 'CC0 1.0',
      },
    },
    classification: 'real-world',
    contentMode: 'real-world',
    classificationLabel: 'Real-World Entity',
    classificationNote: 'Classified from Wikidata.',
    relationships: [],
    partial: false,
    ...extra,
  };
}

function renderPanel(
  components: Components,
  topic: KnowledgeTopic,
  enrichment: WikidataEnrichmentResult
) {
  return renderToStaticMarkup(
    React.createElement(components.TopicInfoPanel, {
      selectedNode: {
        id: topic.id,
        title: topic.title,
        category: 'Person',
        summary: topic.summary,
        mode: 'real-world',
        wikidataId: 'Q7259',
      },
      knowledgeTopic: topic,
      wikidataState: { status: 'ready', data: enrichment, error: null },
      connectedEntries: [],
      canExpand: false,
      expansionStatus: 'unexpanded',
      onExpandNode: () => {},
      onSelectNode: () => {},
      onClose: () => {},
    })
  );
}

test('UI: live and fresh data show no cached, stale or partial indicator', async () => {
  const components = await loadComponents();
  const live = renderPanel(
    components,
    topicWith(delivery('live', ISO_START)),
    enrichmentWith({ delivery: delivery('live', ISO_START) })
  );
  assert.equal(live.includes('data-knowledge-freshness'), false);
  assert.equal(live.includes('data-knowledge-partial'), false);

  const recent = new Date(Date.now() - 2 * HOUR).toISOString();
  const cachedRecently = renderPanel(
    components,
    topicWith(delivery('cache', recent)),
    enrichmentWith({ delivery: delivery('cache', recent) })
  );
  assert.equal(cachedRecently.includes('data-knowledge-freshness'), false, 'an ordinary fresh cache hit is not announced');
  assert.equal(cachedRecently.includes('data-knowledge-partial'), false);
});

test('UI: an older saved copy is dated quietly; an expired one and a partial result are explicit', async () => {
  const components = await loadComponents();

  const threeDaysAgo = new Date(Date.now() - 3 * DAY).toISOString();
  const saved = renderPanel(
    components,
    topicWith(delivery('cache', threeDaysAgo)),
    enrichmentWith({ delivery: delivery('cache', threeDaysAgo) })
  );
  assert.ok(saved.includes('data-knowledge-freshness="saved"'));
  assert.ok(saved.includes('Saved copy · retrieved'));

  const stale = renderPanel(
    components,
    topicWith(delivery('stale-cache', ISO_START)),
    enrichmentWith({
      delivery: delivery('stale-cache', ISO_START),
      partial: true,
      incompleteReasons: ['relationship-labels'],
    })
  );
  assert.ok(stale.includes('data-knowledge-freshness="stale"'));
  assert.ok(stale.includes('Showing a saved copy retrieved'));
  assert.ok(stale.includes('could not be reached to check for updates'));
  assert.ok(stale.includes('data-knowledge-partial="true"'));
  assert.ok(stale.includes('some relationship labels could not be loaded'));
  assert.ok(stale.includes('The relationships shown are real, but the list may be incomplete.'));
  assert.equal(/freshly|just now|live copy/i.test(stale), false, 'never worded as if it were fresh');

  // Only Wikidata is expired: the Wikipedia summary is live, yet the structured data must still say so.
  const wikidataOnly = renderPanel(
    components,
    topicWith(delivery('live', ISO_START)),
    enrichmentWith({ delivery: delivery('stale-cache', ISO_START) })
  );
  assert.ok(wikidataOnly.includes('data-knowledge-freshness="stale"'));
  assert.ok(wikidataOnly.includes('Wikidata could not be reached to check for updates'));
  assert.equal(wikidataOnly.includes('Wikipedia could not be reached'), false);
  assert.equal(wikidataOnly.includes('data-knowledge-partial'), false, 'complete but unconfirmed is not called partial');
});

test('UI: the recovery screen for a topic that was never saved keeps the query and offers Retry', async () => {
  const { TopicLookupRecovery } = await loadComponents();
  const base = {
    curatedAlternatives: [],
    curatedAreRelevant: false,
    spoilerPolicy: 'balanced',
    isFictionalMode: false,
    onSubmitSearch: () => {},
    onSelectSuggestion: () => {},
    onSelectCurated: () => {},
    onRetry: () => {},
  };
  const render = (failure: Record<string, unknown>) =>
    renderToStaticMarkup(
      React.createElement(MemoryRouter, null, React.createElement(TopicLookupRecovery, { ...base, failure }))
    );

  const offline = render({
    kind: 'offline',
    query: 'Zzyzx Road',
    message: 'Wikipedia could not be reached — the connection may be down or blocked.',
    retryable: true,
    suggestions: [],
  });
  assert.ok(offline.includes('value="Zzyzx Road"'), 'the original query is preserved');
  assert.ok(offline.includes('Retry'));
  assert.ok(offline.includes('Wikipedia can’t be reached'));
  assert.ok(offline.includes('data-recovery-note="saved-copy"'));
  assert.ok(offline.includes('No saved copy of this topic was available on this device.'));
  assert.equal(/appear to be offline/i.test(offline), false);
  assert.equal(/offline mode|works offline|fully offline/i.test(offline.replace('This is not a full offline mode', '')), false, 'no claim of offline app support');

  const noMatch = render({ kind: 'no-match', query: 'qqqq', message: 'No match.', retryable: false, suggestions: [] });
  assert.equal(noMatch.includes('data-recovery-note'), false, 'a confirmed no-match is not about saved copies');
  assert.equal(noMatch.includes('Retry'), false);
});
