/**
 * Stage 3H.1 — Behavioural reproduction & regression tests for W01 (Spoiler protection)
 * and W02 (Exploration session generation).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

test('W01 reproduction: locally resolved creative work in real-world mode with spoiler-marked relationships enforces policy even when Wikidata is unavailable', async () => {
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { ExploreWorkspace } = await vite.ssrLoadModule('/src/pages/ExplorePage.tsx');
    const { getGraphDatasetForTopic } = await vite.ssrLoadModule('/src/data/graphs.ts');
    const { SAMPLE_TOPICS } = await vite.ssrLoadModule('/src/data/topics.ts');

    const onePieceTopic = SAMPLE_TOPICS.find((t: { id: string }) => t.id === 'one-piece');
    const onePieceDataset = getGraphDatasetForTopic(onePieceTopic);

    // Simulate Cautious policy in localStorage-less SSR / blocked external request scenario:
    // Creative work resolved with headerMode='real-world' while remote Wikidata failed/blocked.
    const html = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/explore?topic=one-piece'] },
        React.createElement(ExploreWorkspace, {
          headerTitle: 'One Piece',
          headerMode: 'real-world',
          dataset: onePieceDataset,
          knowledgeTopic: null,
          wikidataState: { status: 'error', data: null, error: 'Blocked' },
          allowDynamicExpansion: true,
          activeCuratedId: 'one-piece',
          noticeText: null,
          noticeRetryable: false,
          isLoading: false,
          loadError: null,
          onRetry: () => {},
          panelOpen: true,
          onTogglePanel: () => {},
          onOpenPanel: () => {},
          onClosePanel: () => {},
          onSelectCuratedTopic: () => {},
        })
      )
    );

    // Even under Balanced (default when localStorage is absent), Void Century is explicitly
    // marked `contains-spoilers` and MUST be redacted — never leaked in markup.
    assert.equal(
      html.includes('Void Century'),
      false,
      'Explicitly spoiler-marked Void Century must be redacted even in real-world mode without remote Wikidata'
    );
    assert.match(
      html,
      /aria-label="Spoiler policy"/,
      'Spoiler policy controls must remain available for locally identified fictional works'
    );
  } finally {
    await vite.close();
  }
});

test('W02 reproduction: returning to a previously visited topic in the same session provider must allocate a fresh visit generation', async () => {
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { ExplorationSessionProvider } = await vite.ssrLoadModule(
      '/src/contexts/ExplorationSessionContext.tsx'
    );
    const { useExplorationSession } = await vite.ssrLoadModule(
      '/src/hooks/useExplorationSession.ts'
    );

    // Inspect how ExplorationSessionProvider handles A -> B -> A when a new visit generation is allocated vs reused
    let ctx: ReturnType<typeof useExplorationSession> = null;
    function Probe() {
      ctx = useExplorationSession();
      return null;
    }

    renderToStaticMarkup(
      React.createElement(
        ExplorationSessionProvider,
        null,
        React.createElement(Probe)
      )
    );

    assert.ok(ctx);
    const genA1 = ctx.nextGeneration();
    ctx.saveSession({
      generation: genA1,
      sessionKey: 'curated:black-holes',
      search: 'topic=black-holes',
      panelOpen: true,
      retrievedTopicState: null,
      fetchState: { completedKey: null, error: null, failure: null },
      wikidataResultState: { completedKey: null, data: null, error: null },
      loreBundleState: { key: null, bundle: null },
      workspace: null,
    });

    const genB = ctx.nextGeneration();
    ctx.saveSession({
      generation: genB,
      sessionKey: 'curated:ancient-egypt',
      search: 'topic=ancient-egypt',
      panelOpen: true,
      retrievedTopicState: null,
      fetchState: { completedKey: null, error: null, failure: null },
      wikidataResultState: { completedKey: null, data: null, error: null },
      loreBundleState: { key: null, bundle: null },
      workspace: null,
    });

    // If a caller reuses genA1 (the baseline bug), saveSession rejects it and active session stays Ancient Egypt.
    // Allocating a fresh monotonic generation via activateVisit succeeds and supersedes genB, while stale genB writes are ignored.
    const v1 = ctx.activateVisit('curated:black-holes');
    // Idempotent for the same active visit (e.g. React Strict Mode double-effect)
    const v1Repeat = ctx.activateVisit('curated:black-holes');
    assert.equal(v1Repeat.generation, v1.generation);

    const v2 = ctx.activateVisit('curated:ancient-egypt');
    assert.ok(v2.generation > v1.generation);
    ctx.saveSession({
      generation: v2.generation,
      sessionKey: 'curated:ancient-egypt',
      search: 'topic=ancient-egypt',
      panelOpen: true,
      retrievedTopicState: null,
      fetchState: { completedKey: null, error: null, failure: null },
      wikidataResultState: { completedKey: null, data: null, error: null },
      loreBundleState: { key: null, bundle: null },
      workspace: null,
    });

    // Returning to Black Holes allocates a fresh monotonic generation (A -> B -> A)
    const v3 = ctx.activateVisit('curated:black-holes');
    assert.ok(v3.generation > v2.generation);
    ctx.saveSession({
      generation: v3.generation,
      sessionKey: 'curated:black-holes',
      search: 'topic=black-holes',
      panelOpen: true,
      retrievedTopicState: null,
      fetchState: { completedKey: null, error: null, failure: null },
      wikidataResultState: { completedKey: null, data: null, error: null },
      loreBundleState: { key: null, bundle: null },
      workspace: null,
    });
    assert.equal(ctx.getActiveSession()?.sessionKey, 'curated:black-holes');
    assert.equal(ctx.getActiveSession()?.generation, v3.generation);

    // Late unfinished B snapshot (v2.generation < v3.generation) must not overwrite Black Holes
    ctx.saveSession({
      generation: v2.generation,
      sessionKey: 'curated:ancient-egypt',
      search: 'topic=ancient-egypt',
      panelOpen: true,
      retrievedTopicState: null,
      fetchState: { completedKey: null, error: null, failure: null },
      wikidataResultState: { completedKey: null, data: null, error: null },
      loreBundleState: { key: null, bundle: null },
      workspace: null,
    });
    assert.equal(ctx.getActiveSession()?.sessionKey, 'curated:black-holes');

    // Stale same-topic panel update (v1.generation < v3.generation) must be rejected
    ctx.updatePanelOpen('curated:black-holes', false, v1.generation);
    assert.equal(ctx.getActiveSession()?.panelOpen, true);
    ctx.updatePanelOpen('curated:black-holes', false, v3.generation);
    assert.equal(ctx.getActiveSession()?.panelOpen, false);

    // Repeated navigation A -> B -> A -> B -> A keeps advancing monotonically
    const v4 = ctx.activateVisit('curated:ancient-egypt');
    const v5 = ctx.activateVisit('curated:black-holes');
    assert.ok(v4.generation > v3.generation);
    assert.ok(v5.generation > v4.generation);
  } finally {
    await vite.close();
  }
});

test('W01 behavioural policy: explicit spoilers hide even in real-world creative works without making ordinary real-world topics fictional', async () => {
  const {
    resolveExplorationNarrativeContext,
    shouldHideSpoiler,
    computeHiddenSpoilerIds,
  } = await import('../src/services/knowledge/spoilerPolicy.ts');

  // 1. Ordinary real-world topic stays non-spoiler
  const blackHolesCtx = resolveExplorationNarrativeContext({
    headerMode: 'real-world',
    remoteClassification: 'scientific-concept',
    dataset: {
      rootTopicId: 'bh',
      initialNodes: [
        { id: 'bh', title: 'Black Holes', category: 'Core Topic', summary: '', mode: 'real-world', classification: 'scientific-concept' },
      ],
      initialEdges: [],
    },
    conceptNodes: [
      { id: 'bh', mode: 'real-world', classification: 'scientific-concept' },
    ],
    relationshipEdges: [],
    hasLoreBundle: false,
    knowledgeTopic: null,
  });
  assert.equal(blackHolesCtx.isSpoilerContext, false);
  assert.equal(blackHolesCtx.showSpoilerControls, false);
  assert.equal(
    shouldHideSpoiler({ spoilerStatus: 'unknown', policy: 'cautious', isFictionalContext: blackHolesCtx.isSpoilerContext }),
    false
  );

  // 2. Real-world creative work with spoiler-marked relationship + failed Wikidata stays protected
  const creativeWorkCtx = resolveExplorationNarrativeContext({
    headerMode: 'real-world',
    remoteClassification: undefined,
    dataset: {
      rootTopicId: 'op',
      initialNodes: [
        { id: 'op', title: 'One Piece', category: 'Manga', summary: '', mode: 'real-world', classification: 'fictional-work', spoilerStatus: 'reviewed-safe' },
        { id: 'vc', title: 'Void Century', category: 'Lore', summary: '', mode: 'fictional', spoilerStatus: 'contains-spoilers' },
      ],
      initialEdges: [{ id: 'e1', source: 'op', target: 'vc', label: 'mentions', spoilerStatus: 'contains-spoilers' }],
    },
    conceptNodes: [
      { id: 'op', mode: 'real-world', classification: 'fictional-work', spoilerStatus: 'reviewed-safe' },
      { id: 'vc', mode: 'fictional', spoilerStatus: 'contains-spoilers' },
    ],
    relationshipEdges: [{ id: 'e1', spoilerStatus: 'contains-spoilers' }],
    hasLoreBundle: false,
    knowledgeTopic: null,
  });
  assert.equal(creativeWorkCtx.isSpoilerContext, true);
  assert.equal(creativeWorkCtx.showSpoilerControls, true);

  // Even if isFictionalContext were false, explicit spoiler marks hide under Balanced/Cautious
  const explicitOnly = computeHiddenSpoilerIds({
    nodes: [
      { id: 'op', spoilerStatus: 'reviewed-safe' },
      { id: 'vc', spoilerStatus: 'contains-spoilers' },
    ],
    edges: [{ id: 'e1', source: 'op', target: 'vc', spoilerStatus: 'contains-spoilers' }],
    policy: 'balanced',
    isFictionalContext: false,
  });
  assert.equal(explicitOnly.hiddenNodeIds.has('vc'), true);
  assert.equal(explicitOnly.hiddenEdgeIds.has('e1'), true);
});
