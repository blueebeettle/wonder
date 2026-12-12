/**
 * Pure camera-zoom helpers for readable initial graph framing on narrow mobile viewports.
 *
 * Desktop and tablet viewports (>= 768px) continue to use safe-area `fitView`.
 * Below 768px, fitting 15+ radial nodes into a 320-390px screen shrinks 13-14px node titles down to ~5px.
 * Instead, we compute a readable zoom from actual rendered node-title CSS font size and center on the
 * selected/root node, letting surrounding nodes extend beyond the viewport until the user pans or clicks
 * "Fit graph".
 */

export const MOBILE_GRAPH_BREAKPOINT_PX = 768;
export const DEFAULT_NODE_TITLE_CSS_PX = 14;
export const MIN_READABLE_SCREEN_TITLE_PX = 12.5;
export const MIN_MOBILE_INITIAL_ZOOM = 0.9;
export const MAX_MOBILE_INITIAL_ZOOM = 1.15;

export function isMobileGraphViewport(viewportWidth: number): boolean {
  return viewportWidth > 0 && viewportWidth < MOBILE_GRAPH_BREAKPOINT_PX;
}

/**
 * Computes a readable initial zoom level from the node title's CSS font size.
 * Guarantees at least `MIN_READABLE_SCREEN_TITLE_PX` on screen, clamped to `[0.9, 1.15]`.
 */
export function computeReadableInitialZoom(params: {
  nodeTitleCssPx?: number;
  minScreenTitlePx?: number;
  minZoom?: number;
  maxZoom?: number;
}): number {
  const {
    nodeTitleCssPx = DEFAULT_NODE_TITLE_CSS_PX,
    minScreenTitlePx = MIN_READABLE_SCREEN_TITLE_PX,
    minZoom = 0.35,
    maxZoom = 1.75,
  } = params;

  const safeCssPx = nodeTitleCssPx > 0 ? nodeTitleCssPx : DEFAULT_NODE_TITLE_CSS_PX;
  const target = Math.max(
    MIN_MOBILE_INITIAL_ZOOM,
    minScreenTitlePx / safeCssPx
  );
  return Math.min(
    maxZoom,
    Math.min(MAX_MOBILE_INITIAL_ZOOM, Math.max(minZoom, target))
  );
}
