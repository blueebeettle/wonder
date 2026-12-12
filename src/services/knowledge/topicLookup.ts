import type { DiscoveryMode, Topic } from '../../types/discovery.ts';
import type {
  KnowledgeSearchResult,
  KnowledgeTopic,
} from '../../types/knowledge.ts';
import {
  KnowledgeProviderError,
  type KnowledgeProvider,
} from './KnowledgeProvider.ts';

/**
 * Why a free-text lookup did not produce a topic. The kinds are deliberately distinct because the right
 * recovery differs, and because a provider being unreachable is NOT evidence that a topic does not exist:
 *
 *  - `no-match`        title lookup 404'd AND a follow-up search came back empty (confirmed)
 *  - `suggestions`     no article has that exact title, but search found related topics
 *  - `disambiguation`  the title is a disambiguation page; the candidates are the real topics
 *  - `offline` / `timeout` / `rate-limited` / `upstream-error`  temporary — nothing was learned about the topic
 */
export type TopicLookupFailureKind =
  | 'no-match'
  | 'suggestions'
  | 'disambiguation'
  | 'offline'
  | 'timeout'
  | 'rate-limited'
  | 'upstream-error';

export interface TopicLookupFailure {
  kind: TopicLookupFailureKind;
  /** The user's query, unchanged, so the screen can keep it editable. */
  query: string;
  message: string;
  /** Only temporary failures are worth retrying verbatim; a confirmed no-match is not. */
  retryable: boolean;
  suggestions: KnowledgeSearchResult[];
}

export type TopicLookupOutcome =
  | { status: 'found'; topic: KnowledgeTopic }
  | { status: 'failed'; failure: TopicLookupFailure };

const TEMPORARY_KINDS: ReadonlySet<TopicLookupFailureKind> = new Set([
  'offline',
  'timeout',
  'rate-limited',
  'upstream-error',
]);

export function isTemporaryLookupFailure(kind: TopicLookupFailureKind): boolean {
  return TEMPORARY_KINDS.has(kind);
}

function quote(query: string): string {
  return `“${query.trim()}”`;
}

/** Maps a provider error to a *temporary* failure kind. NOT_FOUND is handled by the caller, never here. */
export function classifyTemporaryLookupError(
  error: unknown,
  query: string
): TopicLookupFailure {
  const base = { query, suggestions: [] as KnowledgeSearchResult[], retryable: true };
  if (error instanceof KnowledgeProviderError) {
    switch (error.code) {
      case 'OFFLINE':
        return {
          ...base,
          kind: 'offline',
          // Not "you are offline": a failed request cannot tell a lost connection from a blocked or down host.
          message:
            'Wikipedia could not be reached — the connection may be down or blocked. Your search is unchanged: retry, or edit it.',
        };
      case 'TIMEOUT':
        return {
          ...base,
          kind: 'timeout',
          message: `Wikipedia took too long to respond. That does not mean ${quote(query)} doesn’t exist — try again.`,
        };
      case 'RATE_LIMITED':
        return {
          ...base,
          kind: 'rate-limited',
          message:
            'Wikipedia is limiting requests right now. Wait a moment, then retry.',
        };
      default:
        break;
    }
  }
  return {
    ...base,
    kind: 'upstream-error',
    message: `Wikipedia returned an unexpected response. That does not mean ${quote(query)} doesn’t exist — try again shortly.`,
  };
}

/**
 * Classifies a failed lookup by id (e.g. a `wiki:` link) where no search can be run: a 404 is a confirmed
 * miss for that exact page, anything else is temporary.
 */
export function classifyLookupError(error: unknown, query: string): TopicLookupFailure {
  if (error instanceof KnowledgeProviderError && error.code === 'NOT_FOUND') {
    return {
      kind: 'no-match',
      query,
      retryable: false,
      suggestions: [],
      message: query
        ? `No Wikipedia page was found for ${quote(query)}.`
        : 'This Wikipedia page could not be found. It may have been moved or removed.',
    };
  }
  return classifyTemporaryLookupError(error, query);
}

/**
 * Resolves a typed query to a topic, and when that fails explains *why* using only evidence that was
 * actually obtained:
 *  1. exact-title lookup
 *  2. on a 404 only, a search to tell "nothing matches" apart from "try one of these"
 * A failed/offline/timed-out search is reported as a temporary failure, never as "no match".
 */
export async function lookupTopicWithRecovery(params: {
  provider: Pick<KnowledgeProvider, 'getTopicByTitle' | 'searchTopics'>;
  query: string;
  signal?: AbortSignal;
}): Promise<TopicLookupOutcome> {
  const { provider, signal } = params;
  const query = params.query;

  let topic: KnowledgeTopic | null = null;
  try {
    topic = await provider.getTopicByTitle(query, { signal });
  } catch (error) {
    if (error instanceof KnowledgeProviderError && error.code === 'ABORTED') {
      throw error;
    }
    if (!(error instanceof KnowledgeProviderError) || error.code !== 'NOT_FOUND') {
      return { status: 'failed', failure: classifyTemporaryLookupError(error, query) };
    }
  }

  if (topic && !topic.isDisambiguation) return { status: 'found', topic };

  // Either no article has this exact title, or it is a disambiguation page: ask search for real candidates.
  let candidates: KnowledgeSearchResult[];
  try {
    candidates = await provider.searchTopics(query, { signal, limit: 6 });
  } catch (error) {
    if (error instanceof KnowledgeProviderError && error.code === 'ABORTED') {
      throw error;
    }
    // A disambiguation page we already hold is still a usable answer when search is down.
    if (topic) return { status: 'found', topic };
    return { status: 'failed', failure: classifyTemporaryLookupError(error, query) };
  }

  if (topic) {
    // Disambiguation: offer the real topics, excluding the disambiguation page itself.
    const options = candidates.filter(
      (c) => !c.isDisambiguation && c.id !== topic.id
    );
    if (options.length === 0) return { status: 'found', topic };
    return {
      status: 'failed',
      failure: {
        kind: 'disambiguation',
        query,
        retryable: false,
        suggestions: options,
        message: `${quote(query)} can refer to several topics. Choose the one you mean.`,
      },
    };
  }

  if (candidates.length === 0) {
    return {
      status: 'failed',
      failure: {
        kind: 'no-match',
        query,
        retryable: false,
        suggestions: [],
        message: `No Wikipedia article or search result matches ${quote(query)}. Check the spelling or try a broader term.`,
      },
    };
  }

  return {
    status: 'failed',
    failure: {
      kind: 'suggestions',
      query,
      retryable: false,
      suggestions: candidates,
      message: `No article is titled exactly ${quote(query)}, but these related topics were found.`,
    },
  };
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 3);
}

/**
 * Curated topics that are relevant to a failed query: those sharing a word with its title, category or tags,
 * in the requested mode when one is given. Falls back to same-mode topics so the list is never misleadingly
 * empty, and never claims relevance it did not find (`isRelevant` is reported per call).
 */
export function findCuratedAlternatives(params: {
  query: string;
  topics: Topic[];
  mode?: DiscoveryMode | null;
  limit?: number;
}): { topics: Topic[]; isRelevant: boolean } {
  const { query, topics, mode = null, limit = 4 } = params;
  const pool = mode ? topics.filter((t) => t.mode === mode) : topics;
  const queryTokens = tokenize(query);

  const scored = pool
    .map((topic) => {
      const haystack = new Set([
        ...tokenize(topic.title),
        ...tokenize(topic.category),
        ...topic.tags.flatMap(tokenize),
      ]);
      let score = 0;
      for (const token of queryTokens) {
        if (haystack.has(token)) score += 2;
        else if ([...haystack].some((h) => h.includes(token) || token.includes(h))) {
          score += 1;
        }
      }
      return { topic, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length > 0) {
    return { topics: scored.slice(0, limit).map((e) => e.topic), isRelevant: true };
  }
  return { topics: pool.slice(0, limit), isRelevant: false };
}
