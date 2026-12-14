import { memo, useContext } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import {
  Check,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { TopicNodeData } from '../../types/graph';
import { GraphViewContext } from './graphViewContext';

function getCategoryAccent(
  category: string,
  mode: TopicNodeData['mode']
): string {
  if (mode === 'fictional') return 'bg-[#8B7CF6]';
  if (mode === 'real-world') return 'bg-[#38BDF8]';
  const lower = category.toLowerCase();
  if (lower.includes('phenomenon') || lower.includes('geography')) {
    return 'bg-[#38BDF8]';
  }
  if (lower.includes('theory') || lower.includes('lore')) {
    return 'bg-[#8B7CF6]';
  }
  return 'bg-[#9CA3AF]';
}

export const TopicGraphNode = memo(function TopicGraphNode({
  data,
}: NodeProps<Node<TopicNodeData>>) {
  const {
    id,
    title,
    category,
    mode,
    isCentral,
    isSelected,
    isHighlighted,
    isDimmed,
    canExpand,
    isExpanded,
    isVisited = false,
    expansionStatus = isExpanded ? 'expanded' : 'unexpanded',
    isNewlyAdded = false,
    isSpoilerHidden = false,
    isReviewedSafe = false,
    onExpand,
  } = data;

  const { zoomBand } = useContext(GraphViewContext);
  const isOverview = zoomBand === 'low';
  const isCloseUp = zoomBand === 'high';

  const normalizedCategory = category.trim();
  const isRawIdOrUnknown =
    normalizedCategory.length === 0 ||
    normalizedCategory.toLowerCase() === 'unknown' ||
    /^[QP]\d+$/i.test(normalizedCategory);

  const displayCategory = isSpoilerHidden
    ? 'Hidden'
    : isRawIdOrUnknown
      ? 'Topic'
      : normalizedCategory;
  const displayTitle = isSpoilerHidden ? 'Spoiler hidden' : title;

  const baseBorder = isCentral
    ? 'border-2 border-[#8B7CF6]/90 bg-[#1A1F2E] shadow-lg shadow-[#8B7CF6]/10'
    : 'border border-white/[0.14] bg-[#15181E] shadow-md';

  const stateClasses = isSelected
    ? isCentral
      ? 'border-2 border-[#A78BFA] ring-2 ring-[#8B7CF6]/65 bg-[#1F2436] shadow-lg shadow-[#8B7CF6]/15'
      : 'border border-[#A78BFA] ring-2 ring-[#8B7CF6]/65 bg-[#1B202C] shadow-md'
    : isHighlighted
      ? isCentral
        ? 'border-2 border-[#38BDF8]/75 bg-[#191E2C] shadow-lg'
        : 'border border-[#38BDF8]/65 bg-[#191E28] shadow-md'
      : baseBorder;

  const isClickableExpand =
    expansionStatus === 'unexpanded' || expansionStatus === 'failed';
  const showHeaderRow = !isOverview || isCentral || isSelected;
  const showExpandControl =
    canExpand && !isSpoilerHidden && (!isOverview || isSelected);

  return (
    <div
      data-node-role={isCentral ? 'root' : isSelected ? 'selected' : isVisited ? 'visited' : 'topic'}
      data-zoom-band={zoomBand}
      className={`group relative rounded-2xl px-4 py-3 transition-colors duration-150 ${
        isCentral ? 'w-[244px] min-h-[92px]' : 'w-[200px] min-h-[76px]'
      } ${stateClasses} ${isDimmed ? 'opacity-65' : 'opacity-100'} ${
        isNewlyAdded ? 'motion-safe:animate-[fadeIn_220ms_ease-out]' : ''
      }`}
    >
      {/* Hidden handles for clean radial connections */}
      <Handle
        type="target"
        position={Position.Top}
        isConnectable={false}
        className="!h-1 !w-1 !border-0 !bg-transparent !opacity-0"
      />
      <Handle
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        className="!h-1 !w-1 !border-0 !bg-transparent !opacity-0"
      />

      {showHeaderRow && (
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {(!isOverview || isSelected) && (
              <>
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    isCentral ? 'bg-[#8B7CF6]' : getCategoryAccent(category, mode)
                  }`}
                />
                <span className="truncate text-[10px] font-medium uppercase tracking-wider text-[#A1A6B3]">
                  {displayCategory}
                </span>
              </>
            )}
            {isCentral && !isSpoilerHidden && (
              <span className="shrink-0 rounded-full bg-[#8B7CF6]/25 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[#D8D1FF]">
                Start
              </span>
            )}
            {!isCentral && !isOverview && isVisited && !isSpoilerHidden && (
              <span className="shrink-0 rounded-full border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-1.5 py-0.5 text-[9px] font-medium text-[#7DD3FC]">
                Visited
              </span>
            )}
            {isCloseUp && isReviewedSafe && !isSpoilerHidden && (
              <span
                title="Reviewed spoiler-safe"
                className="inline-flex shrink-0 items-center text-emerald-300/80"
              >
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                <span className="sr-only">Reviewed spoiler-safe</span>
              </span>
            )}
          </div>

          {showExpandControl && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (isClickableExpand && onExpand) {
                onExpand(id);
              }
            }}
            disabled={!isClickableExpand}
            title={
              expansionStatus === 'loading'
                ? 'Loading connections...'
                : expansionStatus === 'expanded'
                  ? 'Connections expanded'
                  : expansionStatus === 'exhausted'
                    ? 'No further connections available'
                    : expansionStatus === 'failed'
                      ? 'Expansion failed — tap to retry'
                      : 'Expand connections'
            }
            aria-label={
              expansionStatus === 'loading'
                ? `Loading ${title} connections`
                : expansionStatus === 'expanded'
                  ? `${title} expanded`
                  : expansionStatus === 'exhausted'
                    ? `${title} has no further connections`
                    : expansionStatus === 'failed'
                      ? `Retry expanding ${title}`
                      : `Expand ${title}`
            }
            className={`nodrag nopan -mr-1.5 -mt-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border text-[10px] transition-colors lg:m-0 lg:h-6 lg:w-6 lg:rounded-md ${
              expansionStatus === 'expanded'
                ? 'cursor-default border-[#38BDF8]/30 bg-[#38BDF8]/10 text-[#7DD3FC]'
                : expansionStatus === 'loading'
                  ? 'cursor-wait border-[#8B7CF6]/40 bg-[#8B7CF6]/15 text-[#A89CF8]'
                  : expansionStatus === 'exhausted'
                    ? 'cursor-default border-white/[0.06] bg-white/[0.03] text-[#6B7280]'
                    : expansionStatus === 'failed'
                      ? 'cursor-pointer border-amber-400/40 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20'
                      : 'cursor-pointer border-white/10 bg-[#1E232D] text-[#9CA3AF] hover:border-[#8B7CF6]/50 hover:text-[#F2EFE9]'
            }`}
          >
            {expansionStatus === 'loading' && (
              <Loader2 className="h-3 w-3 animate-spin" />
            )}
            {expansionStatus === 'expanded' && <Check className="h-3 w-3" />}
            {expansionStatus === 'exhausted' && <Minus className="h-3 w-3" />}
            {expansionStatus === 'failed' && <RefreshCw className="h-3 w-3" />}
            {expansionStatus === 'unexpanded' && <Plus className="h-3 w-3" />}
          </button>
        )}
        </div>
      )}

      <p
        className={`${showHeaderRow ? 'mt-1.5' : ''} leading-snug ${
          isSpoilerHidden ? 'italic text-[#999BA5]' : 'text-[#F0EFEA]'
        } ${
          isCentral
            ? 'font-editorial text-[21px] font-normal tracking-tight'
            : 'text-[14px] font-medium'
        }`}
      >
        {displayTitle}
      </p>
    </div>
  );
});
