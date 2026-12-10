import {
  BaseEdge,
  EdgeLabelRenderer,
  useInternalNode,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import type { RelationshipEdgeData } from '../../types/graph';

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Computes the intersection point of a ray from `fromCenter` toward `toPoint`
 * with the boundary of `box`, plus a small outward inset so arrowheads sit cleanly.
 */
function getRectBoundaryPoint(
  box: Rect,
  toward: { x: number; y: number },
  inset: number = 0
): { x: number; y: number } {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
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

  return {
    x: cx + dx * t,
    y: cy + dy * t,
  };
}

export function TopicGraphEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
}: EdgeProps<Edge<RelationshipEdgeData>>) {
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);

  const sourceRect: Rect = sourceNode
    ? {
        x: sourceNode.internals.positionAbsolute.x,
        y: sourceNode.internals.positionAbsolute.y,
        width: sourceNode.measured.width ?? 200,
        height: sourceNode.measured.height ?? 76,
      }
    : { x: sourceX - 100, y: sourceY - 38, width: 200, height: 76 };

  const targetRect: Rect = targetNode
    ? {
        x: targetNode.internals.positionAbsolute.x,
        y: targetNode.internals.positionAbsolute.y,
        width: targetNode.measured.width ?? 200,
        height: targetNode.measured.height ?? 76,
      }
    : { x: targetX - 100, y: targetY - 38, width: 200, height: 76 };

  const sourceCenter = {
    x: sourceRect.x + sourceRect.width / 2,
    y: sourceRect.y + sourceRect.height / 2,
  };
  const targetCenter = {
    x: targetRect.x + targetRect.width / 2,
    y: targetRect.y + targetRect.height / 2,
  };

  const parallelIndex = data?.parallelIndex ?? 0;
  const parallelCount = data?.parallelCount ?? 1;
  const isReversed = data?.isParallelReversed ?? false;

  // Compute perpendicular offset for parallel edges between the same two nodes
  const dx = targetCenter.x - sourceCenter.x;
  const dy = targetCenter.y - sourceCenter.y;
  const dist = Math.hypot(dx, dy) || 1;
  const dirSign = isReversed ? -1 : 1;
  const nx = (-dy / dist) * dirSign;
  const ny = (dx / dist) * dirSign;

  const centeredIndex = parallelIndex - (parallelCount - 1) / 2;
  const curveOffset = parallelCount > 1 ? centeredIndex * 58 : 0;

  const midX = (sourceCenter.x + targetCenter.x) / 2 + nx * curveOffset;
  const midY = (sourceCenter.y + targetCenter.y) / 2 + ny * curveOffset;

  const aimFromSource =
    parallelCount > 1 ? { x: midX, y: midY } : targetCenter;
  const aimFromTarget =
    parallelCount > 1 ? { x: midX, y: midY } : sourceCenter;

  const startPt = getRectBoundaryPoint(sourceRect, aimFromSource, 2);
  const endPt = getRectBoundaryPoint(targetRect, aimFromTarget, 4);

  const edgePath =
    parallelCount > 1
      ? `M ${startPt.x} ${startPt.y} Q ${midX} ${midY} ${endPt.x} ${endPt.y}`
      : `M ${startPt.x} ${startPt.y} L ${endPt.x} ${endPt.y}`;

  // Quadratic bezier midpoint at t=0.5
  const labelX =
    parallelCount > 1
      ? 0.25 * startPt.x + 0.5 * midX + 0.25 * endPt.x
      : (startPt.x + endPt.x) / 2;
  const labelY =
    parallelCount > 1
      ? 0.25 * startPt.y + 0.5 * midY + 0.25 * endPt.y
      : (startPt.y + endPt.y) / 2;

  // Compute directional arrowhead oriented along incoming tangent at endPt
  const tangentX = parallelCount > 1 ? endPt.x - midX : endPt.x - startPt.x;
  const tangentY = parallelCount > 1 ? endPt.y - midY : endPt.y - startPt.y;
  const tangentLen = Math.hypot(tangentX, tangentY) || 1;
  const ux = tangentX / tangentLen;
  const uy = tangentY / tangentLen;
  const arrowSize = 6.5;
  const arrowBaseX = endPt.x - ux * arrowSize;
  const arrowBaseY = endPt.y - uy * arrowSize;
  const perpX = -uy * (arrowSize * 0.55);
  const perpY = ux * (arrowSize * 0.55);
  const arrowPoints = `${endPt.x},${endPt.y} ${arrowBaseX + perpX},${arrowBaseY + perpY} ${arrowBaseX - perpX},${arrowBaseY - perpY}`;

  const isSelected = data?.isSelected ?? false;
  const isHighlighted = data?.isHighlighted ?? false;
  const isDimmed = data?.isDimmed ?? false;
  const isSpoilerHidden = data?.isSpoilerHidden ?? false;
  const label = isSpoilerHidden ? 'Hidden relationship' : (data?.label ?? '');

  const strokeColor = isSelected
    ? 'rgba(139, 124, 246, 0.92)'
    : isHighlighted
      ? 'rgba(56, 189, 248, 0.78)'
      : 'rgba(255, 255, 255, 0.22)';

  const opacity = isDimmed && !isSelected ? 0.45 : 1;

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: strokeColor,
          strokeWidth: isSelected ? 2.2 : isHighlighted ? 1.75 : 1.25,
          opacity,
          transition: 'stroke 180ms ease, opacity 180ms ease',
        }}
      />
      <polygon
        points={arrowPoints}
        fill={strokeColor}
        style={{ opacity, transition: 'fill 180ms ease, opacity 180ms ease' }}
        className="pointer-events-none"
      />
      {label && (
        <EdgeLabelRenderer>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              data?.onSelect?.(id);
            }}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              opacity,
            }}
            className={`nodrag nopan pointer-events-auto cursor-pointer absolute rounded-full border px-2 py-0.5 text-[10px] font-medium tracking-tight transition-all duration-200 ${
              isSelected
                ? 'border-[#8B7CF6] bg-[#1E2230] text-[#F2EFE9] ring-1 ring-[#8B7CF6]/40'
                : isHighlighted
                  ? 'border-[#38BDF8]/45 bg-[#151A22] text-[#E0F2FE]'
                  : 'border-white/[0.08] bg-[#12151B]/95 text-[#9CA3AF] hover:border-white/25 hover:text-[#F2EFE9]'
            }`}
          >
            {label}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
