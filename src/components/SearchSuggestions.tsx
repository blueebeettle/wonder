import {
  AlertCircle,
  ArrowUpRight,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { describeKnowledgeFreshness } from '../services/knowledge/knowledgeFreshness';
import {
  DEFAULT_SPOILER_POLICY,
  shouldHideSpoiler,
} from '../services/knowledge/spoilerPolicy';
import { validateWikimediaImageUrl } from '../services/knowledge/urlPolicy';
import type { KnowledgeSearchResult, SpoilerPolicy } from '../types/knowledge';

interface SearchSuggestionsProps {
  query: string;
  results: KnowledgeSearchResult[];
  isLoading: boolean;
  error: string | null;
  activeIndex: number;
  spoilerPolicy?: SpoilerPolicy;
  isFictionalMode?: boolean;
  onSelect: (result: KnowledgeSearchResult) => void;
  onRetry: () => void;
}

export function SearchSuggestions({
  query,
  results,
  isLoading,
  error,
  activeIndex,
  spoilerPolicy = DEFAULT_SPOILER_POLICY,
  isFictionalMode = false,
  onSelect,
  onRetry,
}: SearchSuggestionsProps) {
  // Suggestions from an expired saved copy (Wikipedia could not be reached) say so; live and fresh ones do not.
  const staleNotice = describeKnowledgeFreshness(
    results.find((result) => result.delivery?.origin === 'stale-cache')
      ?.delivery,
    { source: 'Wikipedia' }
  );
  return (
    <div
      id="search-suggestions-listbox"
      role="listbox"
      aria-label="Search suggestions"
      className="absolute left-0 right-0 top-full z-30 mt-2 overflow-hidden rounded-2xl border border-white/[0.1] bg-[#15181E] text-left shadow-[0_16px_40px_rgba(0,0,0,0.5)]"
    >
      {isLoading && (
        <div className="flex items-center gap-2.5 px-4 py-3.5 text-xs text-[#9CA3AF]">
          <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]" />
          <span>Searching Wikipedia for “{query.trim()}”…</span>
        </div>
      )}

      {!isLoading && error && (
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 text-xs">
          <div className="flex items-center gap-2 text-[#F2EFE9]">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
            <span className="text-[#9CA3AF]">{error}</span>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-[#1A1E26] px-2.5 py-1 text-xs font-medium text-[#F2EFE9] hover:border-[#38BDF8]/40"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        </div>
      )}

      {!isLoading && !error && results.length === 0 && (
        <div className="px-4 py-4 text-xs text-[#9CA3AF]">
          No Wikipedia results found for “{query.trim()}”. Try a different term
          or browse the curated discoveries below.
        </div>
      )}

      {!isLoading && !error && results.length > 0 && (
        <ul className="divide-y divide-white/[0.05]">
          {results.map((result, index) => {
            const isActive = index === activeIndex;
            const isFictionalContext =
              isFictionalMode && result.provider !== 'local-curated';
            const isProtected = shouldHideSpoiler({
              spoilerStatus: result.spoilerStatus,
              policy: spoilerPolicy,
              isFictionalContext,
            });
            const hideTitle =
              isProtected &&
              (result.spoilerStatus === 'contains-spoilers' ||
                result.spoilerStatus === 'explicitly-marked');
            const isReviewedSafe =
              isFictionalContext && result.spoilerStatus === 'reviewed-safe';
            // Cautious mode only trusts reviewed text: an image attached to a reviewed entry was not reviewed.
            const showThumbnail =
              Boolean(result.thumbnail) &&
              !(isReviewedSafe && spoilerPolicy === 'cautious');
            const displayTitle = hideTitle ? 'Spoiler hidden' : result.title;
            const accessibleLabel = hideTitle
              ? 'Protected spoiler topic'
              : isProtected
                ? `${result.title} — preview hidden by ${spoilerPolicy} spoiler policy`
                : isReviewedSafe
                  ? `${result.title} — reviewed spoiler-safe`
                  : result.title;
            return (
              <li
                key={result.id}
                id={`search-suggestion-${index}`}
                role="option"
                aria-selected={isActive}
                aria-label={accessibleLabel}
              >
                <button
                  type="button"
                  aria-label={accessibleLabel}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onSelect(result)}
                  className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
                    isActive
                      ? 'bg-[#1E232D] text-[#F2EFE9]'
                      : 'hover:bg-[#1A1E26]'
                  }`}
                >
                  {isProtected ? (
                    <div
                      aria-hidden="true"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-400/25 bg-amber-400/10 text-amber-300"
                    >
                      <ShieldAlert className="h-4 w-4" />
                    </div>
                  ) : showThumbnail &&
                    result.thumbnail &&
                    validateWikimediaImageUrl(result.thumbnail.url) ? (
                    <img
                      src={validateWikimediaImageUrl(result.thumbnail.url)}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="h-9 w-9 shrink-0 rounded-lg border border-white/[0.08] object-cover"
                    />
                  ) : (
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#1A1E26] text-xs font-medium text-[#6B7280]">
                      W
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`truncate text-sm font-medium ${
                          hideTitle ? 'italic text-[#999BA5]' : 'text-[#F2EFE9]'
                        }`}
                      >
                        {displayTitle}
                      </span>
                      {result.provider === 'local-curated' && (
                        <span className="shrink-0 rounded-full border border-[#8B7CF6]/35 bg-[#8B7CF6]/12 px-2 py-0.5 text-[10px] font-medium text-[#A89CF8]">
                          Curated
                        </span>
                      )}
                      {result.provider === 'lore-pack' && (
                        <span className="shrink-0 rounded-full border border-[#38BDF8]/35 bg-[#38BDF8]/12 px-2 py-0.5 text-[10px] font-medium text-[#7DD3FC]">
                          Lore Pack
                        </span>
                      )}
                      {isReviewedSafe && (
                        <span
                          title="Reviewed spoiler-safe"
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300"
                        >
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          Reviewed safe
                        </span>
                      )}
                      {result.isDisambiguation && !hideTitle && (
                        <span className="shrink-0 rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                          Disambiguation
                        </span>
                      )}
                    </div>
                    {isProtected ? (
                      <p className="mt-0.5 truncate text-xs italic text-[#999BA5]">
                        {hideTitle
                          ? `Topic hidden by ${spoilerPolicy} spoiler policy`
                          : `Preview hidden by ${spoilerPolicy} spoiler policy`}
                      </p>
                    ) : (
                      result.description && (
                        <p className="mt-0.5 truncate text-xs text-[#999BA5]">
                          {result.description}
                        </p>
                      )
                    )}
                  </div>

                  <ArrowUpRight className="h-4 w-4 shrink-0 text-[#6B7280]" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {!isLoading && !error && staleNotice.kind === 'stale' && (
        <p
          data-knowledge-freshness="stale"
          className="border-t border-white/[0.05] px-4 py-2 text-[11px] leading-relaxed text-amber-300/90"
        >
          {staleNotice.text}
        </p>
      )}
    </div>
  );
}
