import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Compass,
  Globe,
  History,
  Search,
  Shuffle,
  Sparkles,
  X,
} from 'lucide-react';
import { SearchSuggestions } from '../components/SearchSuggestions';
import { TopicCard } from '../components/TopicCard';
import {
  INITIAL_RECENT_EXPLORATIONS,
  SAMPLE_TOPICS,
} from '../data/topics';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { KnowledgeProviderError } from '../services/knowledge/KnowledgeProvider';
import { localLoreProvider } from '../services/knowledge/localLoreProvider';
import { DEFAULT_SPOILER_POLICY } from '../services/knowledge/spoilerPolicy';
import { wikipediaProvider } from '../services/knowledge/wikipediaProvider';
import type {
  DiscoveryMode,
  RecentExploration,
  Topic,
} from '../types/discovery';
import type { KnowledgeSearchResult, SpoilerPolicy } from '../types/knowledge';

export function HomePage() {
  const navigate = useNavigate();
  const [mode, setMode] = useLocalStorage<DiscoveryMode>(
    'rh.explorationMode',
    'real-world'
  );
  const [spoilerPolicy] = useLocalStorage<SpoilerPolicy>(
    'rh.spoilerPolicy',
    DEFAULT_SPOILER_POLICY
  );
  const [recentExplorations, setRecentExplorations] = useLocalStorage<
    RecentExploration[]
  >('rh.recentExplorations', INITIAL_RECENT_EXPLORATIONS);

  const [query, setQuery] = useState('');
  const [catalogFilter, setCatalogFilter] = useState<'all' | DiscoveryMode>(
    'all'
  );

  // Live Wikipedia search state (Real World mode)
  const [suggestions, setSuggestions] = useState<KnowledgeSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [retryCounter, setRetryCounter] = useState(0);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const requestSeqRef = useRef(0);

  const recordExploration = (entry: Omit<RecentExploration, 'visitedAt'>) => {
    setRecentExplorations((prev) => {
      const filtered = prev.filter((item) => item.topicId !== entry.topicId);
      const next: RecentExploration = {
        ...entry,
        visitedAt: 'Just now',
      };
      return [next, ...filtered].slice(0, 4);
    });
  };

  const openCuratedTopic = (topic: Topic) => {
    recordExploration({
      topicId: topic.id,
      title: topic.title,
      category: topic.category,
      mode: topic.mode,
    });
    navigate(`/explore?topic=${encodeURIComponent(topic.id)}`);
  };

  const openSearchResult = (result: KnowledgeSearchResult) => {
    setSuggestionsOpen(false);
    recordExploration({
      topicId: result.id,
      title: result.title,
      category:
        result.provider === 'local-curated'
          ? 'Curated'
          : mode === 'fictional'
            ? 'Wikipedia (Fictional Search)'
            : 'Wikipedia',
      mode,
    });
    if (result.provider === 'local-curated') {
      navigate(`/explore?topic=${encodeURIComponent(result.id)}`);
    } else {
      navigate(
        `/explore?topic=${encodeURIComponent(result.id)}&mode=${encodeURIComponent(mode)}`
      );
    }
  };

  // Close suggestions when clicking outside
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setSuggestionsOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  // Debounced Wikipedia search in both Real World and Fictional Worlds modes
  useEffect(() => {
    const trimmed = query.trim();

    if (trimmed.length < 2) {
      return;
    }

    const controller = new AbortController();
    const requestSeq = ++requestSeqRef.current;

    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      setSearchError(null);
      setSuggestionsOpen(true);

      const curatedMatches: KnowledgeSearchResult[] =
        mode === 'fictional'
          ? SAMPLE_TOPICS.filter(
              (t) =>
                t.mode === 'fictional' &&
                (t.title.toLowerCase().includes(trimmed.toLowerCase()) ||
                  t.tags.some((tag) =>
                    tag.toLowerCase().includes(trimmed.toLowerCase())
                  ))
            ).map((t) => ({
              id: t.id,
              title: t.title,
              description: `${t.category} · Offline curated graph`,
              provider: 'local-curated' as const,
            }))
          : [];

      const loreMatches: KnowledgeSearchResult[] =
        mode === 'fictional'
          ? await localLoreProvider
              .searchTopics(trimmed, { limit: 4 })
              .catch(() => [])
          : [];

      try {
        const wikiResults = await wikipediaProvider.searchTopics(trimmed, {
          limit: 5,
          signal: controller.signal,
          mode,
        });

        if (controller.signal.aborted || requestSeq !== requestSeqRef.current) {
          return;
        }

        // Deduplicate Wikipedia results that match a Lore Pack entity by verified canonical title/ID
        const loreTitlesLower = new Set(
          loreMatches.map((m) => m.title.toLowerCase())
        );
        const filteredWiki = wikiResults.filter(
          (w) =>
            !(
              mode === 'fictional' &&
              loreTitlesLower.has(w.title.toLowerCase()) &&
              loreMatches.some(
                (l) =>
                  l.title.toLowerCase() === w.title.toLowerCase() &&
                  Boolean(l.wikidataId)
              )
            )
        );

        const merged = [
          ...loreMatches,
          ...curatedMatches,
          ...filteredWiki,
        ].slice(0, 6);
        setSuggestions(merged);
        setActiveIndex(-1);
      } catch (error) {
        if (
          controller.signal.aborted ||
          requestSeq !== requestSeqRef.current ||
          (error instanceof KnowledgeProviderError && error.code === 'ABORTED')
        ) {
          return;
        }

        const offlineMatches = [...loreMatches, ...curatedMatches];
        if (offlineMatches.length > 0) {
          // Offline fallback: preserve local lore pack and curated fictional suggestions
          setSuggestions(offlineMatches.slice(0, 6));
          setSearchError(null);
        } else {
          const message =
            error instanceof Error
              ? error.message
              : 'Unable to search Wikipedia right now.';
          setSearchError(message);
          setSuggestions([]);
        }
      } finally {
        if (!controller.signal.aborted && requestSeq === requestSeqRef.current) {
          setIsSearching(false);
        }
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, mode, retryCounter]);

  const filteredTopics = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return SAMPLE_TOPICS.filter((topic) => {
      const matchesFilter =
        catalogFilter === 'all' ? true : topic.mode === catalogFilter;
      if (!matchesFilter) return false;
      if (!normalized) return true;
      return (
        topic.title.toLowerCase().includes(normalized) ||
        topic.category.toLowerCase().includes(normalized) ||
        topic.shortDescription.toLowerCase().includes(normalized) ||
        topic.tags.some((tag) => tag.toLowerCase().includes(normalized))
      );
    });
  }, [query, catalogFilter]);

  const handleExploreSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    const normalized = trimmed.toLowerCase();

    if (
      suggestionsOpen &&
      activeIndex >= 0 &&
      suggestions[activeIndex]
    ) {
      openSearchResult(suggestions[activeIndex]);
      return;
    }

    if (trimmed) {
      // Check curated local topics for exact/strong match first (supports offline use)
      const curatedMatch = SAMPLE_TOPICS.find(
        (t) =>
          t.mode === mode &&
          (t.title.toLowerCase() === normalized ||
            t.title.toLowerCase().includes(normalized))
      );

      if (curatedMatch) {
        setSuggestionsOpen(false);
        openCuratedTopic(curatedMatch);
        return;
      }

      if (suggestions.length > 0) {
        openSearchResult(suggestions[0]);
        return;
      }
      setSuggestionsOpen(false);
      navigate(
        `/explore?q=${encodeURIComponent(trimmed)}&mode=${encodeURIComponent(mode)}`
      );
      return;
    }

    const modeTopics = SAMPLE_TOPICS.filter((t) => t.mode === mode);
    const defaultTopic = modeTopics[0] ?? SAMPLE_TOPICS[0];
    openCuratedTopic(defaultTopic);
  };

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setSuggestionsOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (!suggestionsOpen || suggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) =>
        prev < suggestions.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        prev > 0 ? prev - 1 : suggestions.length - 1
      );
    }
  };

  const handleTakeMeSomewhere = () => {
    const pool = SAMPLE_TOPICS.filter((t) => t.mode === mode);
    const candidates = pool.length > 0 ? pool : SAMPLE_TOPICS;
    const randomTopic =
      candidates[Math.floor(Math.random() * candidates.length)];
    openCuratedTopic(randomTopic);
  };

  const showSuggestions = suggestionsOpen && query.trim().length >= 2;

  return (
    <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
      {/* Editorial Hero */}
      <section className="mx-auto max-w-3xl text-center">
        <p className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#15181E] px-3.5 py-1 text-xs font-medium tracking-wide text-[#9CA3AF]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#8B7CF6]" />
          Follow your curiosity.
        </p>

        <h1 className="font-editorial mt-5 text-4xl font-normal tracking-tight text-[#F0EFEA] sm:text-5xl lg:text-[54px] lg:leading-[1.1]">
          What makes you wonder?
        </h1>

        <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-[#999BA5] sm:text-base">
          Follow your curiosity through real and imagined worlds.
        </p>

        {/* Mode Selector */}
        <div className="mt-7 flex justify-center">
          <div
            role="radiogroup"
            aria-label="Exploration mode"
            className="inline-flex rounded-xl border border-white/[0.08] bg-[#15181E] p-1"
          >
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'real-world'}
              onClick={() => setMode('real-world')}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium transition-all sm:text-sm ${
                mode === 'real-world'
                  ? 'bg-[#1F242E] text-[#F2EFE9] shadow-xs ring-1 ring-[#38BDF8]/30'
                  : 'text-[#9CA3AF] hover:text-[#F2EFE9]'
              }`}
            >
              <Globe className="h-3.5 w-3.5 text-[#38BDF8]" />
              Real World
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'fictional'}
              onClick={() => {
                setMode('fictional');
                setSuggestionsOpen(false);
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium transition-all sm:text-sm ${
                mode === 'fictional'
                  ? 'bg-[#1F242E] text-[#F2EFE9] shadow-xs ring-1 ring-[#8B7CF6]/35'
                  : 'text-[#9CA3AF] hover:text-[#F2EFE9]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-[#8B7CF6]" />
              Fictional Worlds
            </button>
          </div>
        </div>

        {/* Search & Primary Actions */}
        <form onSubmit={handleExploreSubmit} className="mt-6">
          <div ref={searchContainerRef} className="relative">
            <div className="relative flex items-center rounded-2xl border border-white/[0.1] bg-[#15181E] px-4 py-2 transition-colors focus-within:border-[#8B7CF6]/60 focus-within:bg-[#181C24]">
              <Search className="h-5 w-5 shrink-0 text-[#6B7280]" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  const next = e.target.value;
                  setQuery(next);
                  if (next.trim().length >= 2) {
                    setIsSearching(true);
                    setSearchError(null);
                    setSuggestionsOpen(true);
                  } else {
                    setSuggestions([]);
                    setIsSearching(false);
                    setSearchError(null);
                    setSuggestionsOpen(false);
                    setActiveIndex(-1);
                  }
                }}
                onFocus={() => {
                  if (
                    query.trim().length >= 2 &&
                    (suggestions.length > 0 || searchError)
                  ) {
                    setSuggestionsOpen(true);
                  }
                }}
                onKeyDown={handleInputKeyDown}
                role="combobox"
                aria-expanded={showSuggestions}
                aria-controls="search-suggestions-listbox"
                aria-activedescendant={
                  activeIndex >= 0
                    ? `search-suggestion-${activeIndex}`
                    : undefined
                }
                placeholder={
                  mode === 'real-world'
                    ? 'Search any real-world topic on Wikipedia—Roman Empire, Alan Turing...'
                    : 'Search fictional worlds, characters, or myths—Gandalf, Naruto, Zeus...'
                }
                aria-label="Search topics"
                className="w-full bg-transparent px-3.5 py-2.5 text-sm text-[#F2EFE9] placeholder-[#6B7280] focus:outline-none sm:text-base"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setSuggestions([]);
                    setSearchError(null);
                    setSuggestionsOpen(false);
                  }}
                  aria-label="Clear search"
                  className="mr-1 rounded-lg p-1.5 text-[#6B7280] hover:bg-white/[0.06] hover:text-[#F2EFE9]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {showSuggestions && (
              <SearchSuggestions
                query={query}
                results={suggestions}
                isLoading={isSearching}
                error={searchError}
                activeIndex={activeIndex}
                spoilerPolicy={spoilerPolicy}
                isFictionalMode={mode === 'fictional'}
                onSelect={openSearchResult}
                onRetry={() => setRetryCounter((c) => c + 1)}
              />
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-[#8B7CF6] px-5 py-2.5 text-sm font-medium text-[#0F1115] transition-colors hover:bg-[#9D90F8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8B7CF6]"
            >
              <Compass className="h-4 w-4" />
              Explore
            </button>

            <button
              type="button"
              onClick={handleTakeMeSomewhere}
              className="inline-flex items-center gap-2 rounded-xl border border-white/[0.1] bg-[#15181E] px-5 py-2.5 text-sm font-medium text-[#F2EFE9] transition-colors hover:border-white/20 hover:bg-[#1C2029]"
            >
              <Shuffle className="h-4 w-4 text-[#38BDF8]" />
              Take Me Somewhere
            </button>
          </div>
        </form>
      </section>

      {/* Curated Discoveries */}
      <section className="mt-16">
        <div className="flex flex-col justify-between gap-4 border-b border-white/[0.07] pb-4 sm:flex-row sm:items-end">
          <div>
            <h2 className="font-editorial text-2xl font-normal tracking-tight text-[#F2EFE9]">
              Curated Discoveries
            </h2>
            <p className="mt-1 text-sm text-[#9CA3AF]">
              Hand-picked starting points with offline interactive graphs.
            </p>
          </div>

          <div className="flex items-center gap-1.5 self-start rounded-lg border border-white/[0.07] bg-[#15181E] p-1 sm:self-auto">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'real-world', label: 'Real World' },
                { id: 'fictional', label: 'Fictional' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCatalogFilter(tab.id)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  catalogFilter === tab.id
                    ? 'bg-[#212631] text-[#F2EFE9]'
                    : 'text-[#9CA3AF] hover:text-[#F2EFE9]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredTopics.length > 0 ? (
          <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredTopics.map((topic) => (
              <TopicCard
                key={topic.id}
                topic={topic}
                onSelect={openCuratedTopic}
              />
            ))}
          </div>
        ) : (
          <div className="mt-6 rounded-xl border border-white/[0.07] bg-[#15181E] p-8 text-center">
            <p className="text-sm text-[#9CA3AF]">
              No curated topics match “{query.trim()}” in this filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setCatalogFilter('all');
              }}
              className="mt-3 text-xs font-medium text-[#8B7CF6] hover:underline"
            >
              Reset search and filters
            </button>
          </div>
        )}
      </section>

      {/* Recently Explored */}
      <section className="mt-14">
        <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#6B7280]" />
            <h2 className="font-editorial text-xl font-normal tracking-tight text-[#F2EFE9]">
              Recently Explored
            </h2>
          </div>
          <span className="text-xs text-[#6B7280]">Local session</span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {recentExplorations.map((item) => {
            const matchedTopic = SAMPLE_TOPICS.find(
              (t) => t.id === item.topicId
            );
            return (
              <button
                key={item.topicId}
                type="button"
                onClick={() => {
                  if (matchedTopic) {
                    openCuratedTopic(matchedTopic);
                  } else {
                    navigate(`/explore?topic=${encodeURIComponent(item.topicId)}`);
                  }
                }}
                className="group flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#15181E] px-4 py-3.5 text-left transition-colors hover:border-white/[0.14] hover:bg-[#1A1E26]"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#F2EFE9]">
                    {item.title}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-[#6B7280]">
                    {item.category} · {item.visitedAt}
                  </p>
                </div>
                <ArrowRight className="ml-3 h-4 w-4 shrink-0 text-[#6B7280] transition-transform group-hover:translate-x-0.5 group-hover:text-[#F2EFE9]" />
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
