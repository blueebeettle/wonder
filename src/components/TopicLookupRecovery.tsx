import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Pencil,
  RefreshCw,
  Search,
  WifiOff,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  isTemporaryLookupFailure,
  type TopicLookupFailure,
  type TopicLookupFailureKind,
} from '../services/knowledge/topicLookup';
import { shouldHideSpoiler } from '../services/knowledge/spoilerPolicy';
import type { Topic } from '../types/discovery';
import type { KnowledgeSearchResult, SpoilerPolicy } from '../types/knowledge';

const HEADINGS: Record<TopicLookupFailureKind, string> = {
  'no-match': 'No match found',
  suggestions: 'No exact match',
  disambiguation: 'Which did you mean?',
  offline: 'Wikipedia can’t be reached',
  timeout: 'Wikipedia timed out',
  'rate-limited': 'Wikipedia is busy',
  'upstream-error': 'Wikipedia is unavailable',
};

interface TopicLookupRecoveryProps {
  failure: TopicLookupFailure;
  /** Curated offline topics that are relevant to the query (see `findCuratedAlternatives`). */
  curatedAlternatives: Topic[];
  curatedAreRelevant: boolean;
  spoilerPolicy: SpoilerPolicy;
  isFictionalMode: boolean;
  onSubmitSearch: (query: string) => void;
  onSelectSuggestion: (result: KnowledgeSearchResult) => void;
  onSelectCurated: (topicId: string) => void;
  onRetry: () => void;
}

/**
 * Recovery screen for a lookup that produced no topic. The query stays editable, "Edit search" is the
 * primary action when the problem is the query itself, and Retry is only offered (and only primary) when the
 * failure was temporary — retrying a confirmed no-match would be misleading. Mount it with a `key` derived from
 * the failure so the editable text resets to the new query.
 */
export function TopicLookupRecovery({
  failure,
  curatedAlternatives,
  curatedAreRelevant,
  spoilerPolicy,
  isFictionalMode,
  onSubmitSearch,
  onSelectSuggestion,
  onSelectCurated,
  onRetry,
}: TopicLookupRecoveryProps) {
  const isTemporary = isTemporaryLookupFailure(failure.kind);
  const [draft, setDraft] = useState(failure.query);
  const inputRef = useRef<HTMLInputElement>(null);

  // When the query is the problem, put the cursor where the fix happens.
  useEffect(() => {
    if (!isTemporary) inputRef.current?.focus();
  }, [isTemporary]);

  const focusEditor = () => {
    inputRef.current?.focus();
    inputRef.current?.select();
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next = draft.trim();
    if (next) onSubmitSearch(next);
  };

  const editButton = (
    <button
      type="button"
      onClick={focusEditor}
      className={
        isTemporary
          ? 'inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#1A1E26] px-4 py-2 text-xs font-medium text-[#F2EFE9] hover:bg-[#212631]'
          : 'inline-flex items-center gap-1.5 rounded-xl bg-[#8B7CF6] px-4 py-2 text-xs font-medium text-[#0F1115] hover:bg-[#9D90F8]'
      }
    >
      <Pencil className="h-3.5 w-3.5" />
      Edit search
    </button>
  );

  const retryButton = (
    <button
      type="button"
      onClick={onRetry}
      className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B7CF6] px-4 py-2 text-xs font-medium text-[#0F1115] hover:bg-[#9D90F8]"
    >
      <RefreshCw className="h-3.5 w-3.5" />
      Retry
    </button>
  );

  return (
    <div
      data-lookup-kind={failure.kind}
      className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#15181E] p-6 text-left shadow-xl"
    >
      <div className="flex items-center gap-2.5">
        {failure.kind === 'offline' ? (
          <WifiOff className="h-5 w-5 shrink-0 text-amber-400" />
        ) : (
          <AlertCircle
            className={`h-5 w-5 shrink-0 ${isTemporary ? 'text-amber-400' : 'text-[#8B7CF6]'}`}
          />
        )}
        <h1 className="font-editorial text-2xl font-normal text-[#F2EFE9]">
          {HEADINGS[failure.kind]}
        </h1>
      </div>
      <p role="status" className="mt-2 text-sm text-[#9CA3AF]">
        {failure.message}
      </p>
      {isTemporary && (
        <p
          data-recovery-note="saved-copy"
          className="mt-1.5 text-xs leading-relaxed text-[#6B7280]"
        >
          No saved copy of this topic was available on this device. Topics
          you’ve opened before may still open from a saved copy.
        </p>
      )}

      <form role="search" onSubmit={handleSubmit} className="mt-4">
        <label htmlFor="lookup-edit-search" className="sr-only">
          Edit your search
        </label>
        <div className="flex items-center gap-2 rounded-xl border border-white/[0.1] bg-[#0F1115] px-3 py-2 focus-within:border-[#8B7CF6]/60">
          <Search className="h-4 w-4 shrink-0 text-[#6B7280]" />
          <input
            id="lookup-edit-search"
            ref={inputRef}
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-sm text-[#F2EFE9] outline-none placeholder:text-[#6B7280]"
            placeholder="Search for a topic"
          />
          <button
            type="submit"
            disabled={draft.trim().length === 0}
            className="shrink-0 rounded-lg border border-white/10 bg-[#1A1E26] px-2.5 py-1 text-xs font-medium text-[#F2EFE9] hover:border-[#8B7CF6]/40 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Search
          </button>
        </div>
      </form>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        {isTemporary ? (
          <>
            {retryButton}
            {editButton}
          </>
        ) : (
          editButton
        )}
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#1A1E26] px-4 py-2 text-xs font-medium text-[#F2EFE9] hover:bg-[#212631]"
        >
          Back to Home
        </Link>
      </div>

      {failure.suggestions.length > 0 && (
        <section aria-label="Related topics" className="mt-6 border-t border-white/[0.07] pt-4">
          <p className="text-[11px] uppercase tracking-wider text-[#6B7280]">
            {failure.kind === 'disambiguation' ? 'Choose a topic' : 'Did you mean'}
          </p>
          <ul className="mt-2 space-y-1">
            {failure.suggestions.map((result) => {
              const isProtected = shouldHideSpoiler({
                spoilerStatus: result.spoilerStatus,
                policy: spoilerPolicy,
                isFictionalContext:
                  isFictionalMode && result.provider !== 'local-curated',
              });
              const hideTitle =
                isProtected &&
                (result.spoilerStatus === 'contains-spoilers' ||
                  result.spoilerStatus === 'explicitly-marked');
              return (
                <li key={result.id}>
                  <button
                    type="button"
                    onClick={() => onSelectSuggestion(result)}
                    aria-label={
                      hideTitle ? 'Protected spoiler topic' : result.title
                    }
                    className="flex w-full items-center gap-2 rounded-lg border border-white/[0.06] bg-[#1A1E26] px-3 py-2 text-left hover:border-[#8B7CF6]/40"
                  >
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate text-sm font-medium ${hideTitle ? 'italic text-[#999BA5]' : 'text-[#F2EFE9]'}`}
                      >
                        {hideTitle ? 'Spoiler hidden' : result.title}
                      </span>
                      {!isProtected && result.description && (
                        <span className="block truncate text-xs text-[#999BA5]">
                          {result.description}
                        </span>
                      )}
                    </span>
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-[#6B7280]" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {curatedAlternatives.length > 0 && (
        <section
          aria-label="Curated offline topics"
          className="mt-6 border-t border-white/[0.07] pt-4"
        >
          <p className="text-[11px] uppercase tracking-wider text-[#6B7280]">
            {curatedAreRelevant ? 'Related curated topics' : 'Curated offline topics'}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {curatedAlternatives.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectCurated(t.id)}
                className="rounded-lg border border-white/[0.08] bg-[#1A1E26] px-2.5 py-1 text-xs text-[#9CA3AF] hover:border-[#8B7CF6]/40 hover:text-[#F2EFE9]"
              >
                {t.title}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
