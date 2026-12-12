/**
 * Stage 3G.1 & 3G.2 — Exploration continuity, stale-async generation guards, and parked-graph/memoization guards.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React, { useEffect } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test('ExplorationSessionProvider preserves session and blocks stale-generation writes', async () => {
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

    let capturedCtx: ReturnType<typeof useExplorationSession> = null;
    function Probe() {
      const ctx = useExplorationSession();
      capturedCtx = ctx;
      useEffect(() => {}, []);
      return React.createElement('div', null, 'probe');
    }

    renderToStaticMarkup(
      React.createElement(
        ExplorationSessionProvider,
        null,
        React.createElement(Probe)
      )
    );

    assert.ok(capturedCtx, 'ExplorationSessionContext must be provided');
    const g1 = capturedCtx.nextGeneration();
    capturedCtx.saveSession({
      generation: g1,
      sessionKey: 'curated:black-holes',
      search: 'topic=black-holes',
      panelOpen: true,
      retrievedTopicState: null,
      fetchState: { completedKey: null, error: null, failure: null },
      wikidataResultState: { completedKey: null, data: null, error: null },
      loreBundleState: { key: null, bundle: null },
      workspace: {
        conceptNodes: [
          {
            id: 'bh',
            title: 'Black Holes',
            category: 'Astrophysics',
            summary: 'Extreme gravity.',
            mode: 'real-world',
          },
        ],
        relationshipEdges: [],
        selectedNodeId: 'bh',
        selectedEdgeId: null,
        expandedNodeIds: ['bh'],
        lastExpandedNodeId: 'bh',
        nodeExpansionStatusMap: { bh: 'expanded' },
        expansionErrors: {},
        expansionNotes: {},
        perspective: 'all',
        categoryFilter: 'all',
        revealedSpoilerIds: ['op-spoil'],
        spoilerDismissed: false,
        focusMode: true,
        mobileSheetExpanded: false,
        trail: ['bh', 'eh'],
        lazyDetailsCacheEntries: [],
        panelScrollEntries: [],
        journeyScrollEntries: [],
        nodePositionsEntries: [['bh', { x: 120, y: 240 }]],
        cameraViewport: { x: 10, y: 20, zoom: 0.85 },
      },
    });

    const resumed = capturedCtx.getActiveSession();
    assert.ok(resumed);
    assert.equal(resumed.sessionKey, 'curated:black-holes');
    assert.deepEqual(resumed.workspace?.trail, ['bh', 'eh']);
    assert.equal(resumed.workspace?.focusMode, true);
    assert.deepEqual(resumed.workspace?.revealedSpoilerIds, ['op-spoil']);
    assert.deepEqual(resumed.workspace?.cameraViewport, {
      x: 10,
      y: 20,
      zoom: 0.85,
    });

    // Start a new exploration (generation 2): stale writes from generation 1 must be ignored.
    const g2 = capturedCtx.nextGeneration();
    assert.ok(g2 > g1);
    capturedCtx.saveSession({
      generation: g2,
      sessionKey: 'curated:one-piece',
      search: 'topic=one-piece',
      panelOpen: false,
      retrievedTopicState: null,
      fetchState: { completedKey: null, error: null, failure: null },
      wikidataResultState: { completedKey: null, data: null, error: null },
      loreBundleState: { key: null, bundle: null },
      workspace: null,
    });

    // Attempt stale overwrite from g1
    capturedCtx.saveSession({
      generation: g1,
      sessionKey: 'curated:black-holes',
      search: 'topic=black-holes',
      panelOpen: true,
      retrievedTopicState: null,
      fetchState: { completedKey: null, error: null, failure: null },
      wikidataResultState: { completedKey: null, data: null, error: null },
      loreBundleState: { key: null, bundle: null },
      workspace: null,
    });
    capturedCtx.updateWorkspaceSnapshot('curated:one-piece', g1, {
      conceptNodes: [],
      relationshipEdges: [],
      selectedNodeId: 'stale',
      selectedEdgeId: null,
      expandedNodeIds: [],
      lastExpandedNodeId: null,
      nodeExpansionStatusMap: {},
      expansionErrors: {},
      expansionNotes: {},
      perspective: 'all',
      categoryFilter: 'all',
      revealedSpoilerIds: [],
      spoilerDismissed: false,
      focusMode: false,
      mobileSheetExpanded: false,
      trail: ['stale'],
      lazyDetailsCacheEntries: [],
      panelScrollEntries: [],
      journeyScrollEntries: [],
      nodePositionsEntries: [],
      cameraViewport: null,
    });

    const current = capturedCtx.getActiveSession();
    assert.equal(current?.sessionKey, 'curated:one-piece');
    assert.equal(current?.workspace, null);
  } finally {
    await vite.close();
  }
});

test('Structural guards: App wraps Routes in ExplorationSessionProvider and canvas skips parked sync / ELK on restore', () => {
  const appSrc = readFileSync('src/App.tsx', 'utf8');
  assert.match(appSrc, /ExplorationSessionProvider/);
  // ExplorePage must remain a route element, not kept permanently mounted across unrelated routes.
  assert.match(appSrc, /<Route path="\/explore" element=\{<ExplorePage \/>\} \/>/);

  const canvasSrc = readFileSync(
    'src/components/graph/KnowledgeGraphCanvas.tsx',
    'utf8'
  );
  assert.match(canvasSrc, /if \(isParked\) return;/);
  assert.match(canvasSrc, /canRestoreSavedPositions/);
  assert.match(canvasSrc, /setViewport\(saved, \{ duration: 0 \}\)/);

  const nodeSrc = readFileSync(
    'src/components/graph/TopicGraphNode.tsx',
    'utf8'
  );
  assert.match(nodeSrc, /memo\(function TopicGraphNode/);

  const edgeSrc = readFileSync(
    'src/components/graph/TopicGraphEdge.tsx',
    'utf8'
  );
  assert.match(edgeSrc, /memo\(function TopicGraphEdge/);

  const exploreSrc = readFileSync('src/pages/ExplorePage.tsx', 'utf8');
  assert.match(exploreSrc, /status === 'loading' \? 'unexpanded' : status/);
  assert.match(exploreSrc, /active\.search === searchParams\.toString\(\)/);
});
