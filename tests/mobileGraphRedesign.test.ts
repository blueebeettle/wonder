/**
 * Stage 3G.5 — Mobile Graph Experience Redesign tests:
 * readable initial camera, compact semantic zoom, short edge labels, and focus-first mobile session rules.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  computeReadableInitialZoom,
  DEFAULT_NODE_TITLE_CSS_PX,
  isMobileGraphViewport,
  MAX_MOBILE_INITIAL_ZOOM,
  MIN_MOBILE_INITIAL_ZOOM,
  MIN_READABLE_SCREEN_TITLE_PX,
} from '../src/utils/graphCamera.ts';
import { getEdgeLabelVisibility } from '../src/utils/zoomLabelPolicy.ts';

test('isMobileGraphViewport splits strictly at 768px', () => {
  assert.equal(isMobileGraphViewport(320), true);
  assert.equal(isMobileGraphViewport(375), true);
  assert.equal(isMobileGraphViewport(390), true);
  assert.equal(isMobileGraphViewport(767), true);
  assert.equal(isMobileGraphViewport(768), false);
  assert.equal(isMobileGraphViewport(1366), false);
});

test('computeReadableInitialZoom guarantees readable screen-space node title size', () => {
  const zoom = computeReadableInitialZoom({
    nodeTitleCssPx: DEFAULT_NODE_TITLE_CSS_PX,
  });
  assert.ok(zoom >= MIN_MOBILE_INITIAL_ZOOM);
  assert.ok(zoom <= MAX_MOBILE_INITIAL_ZOOM);
  assert.ok(zoom * DEFAULT_NODE_TITLE_CSS_PX >= MIN_READABLE_SCREEN_TITLE_PX);

  // Smaller CSS font sizes scale up (clamped to MAX_MOBILE_INITIAL_ZOOM)
  const smallTextZoom = computeReadableInitialZoom({ nodeTitleCssPx: 10 });
  assert.equal(smallTextZoom, MAX_MOBILE_INITIAL_ZOOM);
});

test('getEdgeLabelVisibility hides non-highlighted labels in compact mid-zoom while keeping active ones readable', () => {
  assert.equal(
    getEdgeLabelVisibility({
      band: 'mid',
      isSelected: false,
      isHighlighted: false,
      isHovered: false,
      isFocused: false,
      isCompact: true,
    }),
    'hidden'
  );
  assert.equal(
    getEdgeLabelVisibility({
      band: 'mid',
      isSelected: false,
      isHighlighted: true,
      isHovered: false,
      isFocused: false,
      isCompact: true,
    }),
    'full'
  );
  assert.equal(
    getEdgeLabelVisibility({
      band: 'low',
      isSelected: true,
      isHighlighted: true,
      isHovered: false,
      isFocused: false,
      isCompact: true,
    }),
    'full'
  );
});

test('Structural guards: mobile camera respects restored viewport and Focus Mode only defaults on new mobile sessions', () => {
  const canvasSrc = readFileSync(
    'src/components/graph/KnowledgeGraphCanvas.tsx',
    'utf8'
  );
  assert.match(canvasSrc, /computeReadableInitialZoom/);
  assert.match(canvasSrc, /setCenter\(cx, cy, \{ zoom: readableZoom, duration: 0 \}\)/);
  assert.match(canvasSrc, /More graph controls/);
  assert.match(canvasSrc, /View full network/);

  const exploreSrc = readFileSync('src/pages/ExplorePage.tsx', 'utf8');
  assert.match(exploreSrc, /if \(initialSnapshot\) return initialSnapshot\.focusMode;/);
  assert.match(exploreSrc, /window\.innerWidth < 768/);
});
