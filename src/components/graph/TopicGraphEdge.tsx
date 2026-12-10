import { useContext, useMemo, useState } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  useInternalNode,
  useNodes,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import type { RelationshipEdgeData } from '../../types/graph';
import {
  computeEdgeGeometry,
  estimateLabelSize,
  type Rect,
} from '../../utils/edgeRouting';
import { getEdgeLabelVisibility } from '../../utils/zoomLabelPolicy';
import { GraphViewContext } from './graphViewContext';

const DEFAULT_NODE_WIDTH = 200;
const DEFAULT_NODE_HEIGHT = 76;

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
  const { zoomBand, hoveredEdgeId } = useContext(GraphViewContext);
  const [isLabelHovered, setIsLabelHovered] = useState(false);
  const [isLabelFocused, setIsLabelFocused] = useState(false);

  // Rectangles of every other visible node, so the route and label can steer around them. `useNodes` only
  // changes when nodes change (not on pan/zoom), and the per-edge geometry below is a handful of cheap
  // checks, so this stays well clear of anything resembling a continuous relayout.
  const allNodes = useNodes();
  const obstacles = useMemo<Rect[]>(
    () =>
      allNodes
        .filter((node) => node.id !== source && node.id !== target && !node.hidden)
        .map((node) => ({
          x: node.position.x,
          y: node.position.y,
          width: node.measured?.width ?? DEFAULT_NODE_WIDTH,
          height: node.measured?.height ?? DEFAULT_NODE_HEIGHT,
        })),
    [allNodes, source, target]
  );

  const sourceRect: Rect = sourceNode
    ? {
        x: sourceNode.internals.positionAbsolute.x,
        y: sourceNode.internals.positionAbsolute.y,
        width: sourceNode.measured.width ?? DEFAULT_NODE_WIDTH,
        height: sourceNode.measured.height ?? DEFAULT_NODE_HEIGHT,
      }
    : {
        x: sourceX - DEFAULT_NODE_WIDTH / 2,
        y: sourceY - DEFAULT_NODE_HEIGHT / 2,
        width: DEFAULT_NODE_WIDTH,
        height: DEFAULT_NODE_HEIGHT,
      };

  const targetRect: Rect = targetNode
    ? {
        x: targetNode.internals.positionAbsolute.x,
        y: targetNode.internals.positionAbsolute.y,
        width: targetNode.measured.width ?? DEFAULT_NODE_WIDTH,
        height: targetNode.measured.height ?? DEFAULT_NODE_HEIGHT,
      }
    : {
        x: targetX - DEFAULT_NODE_WIDTH / 2,
        y: targetY - DEFAULT_NODE_HEIGHT / 2,
        width: DEFAULT_NODE_WIDTH,
        height: DEFAULT_NODE_HEIGHT,
      };

  const isSelected = data?.isSelected ?? false;
  const isHighlighted = data?.isHighlighted ?? false;
  const isDimmed = data?.isDimmed ?? false;
  const isSpoilerHidden = data?.isSpoilerHidden ?? false;
  const label = isSpoilerHidden ? 'Hidden relationship' : (data?.label ?? '');
  const parallelIndex = data?.parallelIndex ?? 0;
  const parallelCount = data?.parallelCount ?? 1;
  const isReversed = data?.isParallelReversed ?? false;

  const geometry = useMemo(
    () =>
      computeEdgeGeometry({
        sourceRect,
        targetRect,
        obstacles,
        parallelIndex,
        parallelCount,
        isReversed,
        labelSize: estimateLabelSize(label),
      }),
    // Rect objects are rebuilt every render; depend on their values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      sourceRect.x,
      sourceRect.y,
      sourceRect.width,
      sourceRect.height,
      targetRect.x,
      targetRect.y,
      targetRect.width,
      targetRect.height,
      obstacles,
      parallelIndex,
      parallelCount,
      isReversed,
      label,
    ]
  );

  const strokeColor = isSelected
    ? 'rgba(139, 124, 246, 0.92)'
    : isHighlighted
      ? 'rgba(56, 189, 248, 0.78)'
      : 'rgba(255, 255, 255, 0.22)';

  const opacity = isDimmed && !isSelected ? 0.45 : 1;

  const visibility = getEdgeLabelVisibility({
    band: zoomBand,
    isSelected,
    isHighlighted,
    isHovered: isLabelHovered || hoveredEdgeId === id,
    isFocused: isLabelFocused,
    isPlaceholder: Boolean(data?.isSpoilerHidden),
  });

  return (
    <>
      <BaseEdge
        id={id}
        path={geometry.path}
        style={{
          stroke: strokeColor,
          strokeWidth: isSelected ? 2.2 : isHighlighted ? 1.75 : 1.25,
          opacity,
          transition: 'stroke 180ms ease, opacity 180ms ease',
        }}
      />
      <polygon
        points={geometry.arrowPoints}
        fill={strokeColor}
        style={{ opacity, transition: 'fill 180ms ease, opacity 180ms ease' }}
        className="pointer-events-none"
      />
      {label && (
        <EdgeLabelRenderer>
          <button
            type="button"
            data-label-visibility={visibility}
            aria-label={data?.accessibleLabel ?? `Inspect relationship: ${label}`}
            onClick={(e) => {
              e.stopPropagation();
              data?.onSelect?.(id);
            }}
            onMouseEnter={() => setIsLabelHovered(true)}
            onMouseLeave={() => setIsLabelHovered(false)}
            onFocus={() => setIsLabelFocused(true)}
            onBlur={() => setIsLabelFocused(false)}
            style={{
              transform: `translate(-50%, -50%) translate(${geometry.label.x}px, ${geometry.label.y}px)`,
              // A hidden label must not carry an inline opacity, or it could never be revealed by focus.
              ...(visibility === 'hidden'
                ? {}
                : {
                    // The label being pointed at or tabbed to must always be fully readable, even on a dimmed edge.
                    opacity:
                      isLabelFocused || isLabelHovered
                        ? 1
                        : visibility === 'muted'
                          ? opacity * 0.7
                          : opacity,
                  }),
            }}
            className={`nodrag nopan absolute cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-medium tracking-tight transition-all duration-200 ${
              visibility === 'hidden'
                ? 'pointer-events-none opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100'
                : 'pointer-events-auto'
            } ${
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
