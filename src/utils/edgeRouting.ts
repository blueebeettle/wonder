/**
 * Pure, dependency-free geometry for relationship edges: node-aware routing and label placement.
 *
 * Everything here is O(edges × nodes × small constant) and is evaluated per render of a single edge —
 * there is no layout pass, no iteration over the whole graph and nothing that runs continuously.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface EdgeGeometryInput {
  sourceRect: Rect;
  targetRect: Rect;
  /** Every OTHER visible node (never the edge's own endpoints). */
  obstacles: Rect[];
  parallelIndex: number;
  parallelCount: number;
  isReversed: boolean;
  /** Estimated rendered size of the label chip, in flow coordinates. */
  labelSize: { width: number; height: number };
}

export interface EdgeGeometry {
  path: string;
  start: Point;
  end: Point;
  /** Quadratic control point, or null for a straight segment. */
  control: Point | null;
  label: Point;
  /** Arrowhead polygon `points` attribute, oriented along the incoming tangent at `end`. */
  arrowPoints: string;
  /** True when the route was bent to avoid a node that the straight line would have crossed. */
  detoured: boolean;
}

const PARALLEL_SPACING = 58;
const OBSTACLE_PADDING = 10;
/** Peak sideways deflection (px) tried when a straight line would cross an unrelated node, smallest first. */
const DETOUR_OFFSETS = [44, 88, 132, 176, 220, 264, 308];
/** A detour never bows out further than this share of the edge length, so long edges get gentle arcs and short edges never get wild ones. */
const MAX_DETOUR_RATIO = 0.4;
const MIN_DETOUR_CAP = 132;
/** Clearances tried in order: comfortable first, then just off the node body in crowded layouts. */
const DETOUR_CLEARANCES = [OBSTACLE_PADDING, 2];
const CURVE_SAMPLES = 18;
const LABEL_T_CANDIDATES = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74];

export function rectCenter(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

export function inflateRect(rect: Rect, by: number): Rect {
  return {
    x: rect.x - by,
    y: rect.y - by,
    width: rect.width + by * 2,
    height: rect.height + by * 2,
  };
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

export function pointInRect(p: Point, rect: Rect): boolean {
  return (
    p.x >= rect.x &&
    p.x <= rect.x + rect.width &&
    p.y >= rect.y &&
    p.y <= rect.y + rect.height
  );
}

/**
 * Intersection of the ray from the rect's centre toward `toward` with the rect boundary, pushed outward by
 * `inset` so arrowheads sit cleanly on the node border.
 */
export function getRectBoundaryPoint(
  box: Rect,
  toward: Point,
  inset: number = 0
): Point {
  const { x: cx, y: cy } = rectCenter(box);
  const dx = toward.x - cx;
  const dy = toward.y - cy;

  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
    return { x: cx, y: cy };
  }

  const halfW = box.width / 2 + inset;
  const halfH = box.height / 2 + inset;
  const scaleX = Math.abs(dx) > 0.001 ? halfW / Math.abs(dx) : Infinity;
  const scaleY = Math.abs(dy) > 0.001 ? halfH / Math.abs(dy) : Infinity;
  const t = Math.min(scaleX, scaleY);

  return { x: cx + dx * t, y: cy + dy * t };
}

export function quadraticPoint(
  start: Point,
  control: Point,
  end: Point,
  t: number
): Point {
  const mt = 1 - t;
  return {
    x: mt * mt * start.x + 2 * mt * t * control.x + t * t * end.x,
    y: mt * mt * start.y + 2 * mt * t * control.y + t * t * end.y,
  };
}

function samplePath(start: Point, end: Point, control: Point | null): Point[] {
  const points: Point[] = [];
  for (let i = 0; i <= CURVE_SAMPLES; i += 1) {
    const t = i / CURVE_SAMPLES;
    points.push(
      control
        ? quadraticPoint(start, control, end, t)
        : {
            x: start.x + (end.x - start.x) * t,
            y: start.y + (end.y - start.y) * t,
          }
    );
  }
  return points;
}

/** Whether a (possibly curved) route passes through any obstacle, ignoring the endpoints' own surroundings. */
export function routeHitsObstacle(
  start: Point,
  end: Point,
  control: Point | null,
  obstacles: Rect[],
  padding: number = OBSTACLE_PADDING
): boolean {
  if (obstacles.length === 0) return false;
  const padded = obstacles.map((o) => inflateRect(o, padding));
  return samplePath(start, end, control).some((p) =>
    padded.some((o) => pointInRect(p, o))
  );
}

/** How many sample points of the route sit inside an obstacle's body (no padding): a measure of how bad a route is. */
function routeIntrusion(
  start: Point,
  end: Point,
  control: Point | null,
  obstacles: Rect[]
): number {
  if (obstacles.length === 0) return 0;
  let count = 0;
  for (const p of samplePath(start, end, control)) {
    if (obstacles.some((o) => pointInRect(p, o))) count += 1;
  }
  return count;
}

export function estimateLabelSize(label: string): { width: number; height: number } {
  // 10px medium text ≈ 5.6px per glyph + 16px horizontal padding.
  return { width: Math.min(220, Math.max(44, label.length * 5.6 + 18)), height: 20 };
}

function labelRectAt(point: Point, size: { width: number; height: number }): Rect {
  return {
    x: point.x - size.width / 2,
    y: point.y - size.height / 2,
    width: size.width,
    height: size.height,
  };
}

/**
 * Picks where to put the label along the route: the midpoint when it is clear, otherwise the nearest spot
 * along the line that does not sit under an unrelated node (or the edge's own endpoints). If nothing is
 * fully clear, the least-overlapping candidate wins; ties keep the candidate closest to the midpoint.
 */
export function chooseLabelPoint(params: {
  start: Point;
  end: Point;
  control: Point | null;
  obstacles: Rect[];
  labelSize: { width: number; height: number };
}): Point {
  const { start, end, control, obstacles, labelSize } = params;
  let best: { point: Point; area: number } | null = null;

  for (const t of LABEL_T_CANDIDATES) {
    const point = control
      ? quadraticPoint(start, control, end, t)
      : {
          x: start.x + (end.x - start.x) * t,
          y: start.y + (end.y - start.y) * t,
        };
    const rect = inflateRect(labelRectAt(point, labelSize), 3);
    let area = 0;
    for (const o of obstacles) area += overlapArea(rect, o);
    if (area === 0) return point;
    if (!best || area < best.area) best = { point, area };
  }
  return (best as { point: Point; area: number }).point;
}

function buildArrow(end: Point, tangent: Point): string {
  const len = Math.hypot(tangent.x, tangent.y) || 1;
  const ux = tangent.x / len;
  const uy = tangent.y / len;
  const size = 6.5;
  const baseX = end.x - ux * size;
  const baseY = end.y - uy * size;
  const perpX = -uy * (size * 0.55);
  const perpY = ux * (size * 0.55);
  return `${end.x},${end.y} ${baseX + perpX},${baseY + perpY} ${baseX - perpX},${baseY - perpY}`;
}

/**
 * Route + label + arrowhead for one edge.
 *
 *  - Parallel edges keep their established fan-out (58px spacing, bent through a shared control point).
 *  - A lone edge is a straight line unless that line would cross an unrelated node; then it is bent the
 *    smallest amount (alternating sides) that clears every obstacle. If no gentle bend clears them, the
 *    straight line is kept rather than inventing a large sweep.
 *  - Labels slide along the route to avoid unrelated nodes.
 */
export function computeEdgeGeometry(input: EdgeGeometryInput): EdgeGeometry {
  const {
    sourceRect,
    targetRect,
    obstacles,
    parallelIndex,
    parallelCount,
    isReversed,
    labelSize,
  } = input;

  const sourceCenter = rectCenter(sourceRect);
  const targetCenter = rectCenter(targetRect);

  const dx = targetCenter.x - sourceCenter.x;
  const dy = targetCenter.y - sourceCenter.y;
  const dist = Math.hypot(dx, dy) || 1;
  const dirSign = isReversed ? -1 : 1;
  const nx = (-dy / dist) * dirSign;
  const ny = (dx / dist) * dirSign;

  const midpoint: Point = {
    x: (sourceCenter.x + targetCenter.x) / 2,
    y: (sourceCenter.y + targetCenter.y) / 2,
  };

  let start: Point;
  let end: Point;
  let control: Point | null = null;
  let detoured = false;

  if (parallelCount > 1) {
    const centeredIndex = parallelIndex - (parallelCount - 1) / 2;
    const offset = centeredIndex * PARALLEL_SPACING;
    control = { x: midpoint.x + nx * offset, y: midpoint.y + ny * offset };
    start = getRectBoundaryPoint(sourceRect, control, 2);
    end = getRectBoundaryPoint(targetRect, control, 4);
  } else {
    start = getRectBoundaryPoint(sourceRect, targetCenter, 2);
    end = getRectBoundaryPoint(targetRect, sourceCenter, 4);

    if (routeHitsObstacle(start, end, null, obstacles)) {
      const maxMagnitude = Math.max(MIN_DETOUR_CAP, dist * MAX_DETOUR_RATIO);
      const candidates: Array<{ control: Point; start: Point; end: Point }> = [];
      for (const magnitude of DETOUR_OFFSETS) {
        if (magnitude > maxMagnitude) break;
        for (const side of [1, -1]) {
          // A quad's peak sits halfway to its control point, hence the ×2.
          const candidateControl: Point = {
            x: midpoint.x + nx * magnitude * side * 2,
            y: midpoint.y + ny * magnitude * side * 2,
          };
          candidates.push({
            control: candidateControl,
            start: getRectBoundaryPoint(sourceRect, candidateControl, 2),
            end: getRectBoundaryPoint(targetRect, candidateControl, 4),
          });
        }
      }

      // Smallest bend that clears every node comfortably, then one that just clears the node bodies.
      let chosen: (typeof candidates)[number] | undefined;
      for (const clearance of DETOUR_CLEARANCES) {
        chosen = candidates.find(
          (c) => !routeHitsObstacle(c.start, c.end, c.control, obstacles, clearance)
        );
        if (chosen) break;
      }

      // Crowded layout: no route is fully clear, so take the one that crosses the fewest node bodies —
      // but only if it is strictly better than staying straight.
      if (!chosen) {
        let bestScore = routeIntrusion(start, end, null, obstacles);
        for (const c of candidates) {
          const score = routeIntrusion(c.start, c.end, c.control, obstacles);
          if (score < bestScore) {
            bestScore = score;
            chosen = c;
          }
        }
      }

      if (chosen) {
        control = chosen.control;
        start = chosen.start;
        end = chosen.end;
        detoured = true;
      }
    }
  }

  const path = control
    ? `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`
    : `M ${start.x} ${start.y} L ${end.x} ${end.y}`;

  // Labels must also stay clear of the edge's own endpoints.
  const label = chooseLabelPoint({
    start,
    end,
    control,
    obstacles: [...obstacles, sourceRect, targetRect],
    labelSize,
  });

  const tangent = control
    ? { x: end.x - control.x, y: end.y - control.y }
    : { x: end.x - start.x, y: end.y - start.y };

  return {
    path,
    start,
    end,
    control,
    label,
    arrowPoints: buildArrow(end, tangent),
    detoured,
  };
}
