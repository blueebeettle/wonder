/**
 * Pieces of a topic's detail that the Graph's info panel and the Journey view both show. One implementation each,
 * so a loading state, an expansion state or an image credit reads the same in either view.
 */
import { Check, Loader2, Plus, RefreshCw } from 'lucide-react';
import type { LazyNodeDetailsState } from '../../types/explore';
import type { NodeExpansionStatus } from '../../types/graph';
import type { KnowledgeTopic } from '../../types/knowledge';
import {
  validateExternalReferenceUrl,
  validateWikimediaImageUrl,
} from '../../services/knowledge/urlPolicy';

/** A licensed Wikimedia thumbnail with its credit. Only images whose licence was verified ever reach here. */
export function TopicThumbnail({
  thumbnail,
  alt,
  imageClassName = 'max-h-44',
}: {
  thumbnail: NonNullable<KnowledgeTopic['thumbnail']>;
  alt: string;
  imageClassName?: string;
}) {
  const safeImageUrl = validateWikimediaImageUrl(thumbnail.url);
  if (!safeImageUrl) return null;
  const safeLicenseUrl = validateExternalReferenceUrl(thumbnail.licenseUrl);
  return (
    <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0F1115]">
      <img
        src={safeImageUrl}
        alt={alt}
        referrerPolicy="no-referrer"
        className={`${imageClassName} w-full object-cover`}
      />
      {thumbnail.licenseShortName && (
        <div className="border-t border-white/[0.06] bg-[#15181E] px-3 py-1.5 text-[10px] text-[#9CA3AF]">
          Image license:{' '}
          {safeLicenseUrl ? (
            <a
              href={safeLicenseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#7DD3FC] hover:underline"
            >
              {thumbnail.licenseShortName}
            </a>
          ) : (
            thumbnail.licenseShortName
          )}
        </div>
      )}
    </div>
  );
}

/** Loading / unresolved / error status for a connected node's lazily fetched details. */
export function LazyDetailsStatus({
  details,
  onRetry,
}: {
  details: LazyNodeDetailsState;
  onRetry?: (nodeId: string) => void;
}) {
  return (
    <>
      {details.status === 'loading' && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-[#181C24] px-3 py-2 text-xs text-[#9CA3AF]"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38BDF8]" />
          <span>Loading summary from Wikipedia & Wikidata…</span>
        </div>
      )}
      {details.status === 'wikidata-only' && (
        <p className="rounded-xl border border-white/[0.07] bg-[#181C24] px-3 py-2 text-[11px] text-[#9CA3AF]">
          Wikidata-only entity — no English Wikipedia article is linked.
        </p>
      )}
      {details.status === 'disambiguation' && (
        <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-[11px] text-amber-200">
          {details.note ??
            'Matches a Wikipedia disambiguation page — canonical identity is unresolved.'}
        </p>
      )}
      {details.status === 'unresolved' && (
        <p className="rounded-xl border border-white/[0.07] bg-[#181C24] px-3 py-2 text-[11px] text-[#9CA3AF]">
          {details.note ??
            'No linked Wikipedia or Wikidata entry was found for this node.'}
        </p>
      )}
      {details.status === 'error' && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
          <span>{details.error ?? 'Failed to load details.'}</span>
          {onRetry && (
            <button
              type="button"
              onClick={() => onRetry(details.nodeId)}
              className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md border border-white/10 bg-[#1A1E26] px-3 text-[11px] text-[#F2EFE9] md:min-h-0 md:px-2 md:py-1"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** The "Expand Connections" control with every expansion state (idle, loading, done, exhausted, failed, limit). */
export function ExpandConnectionsControl({
  nodeId,
  status,
  graphLimitReached,
  error,
  note,
  onExpand,
  compact = false,
}: {
  nodeId: string;
  status: NodeExpansionStatus;
  graphLimitReached: boolean;
  error?: string | null;
  /** Shown for an expanded node whose Wikidata connections were incomplete (a partial result). */
  note?: string | null;
  onExpand: (nodeId: string) => void;
  compact?: boolean;
}) {
  return (
    <div className={compact ? '' : 'space-y-1.5'}>
      <button
        type="button"
        disabled={
          status === 'loading' ||
          status === 'expanded' ||
          status === 'exhausted' ||
          graphLimitReached
        }
        onClick={() => onExpand(nodeId)}
        className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border text-xs font-medium transition-colors md:min-h-0 ${
          compact ? 'px-3 py-1.5' : 'w-full gap-2 px-4 py-2'
        } ${
          status === 'expanded'
            ? 'cursor-default border-[#38BDF8]/25 bg-[#38BDF8]/10 text-[#7DD3FC]'
            : status === 'loading'
              ? 'cursor-wait border-[#8B7CF6]/40 bg-[#8B7CF6]/15 text-[#A89CF8]'
              : status === 'exhausted' || graphLimitReached
                ? 'cursor-default border-white/[0.07] bg-white/[0.03] text-[#6B7280]'
                : status === 'failed'
                  ? 'border-amber-400/40 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20'
                  : 'border-[#8B7CF6]/45 bg-[#8B7CF6]/15 text-[#F2EFE9] hover:bg-[#8B7CF6]/25'
        }`}
      >
        {status === 'loading' && (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {compact ? 'Expanding…' : 'Expanding Connections…'}
          </>
        )}
        {status === 'expanded' && (
          <>
            <Check className="h-3.5 w-3.5" />
            {compact ? 'Expanded' : 'Connections Expanded'}
          </>
        )}
        {status === 'exhausted' && (
          <span>
            {compact ? 'No More' : 'No Further Connections Available'}
          </span>
        )}
        {status === 'failed' && (
          <>
            <RefreshCw className="h-3.5 w-3.5" />
            {compact ? 'Retry' : 'Retry Expansion'}
          </>
        )}
        {status === 'unexpanded' && (
          <>
            <Plus className="h-3.5 w-3.5" />
            {graphLimitReached
              ? compact
                ? 'Limit'
                : 'Graph Node Limit Reached'
              : compact
                ? 'Expand'
                : 'Expand Connections'}
          </>
        )}
      </button>

      {!compact && status === 'failed' && error && (
        <p className="text-[11px] text-amber-300/90">{error}</p>
      )}
      {!compact && status === 'expanded' && note && (
        <p data-expansion-note="partial" className="text-[11px] text-amber-300/90">
          {note}
        </p>
      )}
    </div>
  );
}
