import {
  BaseEdge,
  EdgeLabelRenderer,
  getStraightPath,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import type { RelationshipEdgeData } from '../../types/graph';

export function TopicGraphEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
}: EdgeProps<Edge<RelationshipEdgeData>>) {
  const [edgePath, labelX, labelY] = getStraightPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
  });

  const isSelected = data?.isSelected ?? false;
  const isHighlighted = data?.isHighlighted ?? false;
  const isDimmed = data?.isDimmed ?? false;
  const label = data?.label ?? '';

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: isSelected
            ? 'rgba(139, 124, 246, 0.9)'
            : isHighlighted
              ? 'rgba(56, 189, 248, 0.72)'
              : 'rgba(255, 255, 255, 0.16)',
          strokeWidth: isSelected ? 2.2 : isHighlighted ? 1.75 : 1.2,
          opacity: isDimmed && !isSelected ? 0.25 : 1,
          transition: 'stroke 180ms ease, opacity 180ms ease',
        }}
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
            }}
            className={`nodrag nopan pointer-events-auto cursor-pointer absolute rounded-full border px-2 py-0.5 text-[10px] font-medium tracking-tight transition-all duration-200 ${
              isSelected
                ? 'border-[#8B7CF6] bg-[#1E2230] text-[#F2EFE9] ring-1 ring-[#8B7CF6]/40'
                : isHighlighted
                  ? 'border-[#38BDF8]/40 bg-[#151A22] text-[#E0F2FE]'
                  : 'border-white/[0.07] bg-[#12151B]/95 text-[#9CA3AF] hover:border-white/20 hover:text-[#F2EFE9]'
            } ${isDimmed && !isSelected ? 'opacity-25' : 'opacity-100'}`}
          >
            {label}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
