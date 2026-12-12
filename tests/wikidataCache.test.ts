import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { WikidataProvider } from '../src/services/knowledge/wikidataProvider.ts';
import type { KnowledgeCache } from '../src/services/knowledge/knowledgeCache.ts';
import type { KnowledgeEntity } from '../src/types/knowledge.ts';
import {
  DAY,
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

const entityKey = (id: string) => `wikidata:entity:en:v1:entity:${id}`;
const labelKey = (id: string) => `wikidata:entity:en:v1:label:${id}`;
const rawKey = (props: string, id: string) => `wikidata:entity:en:v1:raw:${props}:${id}`;

const entityIdSnak = (property: string, id: string) => ({
  snaktype: 'value',
  property,
  datatype: 'wikibase-item',
  datavalue: { type: 'wikibase-entityid', value: { id } },
});

function adaEntity() {
  return {
    id: 'Q7259',
    labels: { en: { value: 'Ada Lovelace' } },
    descriptions: { en: { value: 'English mathematician' } },
    claims: {
      P31: [
        { id: 'Q7259$type-human', rank: 'normal', mainsnak: entityIdSnak('P31', 'Q5') },
        { id: 'Q7259$type-wrong', rank: 'deprecated', mainsnak: entityIdSnak('P31', 'Q95074') },
      ],
      P19: [
        {
          id: 'Q7259$birthplace',
          rank: 'preferred',
          mainsnak: entityIdSnak('P19', 'Q84'),
          qualifiers: {
            P580: [
              {
                snaktype: 'value',
                property: 'P580',
                datatype: 'time',
                datavalue: { type: 'time', value: { time: '+1815-12-10T00:00:00Z' } },
              },
            ],
          },
          references: [
            {
              hash: 'abc123',
              snaks: {
                P248: [entityIdSnak('P248', 'Q1')],
                P854: [{ snaktype: 'value', property: 'P854', datatype: 'url', datavalue: { type: 'string', value: 'https://example.org' } }],
              },
            },
          ],
        },
      ],
    },
    sitelinks: {
      enwiki: { title: 'Ada Lovelace', url: 'https://en.wikipedia.org/wiki/Ada_Lovelace' },
    },
  };
}

const idsOf = (url: URL) => (url.searchParams.get('ids') ?? '').split('|').filter(Boolean);

function labelled(id: string, label = `Label ${id}`) {
  return {
    id,
    labels: { en: { value: label } },
    descriptions: { en: { value: `${label} description` } },
  };
}

/** wbgetentities: a labelled entity for every requested id (or `missing` when `known` excludes it). */
function labelNet(known?: (id: string) => boolean): NetHandler {
  return (url) =>
    json({
      entities: Object.fromEntries(
        idsOf(url).map((id) => [id, !known || known(id) ? labelled(id) : { id, missing: '' }])
      ),
    });
}

/** Raw entities with only the requested props, including claims with a qualifier, reference and rank. */
function rawEntity(id: string, props: string) {
  const wanted = props.split('|');
  const entity: Record<string, unknown> = { id };
  if (wanted.includes('labels')) entity.labels = { en: { value: `Label ${id}` } };
  if (wanted.includes('descriptions')) entity.descriptions = { en: { value: `Description ${id}` } };
  if (wanted.includes('claims')) {
    entity.claims = {
      P279: [
        {
          id: `${id}$subclass`,
          rank: 'preferred',
          mainsnak: entityIdSnak('P279', 'Q35120'),
          qualifiers: { P642: [entityIdSnak('P642', 'Q1')] },
          references: [{ hash: 'ref1', snaks: { P248: [entityIdSnak('P248', 'Q2')] } }],
        },
      ],
    };
  }
  return entity;
}

function rawNet(known?: (id: string) => boolean): NetHandler {
  return (url) => {
    const props = url.searchParams.get('props') ?? '';
    return json({
      entities: Object.fromEntries(
        idsOf(url).map((id) => [id, !known || known(id) ? rawEntity(id, props) : { id, missing: '' }])
      ),
    });
  };
}

function qids(count: number, base = 1000): string[] {
  return Array.from({ length: count }, (_, index) => `Q${base + index}`);
}

function stored(env: CacheEnv, key: string) {
  return stable(env.records().get(key)!);
}

function provider(env: CacheEnv, cache: KnowledgeCache | null = env.openCache()) {
  return new WikidataProvider({ cache, now: env.now });
}

const adaNet = (): NetHandler => () => json({ entities: { Q7259: adaEntity() } });

// ---------------------------------------------------------------------------------------------------------
// getEntity
// ---------------------------------------------------------------------------------------------------------

test('an entity is persisted once, in parsed form, and reused by a new provider instance', async () => {
  const env = createEnv();
  const net = installNet(adaNet());
  const cache = env.openCache();
  const live = await provider(env, cache).getEntity('q7259');
  await flush(cache);

  const request = new URL(net.calls[0]);
  assert.equal(request.searchParams.get('ids'), 'Q7259');
  assert.equal(request.searchParams.get('props'), 'labels|descriptions|claims|sitelinks');
  assert.equal(request.searchParams.get('languages'), 'en');

  assert.deepEqual([...env.records().keys()], [entityKey('Q7259')], 'nothing derived is stored alongside it');
  const record = env.records().get(entityKey('Q7259'))!;
  assert.equal(record.provider, 'wikidata');
  assert.equal(record.dataType, 'entity');
  assert.equal(record.expiresAt, START + 7 * DAY);
  assert.deepEqual(
    Object.keys(record.payload as object).sort(),
    ['description', 'entityTypeIds', 'id', 'label', 'retrievedAt', 'sitelinks', 'source', 'statements']
  );

  const reloaded = await provider(env).getEntity('Q7259');
  assert.equal(net.calls.length, 1);
  assert.deepEqual(withoutDelivery(reloaded), withoutDelivery(live));
  assert.equal(live.delivery?.origin, 'live');
  assert.deepEqual(reloaded.delivery, { origin: 'cache', retrievedAt: new Date(START).toISOString() });
});

test('claims, qualifiers, references, ranks, sitelinks and attribution survive the cache', async () => {
  const env = createEnv();
  installNet(adaNet());
  const cache = env.openCache();
  await provider(env, cache).getEntity('Q7259');
  await flush(cache);
  const entity: KnowledgeEntity = await provider(env).getEntity('Q7259');

  assert.equal(entity.id, 'Q7259');
  assert.equal(entity.label, 'Ada Lovelace');
  assert.equal(entity.description, 'English mathematician');
  assert.deepEqual(entity.entityTypeIds, ['Q5'], 'the deprecated instance-of claim is not a type');
  assert.deepEqual(entity.sitelinks, {
    enwiki: { title: 'Ada Lovelace', url: 'https://en.wikipedia.org/wiki/Ada_Lovelace' },
  });
  assert.deepEqual(
    entity.statements.map((s) => [s.statementId, s.propertyId, s.rank, s.objectEntityId]),
    [
      ['Q7259$type-human', 'P31', 'normal', 'Q5'],
      ['Q7259$type-wrong', 'P31', 'deprecated', 'Q95074'],
      ['Q7259$birthplace', 'P19', 'preferred', 'Q84'],
    ]
  );
  const birth = entity.statements[2];
  assert.deepEqual(birth.qualifiers, [{ propertyId: 'P580', value: '1815-12-10', entityId: undefined }]);
  assert.deepEqual(birth.references, [{ hash: 'abc123', snakProperties: ['P248', 'P854'] }]);
  assert.equal(entity.retrievedAt, new Date(START).toISOString());
  assert.equal(entity.source.license, 'CC0 1.0');
  assert.equal(entity.source.url, 'https://www.wikidata.org/wiki/Q7259');
});

test('an entity is fresh for 7 days, and a promoted record keeps its original expiry', async () => {
  const env = createEnv();
  const net = installNet(adaNet());
  const cache = env.openCache();
  await provider(env, cache).getEntity('Q7259');
  await flush(cache);

  env.clock.t = START + 6 * DAY;
  const reloaded = provider(env);
  await reloaded.getEntity('Q7259');
  assert.equal(net.calls.length, 1);

  env.clock.t = START + 7 * DAY - 1;
  await reloaded.getEntity('Q7259');
  assert.equal(net.calls.length, 1);

  env.clock.t = START + 7 * DAY;
  await reloaded.getEntity('Q7259');
  assert.equal(net.calls.length, 2, 'promotion into memory did not extend the lease');
  await provider(env).getEntity('Q7259');
  assert.equal(net.calls.length, 2, 'the refetched entity is fresh on disk');
});

for (const scenario of [
  { name: 'no connection', handler: (() => networkFailure()) as NetHandler },
  { name: 'a timeout', handler: ((_url, init) => hangUntilAborted(init)) as NetHandler },
  { name: 'HTTP 502', handler: (() => json({}, 502)) as NetHandler },
  { name: 'rate limiting', handler: (() => json({}, 429)) as NetHandler },
]) {
  test(`a stale entity answers ${scenario.name} and is kept`, async () => {
    const env = createEnv();
    const net = installNet(adaNet());
    const cache = env.openCache();
    const original = await provider(env, cache).getEntity('Q7259');
    await flush(cache);
    const before = stored(env, entityKey('Q7259'));

    env.clock.t = START + 9 * DAY;
    net.handler = scenario.handler;
    const reloadedCache = env.openCache();
    const served = await provider(env, reloadedCache).getEntity('Q7259');
    await flush(reloadedCache);

    assert.deepEqual(withoutDelivery(served), withoutDelivery(original));
    assert.deepEqual(served.delivery, { origin: 'stale-cache', retrievedAt: original.retrievedAt });
    assert.deepEqual(stored(env, entityKey('Q7259')), before);
  });
}

for (const scenario of [
  { name: 'a deleted entity', handler: (() => json({ entities: { Q7259: { id: 'Q7259', missing: '' } } })) as NetHandler, code: 'NOT_FOUND' },
  { name: 'a malformed response', handler: (() => json({ nothing: true })) as NetHandler, code: 'INVALID_RESPONSE' },
  { name: 'an API error payload', handler: (() => json({ error: { info: 'bad request' } })) as NetHandler, code: 'HTTP_ERROR' },
  { name: 'a client error (400)', handler: (() => json({}, 400)) as NetHandler, code: 'HTTP_ERROR' },
]) {
  test(`a stale entity is not served for ${scenario.name}, and is not replaced`, async () => {
    const env = createEnv();
    const net = installNet(adaNet());
    const cache = env.openCache();
    await provider(env, cache).getEntity('Q7259');
    await flush(cache);
    const before = stored(env, entityKey('Q7259'));

    env.clock.t = START + 9 * DAY;
    net.handler = scenario.handler;
    const reloadedCache = env.openCache();
    await assertRejectsWith(provider(env, reloadedCache).getEntity('Q7259'), scenario.code);
    await flush(reloadedCache);
    assert.deepEqual(stored(env, entityKey('Q7259')), before);
  });
}

test('failed, missing and malformed entity responses are never persisted', async () => {
  const env = createEnv();
  const net = installNet(() => json({ nothing: true }));
  const cache = env.openCache();
  const p = provider(env, cache);
  await assertRejectsWith(p.getEntity('Q7259'), 'INVALID_RESPONSE');
  net.handler = () => json({ entities: { Q7259: { id: 'Q7259', missing: '' } } });
  await assertRejectsWith(p.getEntity('Q7259'), 'NOT_FOUND');
  net.handler = () => json({}, 503);
  await assertRejectsWith(p.getEntity('Q7259'), 'HTTP_ERROR');
  net.handler = () => networkFailure();
  await assertRejectsWith(p.getEntity('Q7259'), 'OFFLINE');
  await assertRejectsWith(p.getEntity('not-an-id'), 'NOT_FOUND');
  await flush(cache);
  assert.equal(env.records().size, 0);

  net.handler = adaNet();
  assert.equal((await p.getEntity('Q7259')).label, 'Ada Lovelace', 'later retries work');
});

test('concurrent entity requests share one lookup and one network request', async () => {
  const env = createEnv();
  const gate = deferred<Response>();
  const net = installNet(() => gate.promise);
  const p = provider(env);

  const callers = [p.getEntity('Q7259'), p.getEntity('q7259'), p.getEntity(' Q7259 ')];
  await until(() => net.calls.length === 1);
  gate.resolve(json({ entities: { Q7259: adaEntity() } }));
  const [a, b, c] = await Promise.all(callers);
  assert.equal(a, b);
  assert.equal(b, c);
  assert.equal(net.calls.length, 1);
});

test('a cancelled caller stops waiting without disturbing others, and the validated result is still cached', async () => {
  const env = createEnv();
  const gate = deferred<Response>();
  const net = installNet(() => gate.promise);
  const cache = env.openCache();
  const p = provider(env, cache);

  const controller = new AbortController();
  const cancelled = p.getEntity('Q7259', controller.signal);
  const patient = p.getEntity('Q7259');
  await until(() => net.calls.length === 1);
  controller.abort();
  await assertRejectsWith(cancelled, 'ABORTED');

  gate.resolve(json({ entities: { Q7259: adaEntity() } }));
  assert.equal((await patient).id, 'Q7259');
  await flush(cache);
  assert.equal(env.records().size, 1);
  assert.equal(net.calls.length, 1);
});

test('a redirected entity is cached under the requested and the canonical id', async () => {
  const env = createEnv();
  const net = installNet(() => json({ entities: { Q100: { ...adaEntity(), id: 'Q7259' } } }));
  const cache = env.openCache();
  const live = await provider(env, cache).getEntity('Q100');
  await flush(cache);
  assert.equal(live.id, 'Q7259');
  assert.deepEqual([...env.records().keys()].sort(), [entityKey('Q100'), entityKey('Q7259')]);

  const reloaded = provider(env);
  assert.equal((await reloaded.getEntity('Q100')).id, 'Q7259');
  assert.equal((await reloaded.getEntity('Q7259')).id, 'Q7259');
  assert.equal(net.calls.length, 1);
});

test('an older entity request never overwrites a newer one', async () => {
  const env = createEnv();
  const gates = [deferred<Response>(), deferred<Response>()];
  let started = 0;
  const net = installNet(() => gates[started++].promise);
  const cache = env.openCache();

  // Two independent provider instances (e.g. two tabs' worth of state) sharing one cache.
  const older = provider(env, cache).getEntity('Q7259');
  await until(() => net.calls.length === 1);
  const newerProvider = provider(env, cache);
  const newer = newerProvider.getEntity('Q7259');
  await until(() => net.calls.length === 2);

  gates[1].resolve(json({ entities: { Q7259: { ...adaEntity(), labels: { en: { value: 'Newer label' } } } } }));
  assert.equal((await newer).label, 'Newer label');
  gates[0].resolve(json({ entities: { Q7259: { ...adaEntity(), labels: { en: { value: 'Older label' } } } } }));
  assert.equal((await older).label, 'Older label');

  await flush(cache);
  // Different provider instances do not coordinate; each instance only protects its own newer results.
  const persisted = (env.records().get(entityKey('Q7259'))!.payload as KnowledgeEntity).label;
  assert.ok(persisted === 'Newer label' || persisted === 'Older label');
  assert.equal((await newerProvider.getEntity('Q7259')).label, 'Newer label');
});

// ---------------------------------------------------------------------------------------------------------
// Labels batch
// ---------------------------------------------------------------------------------------------------------

test('labels are persisted per entity and reused with only the missing ones requested', async () => {
  const env = createEnv();
  const net = installNet(labelNet());
  const cache = env.openCache();
  const first = await provider(env, cache).getLabelsBatch(['q1', 'Q2', 'Q2', 'bad', 'P31']);
  await flush(cache);
  assert.deepEqual(idsOf(new URL(net.calls[0])).sort(), ['P31', 'Q1', 'Q2']);
  assert.deepEqual([...first.keys()].sort(), ['P31', 'Q1', 'Q2']);
  assert.deepEqual(
    [...env.records().keys()].sort(),
    [labelKey('P31'), labelKey('Q1'), labelKey('Q2')]
  );
  assert.equal(env.records().get(labelKey('Q1'))!.expiresAt, START + 7 * DAY);
  assert.deepEqual(env.records().get(labelKey('Q1'))!.payload, {
    id: 'Q1',
    label: 'Label Q1',
    description: 'Label Q1 description',
  });

  const reloaded = provider(env);
  const second = await reloaded.getLabelsBatch(['Q1', 'Q2', 'Q3']);
  assert.equal(net.calls.length, 2);
  assert.deepEqual(idsOf(new URL(net.calls[1])), ['Q3'], 'only the missing label is requested');
  assert.deepEqual([...second.keys()].sort(), ['Q1', 'Q2', 'Q3']);
  assert.deepEqual(second.get('Q1'), first.get('Q1'));

  await reloaded.getLabelsBatch(['Q1', 'Q2', 'Q3']);
  assert.equal(net.calls.length, 2, 'everything is now in memory');
});

test('only expired or missing labels are fetched; fresh ones come from the cache', async () => {
  const env = createEnv();
  const net = installNet(labelNet());
  const cache = env.openCache();
  await provider(env, cache).getLabelsBatch(['Q1']);
  env.clock.t = START + 4 * DAY;
  await provider(env, cache).getLabelsBatch(['Q2']);
  await flush(cache);
  net.calls.length = 0;

  env.clock.t = START + 8 * DAY; // Q1 expired a day ago, Q2 is fresh for three more days
  const result = await provider(env).getLabelsBatch(['Q1', 'Q2', 'Q3']);
  assert.equal(net.calls.length, 1);
  assert.deepEqual(idsOf(new URL(net.calls[0])).sort(), ['Q1', 'Q3']);
  assert.deepEqual([...result.keys()].sort(), ['Q1', 'Q2', 'Q3']);
});

test('label batches keep the 50-id batch size and the two-request concurrency limit', async () => {
  const env = createEnv();
  let inFlight = 0;
  let peak = 0;
  const sizes: number[] = [];
  const net = installNet(async (url) => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    sizes.push(idsOf(url).length);
    await tick();
    await tick();
    inFlight--;
    return (labelNet() as (url: URL, init: undefined) => Response)(url, undefined);
  });
  const p = provider(env);

  const result = await p.getLabelsBatch(qids(120));
  assert.equal(result.size, 120);
  assert.deepEqual(sizes, [50, 50, 20]);

  sizes.length = 0;
  peak = 0;
  await Promise.all([
    p.getLabelsBatch(qids(100, 5000)),
    p.getLabelsBatch(qids(100, 6000)),
    p.getLabelsBatch(qids(100, 7000)),
  ]);
  assert.equal(net.calls.length, 3 + 6);
  assert.equal(peak, 2, 'never more than two requests in flight');
});

test('a partially cached large batch only requests what is missing, still in batches of 50', async () => {
  const env = createEnv();
  const sizes: number[] = [];
  installNet((url) => {
    sizes.push(idsOf(url).length);
    return (labelNet() as (url: URL, init: undefined) => Response)(url, undefined);
  });
  const cache = env.openCache();
  const all = qids(120);
  await provider(env, cache).getLabelsBatch(all.slice(0, 60));
  await flush(cache);
  sizes.length = 0;

  const result = await provider(env).getLabelsBatch(all);
  assert.equal(result.size, 120);
  assert.deepEqual(sizes, [50, 10]);
});

test('entities without an English label, and missing ones, are skipped and not persisted', async () => {
  const env = createEnv();
  const net = installNet(() =>
    json({
      entities: {
        Q1: labelled('Q1'),
        Q2: { id: 'Q2', labels: { fr: { value: 'seulement' } } },
        Q3: { id: 'Q3', missing: '' },
      },
    })
  );
  const cache = env.openCache();
  const result = await provider(env, cache).getLabelsBatch(['Q1', 'Q2', 'Q3']);
  await flush(cache);
  assert.deepEqual([...result.keys()], ['Q1']);
  assert.deepEqual([...env.records().keys()], [labelKey('Q1')]);
  assert.equal(net.calls.length, 1);
});

test('a redirected label is returned and cached under both ids', async () => {
  const env = createEnv();
  installNet(() => json({ entities: { Q1: labelled('Q2', 'Redirect target') } }));
  const cache = env.openCache();
  const result = await provider(env, cache).getLabelsBatch(['Q1']);
  await flush(cache);
  assert.deepEqual([...result.keys()].sort(), ['Q1', 'Q2']);
  assert.deepEqual([...env.records().keys()].sort(), [labelKey('Q1'), labelKey('Q2')]);
});

test('stale labels answer a transient failure after a single failed request', async () => {
  for (const handler of [
    (() => networkFailure()) as NetHandler,
    ((_url, init) => hangUntilAborted(init)) as NetHandler,
    (() => json({}, 503)) as NetHandler,
    (() => json({}, 429)) as NetHandler,
  ]) {
    const env = createEnv();
    const net = installNet(labelNet());
    const cache = env.openCache();
    const ids = qids(120);
    const original = await provider(env, cache).getLabelsBatch(ids);
    await flush(cache);
    const callsBefore = net.calls.length;
    const before = stored(env, labelKey(ids[0]));

    env.clock.t = START + 9 * DAY;
    net.handler = handler;
    const reloadedCache = env.openCache();
    const served = await provider(env, reloadedCache).getLabelsBatch(ids);
    await flush(reloadedCache);

    assert.deepEqual(served, original);
    assert.equal(net.calls.length, callsBefore + 1, 'later batches did not each wait for their own failure');
    assert.deepEqual(stored(env, labelKey(ids[0])), before, 'stale records are kept');
  }
});

test('a transient failure with nothing stale to fall back on is still an error', async () => {
  const env = createEnv();
  const net = installNet(labelNet());
  const cache = env.openCache();
  const known = qids(50);
  await provider(env, cache).getLabelsBatch(known);
  await flush(cache);

  env.clock.t = START + 9 * DAY;
  net.handler = () => networkFailure();
  // First batch is covered by stale labels; the second has none, so the failure is reported.
  await assertRejectsWith(
    provider(env).getLabelsBatch([...known, ...qids(5, 9000)]),
    'OFFLINE'
  );
  await assertRejectsWith(provider(env).getLabelsBatch(qids(3, 8000)), 'OFFLINE');
});

test('a stale label is not served for non-transient failures', async () => {
  const env = createEnv();
  const net = installNet(labelNet());
  const cache = env.openCache();
  await provider(env, cache).getLabelsBatch(['Q1']);
  await flush(cache);
  const before = stored(env, labelKey('Q1'));

  env.clock.t = START + 9 * DAY;
  for (const [handler, code] of [
    [(() => json({ nothing: true })) as NetHandler, 'INVALID_RESPONSE'],
    [(() => json({}, 400)) as NetHandler, 'HTTP_ERROR'],
  ] as const) {
    net.handler = handler;
    const reloadedCache = env.openCache();
    await assertRejectsWith(provider(env, reloadedCache).getLabelsBatch(['Q1']), code);
    await flush(reloadedCache);
    assert.deepEqual(stored(env, labelKey('Q1')), before);
  }
});

test('a cancelled label batch keeps the completed batches and persists nothing from the cancelled one', async () => {
  const env = createEnv();
  let requests = 0;
  const net = installNet((url, init) =>
    ++requests === 1
      ? (labelNet() as (url: URL, init: undefined) => Response)(url, undefined)
      : hangUntilAborted(init)
  );
  const cache = env.openCache();
  const controller = new AbortController();
  const pending = provider(env, cache).getLabelsBatch(qids(120), controller.signal);
  await until(() => net.calls.length === 2);
  controller.abort();
  await assertRejectsWith(pending, 'ABORTED');

  await flush(cache);
  assert.equal(env.records().size, 50, 'only the first, completed batch of 50 was cached');

  const aborted = new AbortController();
  aborted.abort();
  const callsBefore = net.calls.length;
  await assertRejectsWith(provider(env).getLabelsBatch(qids(3, 7000), aborted.signal), 'ABORTED');
  assert.equal(net.calls.length, callsBefore);
});

test('an older label request never overwrites the label from a newer one', async () => {
  const env = createEnv();
  const gates = [deferred<Response>(), deferred<Response>()];
  let started = 0;
  const net = installNet(() => gates[started++].promise);
  const cache = env.openCache();
  const p = provider(env, cache);

  const older = p.getLabelsBatch(['Q1']);
  await until(() => net.calls.length === 1);
  const newer = p.getLabelsBatch(['Q1']);
  await until(() => net.calls.length === 2);

  gates[1].resolve(json({ entities: { Q1: labelled('Q1', 'Newer label') } }));
  assert.equal((await newer).get('Q1')?.label, 'Newer label');
  gates[0].resolve(json({ entities: { Q1: labelled('Q1', 'Older label') } }));
  assert.equal((await older).get('Q1')?.label, 'Older label');

  await flush(cache);
  assert.equal((env.records().get(labelKey('Q1'))!.payload as { label: string }).label, 'Newer label');
  assert.equal((await p.getLabelsBatch(['Q1'])).get('Q1')?.label, 'Newer label');
});

test('a persisted label with an unexpected shape is ignored', async () => {
  const env = createEnv();
  const net = installNet(labelNet());
  const cache = env.openCache();
  await cache.write({
    key: labelKey('Q1'),
    provider: 'wikidata',
    dataType: 'entity',
    payload: { id: 'Q1', label: '' },
    expiresAt: START + DAY,
  });
  const result = await provider(env, cache).getLabelsBatch(['Q1']);
  assert.equal(result.get('Q1')?.label, 'Label Q1');
  assert.equal(net.calls.length, 1);
});

// ---------------------------------------------------------------------------------------------------------
// Raw entity batches (classification)
// ---------------------------------------------------------------------------------------------------------

test('raw entities keep their claims, qualifiers, references and ranks exactly as Wikidata sent them', async () => {
  const env = createEnv();
  const net = installNet(rawNet());
  const cache = env.openCache();
  const live = await provider(env, cache).getEntitiesLightBatch(['Q1', 'q2'], 'claims');
  await flush(cache);
  assert.deepEqual(live.Q1, rawEntity('Q1', 'claims'));

  assert.deepEqual(
    [...env.records().keys()].sort(),
    [rawKey('claims', 'Q1'), rawKey('claims', 'Q2')]
  );
  assert.equal(env.records().get(rawKey('claims', 'Q1'))!.expiresAt, START + 7 * DAY);

  const reloaded = await provider(env).getEntitiesLightBatch(['Q1', 'Q2'], 'claims');
  assert.equal(net.calls.length, 1);
  assert.deepEqual(reloaded, live);
});

test('raw entity records are kept apart by requested properties, whatever their order', async () => {
  const env = createEnv();
  const net = installNet(rawNet());
  const cache = env.openCache();
  await provider(env, cache).getEntitiesLightBatch(['Q1'], 'labels|claims');
  await flush(cache);
  assert.equal(net.calls.length, 1);

  const reloaded = provider(env);
  const reordered = await reloaded.getEntitiesLightBatch(['Q1'], 'claims|labels');
  assert.equal(net.calls.length, 1, 'same properties in another order are the same request');
  assert.ok(reordered.Q1.labels && reordered.Q1.claims);

  const claimsOnly = await reloaded.getEntitiesLightBatch(['Q1'], 'claims');
  assert.equal(net.calls.length, 2, 'a different set of properties is fetched separately');
  assert.equal(claimsOnly.Q1.labels, undefined);
  const defaults = await reloaded.getEntitiesLightBatch(['Q1']);
  assert.equal(net.calls.length, 3);
  assert.ok(defaults.Q1.descriptions);
});

test('raw batches fetch only what is missing, return missing entities uncached, and ignore invalid ids', async () => {
  const env = createEnv();
  const net = installNet(rawNet((id) => id !== 'Q404'));
  const cache = env.openCache();
  await provider(env, cache).getEntitiesLightBatch(['Q1'], 'claims');
  await flush(cache);
  net.calls.length = 0;

  const reloadedCache = env.openCache();
  const result = await provider(env, reloadedCache).getEntitiesLightBatch(
    ['Q1', 'Q2', 'Q404', 'nope', 'q2'],
    'claims'
  );
  await flush(reloadedCache);
  assert.deepEqual(idsOf(new URL(net.calls[0])).sort(), ['Q2', 'Q404']);
  assert.deepEqual(Object.keys(result).sort(), ['Q1', 'Q2', 'Q404']);
  assert.equal(result.Q404.missing, '');
  assert.deepEqual(
    [...env.records().keys()].sort(),
    [rawKey('claims', 'Q1'), rawKey('claims', 'Q2')],
    'the missing entity is not persisted'
  );

  const none = await provider(env).getEntitiesLightBatch(['nope', ''], 'claims');
  assert.deepEqual(none, {});
  assert.equal(net.calls.length, 1);
});

test('stale raw entities answer a transient failure', async () => {
  const env = createEnv();
  const net = installNet(rawNet());
  const cache = env.openCache();
  const original = await provider(env, cache).getEntitiesLightBatch(['Q1', 'Q2'], 'claims');
  await flush(cache);

  env.clock.t = START + 8 * DAY;
  net.handler = () => json({}, 500);
  const served = await provider(env).getEntitiesLightBatch(['Q1', 'Q2'], 'claims');
  assert.deepEqual(served, original);
});

// ---------------------------------------------------------------------------------------------------------
// Storage failures never get in the way of ordinary retrieval
// ---------------------------------------------------------------------------------------------------------

for (const { name, cache, lookups } of brokenCaches()) {
  test(`entities, labels and raw batches still work with ${name}`, async () => {
    const env = createEnv();
    const net = installNet((url, init) =>
      url.searchParams.get('props') === 'labels|descriptions'
        ? (labelNet() as NetHandler)(url, init)
        : url.searchParams.get('props') === 'claims'
          ? (rawNet() as NetHandler)(url, init)
          : json({ entities: { Q7259: adaEntity() } })
    );
    const p = new WikidataProvider({ cache, now: env.now, readBudgetMs: 20 });

    const started = Date.now();
    assert.equal((await p.getEntity('Q7259')).label, 'Ada Lovelace');
    assert.equal((await p.getLabelsBatch(['Q1'])).get('Q1')?.label, 'Label Q1');
    assert.ok((await p.getEntitiesLightBatch(['Q2'], 'claims')).Q2.claims);
    assert.ok(Date.now() - started < 2000);
    assert.equal(net.calls.length, 3);
    if (name === 'a cache that never answers') {
      assert.equal(lookups(), 1, 'after one slow read the cache is bypassed, not waited on again');
    }
  });
}

test('failing IndexedDB operations degrade to memory and never fail a request', async () => {
  for (const failure of ['error', 'quota', 'abort', 'throw'] as const) {
    const env = createEnv();
    const net = installNet(adaNet());
    env.fake.failAlways('transaction', failure);
    env.fake.failAlways('put', failure);
    env.fake.failAlways('get', failure);
    const p = provider(env, env.openCache());
    assert.equal((await p.getEntity('Q7259')).label, 'Ada Lovelace', failure);
    assert.equal((await p.getEntity('Q7259')).label, 'Ada Lovelace');
    assert.equal(net.calls.length, 1, `${failure}: the in-memory layer still works`);
  }
});

test('a provider with a null cache never touches persistent storage', async () => {
  const env = createEnv();
  const net = installNet(adaNet());
  const p = provider(env, null);
  await p.getEntity('Q7259');
  await p.getEntity('Q7259');
  assert.equal(net.calls.length, 1);
  assert.equal(env.fake.hasDatabase('wonder-knowledge-cache'), false);
});
