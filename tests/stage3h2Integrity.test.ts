/**
 * Stage 3H.2 — Knowledge Integrity (W03) and External URL Validation (W10) regression tests.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import {
  validateExternalReferenceUrl,
  validateExternalUrl,
  validateWikimediaArticleUrl,
  validateWikimediaImageUrl,
} from '../src/services/knowledge/urlPolicy.ts';
import { createKnowledgeCache } from '../src/services/knowledge/knowledgeCache.ts';
import { providerCacheKey } from '../src/services/knowledge/providerCache.ts';
import { WikipediaKnowledgeProvider } from '../src/services/knowledge/wikipediaProvider.ts';
import { WikidataProvider } from '../src/services/knowledge/wikidataProvider.ts';
import { KnowledgeProviderError } from '../src/services/knowledge/KnowledgeProvider.ts';

test('W10: urlPolicy validates allowed HTTPS destinations and rejects unsafe/deceptive URLs', () => {
  // Valid
  assert.equal(
    validateWikimediaArticleUrl('https://en.wikipedia.org/wiki/Black_hole'),
    'https://en.wikipedia.org/wiki/Black_hole'
  );
  assert.equal(
    validateWikimediaArticleUrl('https://www.wikidata.org/wiki/Q589'),
    'https://www.wikidata.org/wiki/Q589'
  );
  assert.equal(
    validateWikimediaImageUrl('https://upload.wikimedia.org/wikipedia/commons/a/ab/Test.jpg'),
    'https://upload.wikimedia.org/wikipedia/commons/a/ab/Test.jpg'
  );
  assert.equal(
    validateWikimediaImageUrl('https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4f/Black_hole.jpg/330px-Black_hole.jpg'),
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4f/Black_hole.jpg/330px-Black_hole.jpg'
  );
  assert.equal(
    validateWikimediaImageUrl('//upload.wikimedia.org/wikipedia/commons/a/ab/Test.jpg'),
    'https://upload.wikimedia.org/wikipedia/commons/a/ab/Test.jpg'
  );
  assert.equal(
    validateExternalReferenceUrl('https://creativecommons.org/licenses/by-sa/4.0/'),
    'https://creativecommons.org/licenses/by-sa/4.0/'
  );
  assert.equal(
    validateExternalUrl('https://en.wikipedia.org/w/api.php', 'trusted-api'),
    'https://en.wikipedia.org/w/api.php'
  );

  // Protocol-relative confusion & unexpected image hosts
  assert.equal(validateWikimediaImageUrl('///upload.wikimedia.org/a.jpg'), undefined);
  assert.equal(validateWikimediaImageUrl('//\\upload.wikimedia.org/a.jpg'), undefined);
  assert.equal(validateWikimediaImageUrl('https://evil.example/image.png'), undefined);
  assert.equal(validateWikimediaImageUrl('https://en.wikipedia.org/evil.png'), undefined);

  // Deceptive lookalike domains & embedded credentials
  assert.equal(
    validateWikimediaArticleUrl('https://wikipedia.org.evil.example/wiki/Black_hole'),
    undefined
  );
  assert.equal(
    validateWikimediaArticleUrl('https://evilwikipedia.org/wiki/Black_hole'),
    undefined
  );
  assert.equal(
    validateWikimediaArticleUrl('https://user:pass@en.wikipedia.org/wiki/Black_hole'),
    undefined
  );
  assert.equal(
    validateWikimediaImageUrl('https://user:pass@upload.wikimedia.org/a.jpg'),
    undefined
  );
  assert.equal(
    validateExternalReferenceUrl('https://user:pass@example.com/ref'),
    undefined
  );

  // Unsafe protocols, HTTP downgrade, malformed strings
  assert.equal(validateExternalReferenceUrl('javascript:alert(1)'), undefined);
  assert.equal(validateWikimediaImageUrl('data:image/svg+xml,<svg/>'), undefined);
  assert.equal(validateExternalReferenceUrl('file:///etc/passwd'), undefined);
  assert.equal(validateWikimediaArticleUrl('http://en.wikipedia.org/wiki/Black_hole'), undefined);
  assert.equal(validateExternalReferenceUrl('not a url'), undefined);
  assert.equal(validateExternalReferenceUrl('https://example.com/\nline'), undefined);
  assert.equal(validateExternalUrl('https://evil.example/api', 'trusted-api'), undefined);
});

test('W10: Wikipedia and Wikidata providers sanitize unsafe URLs from cached records', async () => {
  const cache = createKnowledgeCache({ indexedDB: null, now: () => 1_700_000_000_000 });
  const wiki = new WikipediaKnowledgeProvider({ cache, now: () => 1_700_000_000_000 });
  const wd = new WikidataProvider({ cache, now: () => 1_700_000_000_000 });

  const topicKey = providerCacheKey('wikipedia', 'topic-summary', 'Cached_Unsafe');
  await cache.write({
    key: topicKey,
    provider: 'wikipedia',
    dataType: 'topic-summary',
    ttlMs: 999_000,
    payload: {
      id: 'wiki:Cached_Unsafe',
      title: 'Cached Unsafe',
      description: 'Test',
      summary: 'Valid summary.',
      mode: 'real-world',
      provenance: 'wikipedia',
      retrievedAt: '2026-01-01T00:00:00.000Z',
      thumbnail: {
        url: 'https://evil.example/tracker.png',
        licenseShortName: 'CC0',
        licenseUrl: 'javascript:alert(1)',
      },
      sources: [
        {
          id: 'wikipedia:1',
          provider: 'wikipedia',
          title: 'Cached Unsafe',
          url: 'https://wikipedia.org.evil.example/wiki/Cached_Unsafe',
          licenseUrl: 'data:text/html,boom',
          retrievedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    },
  });

  const restoredTopic = await wiki.getTopicByTitle('Cached_Unsafe');
  assert.equal(restoredTopic.thumbnail, undefined);
  assert.equal(restoredTopic.sources[0].url, undefined);
  assert.equal(restoredTopic.sources[0].licenseUrl, undefined);

  const entityKey = providerCacheKey('wikidata', 'entity', 'entity', 'Q589');
  await cache.write({
    key: entityKey,
    provider: 'wikidata',
    dataType: 'entity',
    ttlMs: 999_000,
    payload: {
      id: 'Q589',
      label: 'Black hole',
      description: 'Region of spacetime',
      entityTypeIds: [],
      sitelinks: {
        enwiki: {
          title: 'Black hole',
          url: 'http://en.wikipedia.org/wiki/Black_hole',
        },
      },
      statements: [],
      retrievedAt: '2026-01-01T00:00:00.000Z',
      source: {
        id: 'wikidata:Q589',
        provider: 'wikidata',
        title: 'Black hole',
        url: 'javascript:alert(1)',
        licenseUrl: 'file:///tmp/license',
        retrievedAt: '2026-01-01T00:00:00.000Z',
      },
    },
  });

  const restoredEntity = await wd.getEntity('Q589');
  assert.equal(restoredEntity.sitelinks.enwiki.url, undefined);
  assert.equal(restoredEntity.source.url, undefined);
  assert.equal(restoredEntity.source.licenseUrl, undefined);
});

test('W03: Wikipedia disambiguation responses are never cached as authoritative topic summaries', async () => {
  const cache = createKnowledgeCache({ indexedDB: null, now: () => 1_700_000_000_000 });
  const prevFetch = globalThis.fetch;
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = globalThis;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          type: 'disambiguation',
          title: 'Mercury',
          titles: { canonical: 'Mercury' },
          extract: 'Mercury may refer to several subjects.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const wiki = new WikipediaKnowledgeProvider({ cache, now: () => 1_700_000_000_000 });
    const result = await wiki.getTopicByTitle('Mercury');
    assert.equal(result.isDisambiguation, true);

    const stored = await cache.read(
      providerCacheKey('wikipedia', 'topic-summary', 'Mercury')
    );
    assert.equal(stored, null);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('W03: resolveNodeIdentityAndDetails returns discriminated disambiguation without wikiTopic and handles NOT_FOUND cleanly', async () => {
  const { resolveNodeIdentityAndDetails } = await import(
    '../src/services/knowledge/topicResolver.ts'
  );
  const { wikipediaProvider } = await import(
    '../src/services/knowledge/wikipediaProvider.ts'
  );
  const { wikidataProvider } = await import(
    '../src/services/knowledge/wikidataProvider.ts'
  );

  const origGetTopic = wikipediaProvider.getTopicByTitle.bind(wikipediaProvider);
  const origGetEntity = wikidataProvider.getEntity.bind(wikidataProvider);

  try {
    // 1. Step 1 disambiguation returns status: 'disambiguation' with NO wikiTopic field
    wikipediaProvider.getTopicByTitle = async () => ({
      id: 'wiki:Mercury',
      title: 'Mercury',
      description: 'Disambiguation page',
      summary: 'Mercury may refer to...',
      mode: 'unknown',
      provenance: 'wikipedia',
      isDisambiguation: true,
      retrievedAt: '2026-01-01T00:00:00.000Z',
      sources: [],
    });

    const disambig = await resolveNodeIdentityAndDetails({
      node: { id: 'mercury-node', title: 'Mercury', category: 'Topic', summary: 'Existing summary', mode: 'unknown' },
    });
    assert.equal(disambig.status, 'disambiguation');
    assert.equal('wikiTopic' in disambig, false);

    // 2. Step 2 (known wikidataId) receiving a disambiguation enwiki page falls back to wikidata-only
    wikidataProvider.getEntity = async () => ({
      id: 'Q308',
      label: 'Mercury',
      description: 'Innermost planet',
      entityTypeIds: [],
      sitelinks: { enwiki: { title: 'Mercury' } },
      statements: [],
      retrievedAt: '2026-01-01T00:00:00.000Z',
      source: {
        id: 'wikidata:Q308',
        provider: 'wikidata',
        title: 'Mercury',
        url: 'https://www.wikidata.org/wiki/Q308',
        retrievedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    const step2Disambig = await resolveNodeIdentityAndDetails({
      node: { id: 'q308', wikidataId: 'Q308', title: 'Mercury', category: 'Planet', summary: 'Planet summary', mode: 'real-world' },
    });
    assert.equal(step2Disambig.status, 'wikidata-only');
    assert.equal('wikiTopic' in step2Disambig, false);

    // 3. NOT_FOUND maps to unresolved
    wikipediaProvider.getTopicByTitle = async () => {
      throw new KnowledgeProviderError('NOT_FOUND', 'Missing');
    };
    const missing = await resolveNodeIdentityAndDetails({
      node: { id: 'missing-node', title: 'NoSuchTopicXYZ', category: 'Topic', summary: '', mode: 'unknown' },
    });
    assert.equal(missing.status, 'unresolved');
  } finally {
    wikipediaProvider.getTopicByTitle = origGetTopic;
    wikidataProvider.getEntity = origGetEntity;
  }
});

test('W10 UI: rendered external links enforce rel="noopener noreferrer" and omit unsafe URLs/thumbnails', async () => {
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { TopicThumbnail } = await vite.ssrLoadModule(
      '/src/components/graph/TopicDetailParts.tsx'
    );
    const { EvidenceDetails } = await vite.ssrLoadModule(
      '/src/components/graph/RelationshipEvidence.tsx'
    );

    const badThumbHtml = renderToStaticMarkup(
      React.createElement(TopicThumbnail, {
        thumbnail: {
          url: 'https://evil.example/bad.png',
          licenseShortName: 'CC0',
          licenseUrl: 'javascript:alert(1)',
        },
        alt: 'Bad thumb',
      })
    );
    assert.equal(badThumbHtml, '');

    const goodThumbHtml = renderToStaticMarkup(
      React.createElement(TopicThumbnail, {
        thumbnail: {
          url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Good.jpg',
          licenseShortName: 'CC BY-SA 4.0',
          licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
        },
        alt: 'Good thumb',
      })
    );
    assert.match(goodThumbHtml, /referrerPolicy="no-referrer"/);
    assert.match(goodThumbHtml, /rel="noopener noreferrer"/);

    const badEvidenceHtml = renderToStaticMarkup(
      React.createElement(EvidenceDetails, {
        claim: {
          id: 'e1',
          source: 'a',
          target: 'b',
          label: 'ref',
          provenance: {
            id: 'p1',
            provider: 'wikidata',
            title: 'Bad source',
            url: 'javascript:alert(1)',
            retrievedAt: '2026-01-01T00:00:00.000Z',
          },
        },
      })
    );
    assert.equal(badEvidenceHtml.includes('<a '), false);
    assert.match(badEvidenceHtml, /Bad source/);
  } finally {
    await vite.close();
  }
});
