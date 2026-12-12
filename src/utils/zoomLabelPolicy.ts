/**
 * Semantic zoom for relationship labels. Pure functions so the thresholds are testable and the canvas only
 * has to feed in the current zoom.
 *
 *   zoom < 50%        low  — inactive labels are hidden (the line stays clickable)
 *   50% ≤ zoom < 80%  mid  — labels are shown, the active ones emphasised
 *   zoom ≥ 80%        high — every label is shown in full
 *
 * A selected, hovered or keyboard-focused relationship is always fully visible at every zoom, so it is
 * inspectable regardless of the band. Underlying nodes/edges are never touched by any of this.
 */

export type ZoomBand = 'low' | 'mid' | 'high';

export const ZOOM_BAND_THRESHOLDS = {
  mid: 0.5,
  high: 0.8,
  /** Dead zone on each side of a threshold so a label never flickers while zoom hovers around it. */
  hysteresis: 0.02,
} as const;

/** Band for a zoom level with no history (first render, fit-to-view). */
export function initialZoomBand(zoom: number): ZoomBand {
  if (zoom < ZOOM_BAND_THRESHOLDS.mid) return 'low';
  if (zoom < ZOOM_BAND_THRESHOLDS.high) return 'mid';
  return 'high';
}

/**
 * Next band given the previous one. Crossing a threshold upward needs `threshold + hysteresis`, crossing it
 * downward needs `threshold − hysteresis`, so oscillating around a threshold keeps the current band.
 */
export function nextZoomBand(previous: ZoomBand, zoom: number): ZoomBand {
  const { mid, high, hysteresis } = ZOOM_BAND_THRESHOLDS;
  let band = previous;
  if (band === 'low' && zoom >= mid + hysteresis) band = 'mid';
  if (band === 'mid' && zoom >= high + hysteresis) band = 'high';
  if (band === 'high' && zoom < high - hysteresis) band = 'mid';
  if (band === 'mid' && zoom < mid - hysteresis) band = 'low';
  return band;
}

/**
 * - `full`   readable chip
 * - `muted`  readable but de-emphasised
 * - `hidden` visually hidden; still in the DOM and keyboard-focusable, and revealed on focus/hover/selection
 */
export type EdgeLabelVisibility = 'full' | 'muted' | 'hidden';

export function getEdgeLabelVisibility(params: {
  band: ZoomBand;
  isSelected: boolean;
  /** Connected to the selected node/edge. */
  isHighlighted: boolean;
  isHovered: boolean;
  isFocused: boolean;
  /** A spoiler-protected relationship shows only a generic placeholder label, which is pure noise when zoomed out. */
  isPlaceholder?: boolean;
  /** Compact mobile viewports hide non-highlighted labels in the mid band to reduce clutter. */
  isCompact?: boolean;
}): EdgeLabelVisibility {
  const {
    band,
    isSelected,
    isHighlighted,
    isHovered,
    isFocused,
    isPlaceholder = false,
    isCompact = false,
  } = params;
  if (isSelected || isHovered || isFocused) return 'full';
  if (band === 'high') return 'full';
  if (band === 'mid') {
    if (isCompact) return isHighlighted ? 'full' : 'hidden';
    return isHighlighted ? 'full' : 'muted';
  }
  if (isPlaceholder) return 'hidden';
  return isHighlighted ? 'muted' : 'hidden';
}
