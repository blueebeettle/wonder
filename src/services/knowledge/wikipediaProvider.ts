import type {
  ContentMode,
  KnowledgeSearchResult,
  KnowledgeTopic,
} from '../../types/knowledge';
import {
  KnowledgeProviderError,
  type KnowledgeProvider,
  type KnowledgeRequestOptions,
  type KnowledgeSearchOptions,
} from './KnowledgeProvider.ts';
import { withDelivery } from './knowledgeFreshness.ts';
import {
  ExpiringMemoryCache,
  PersistentCacheLayer,
  SEARCH_RESULTS_TTL_MS,
  SHORT_MEMORY_TTL_MS,
  TOPIC_SUMMARY_TTL_MS,
  isPlainObject,
  isTransientProviderError,
  providerCacheKey,
  type PersistedHit,
  type PersistentCacheLayerOptions,
} from './providerCache.ts';
import {
  validateExternalReferenceUrl,
  validateWikimediaArticleUrl,
  validateWikimediaImageUrl,
} from './urlPolicy.ts';

const WIKIPEDIA_REST_SEARCH_URL =
  'https://en.wikipedia.org/w/rest.php/v1/search/page';
const WIKIPEDIA_REST_SUMMARY_URL =
  'https://en.wikipedia.org/api/rest_v1/page/summary';
const WIKIPEDIA_ACTION_API_URL = 'https://en.wikipedia.org/w/api.php';

const REQUEST_TIMEOUT_MS = 8000;
const MAX_CACHE_ENTRIES = 50;

/**
 * One in-flight search shared by every caller asking for the same thing. The request itself belongs to the group,
 * not to any one caller: it is only cancelled once every caller has cancelled.
 */
interface SharedSearch {
  promise: Promise<KnowledgeSearchResult[]>;
  controller: AbortController;
  /** Callers still waiting for the result. */
  waiters: number;
  settled: boolean;
}

interface WikiSearchPage {
  id: number;
  key: string;
  title: string;
  excerpt?: string;
  description?: string | null;
  thumbnail?: {
    url?: string;
    width?: number | null;
    height?: number | null;
  } | null;
}

interface WikiSummaryResponse {
  type?: string;
  title?: string;
  titles?: {
    canonical?: string;
    normalized?: string;
    display?: string;
  };
  pageid?: number;
  wikibase_item?: string;
  description?: string;
  extract?: string;
  revision?: string;
  timestamp?: string;
  thumbnail?: {
    source?: string;
    width?: number;
    height?: number;
  };
  content_urls?: {
    desktop?: {
      page?: string;
    };
  };
}

const FICTIONAL_PATTERNS = [
  /\bfictional\b/i,
  /\bmanga\b/i,
  /\banime\b/i,
  /\bvideo game\b/i,
  /\brole-playing game\b/i,
  /\btelevision series\b/i,
  /\bfilm series\b/i,
  /\banimated series\b/i,
  /\bcomic book\b/i,
  /\bsuperhero\b/i,
  /\bmytholog/i,
  /\bfantasy novel\b/i,
  /\bscience fiction novel\b/i,
  /\bmedia franchise\b/i,
  /\bcharacter in\b/i,
];

const REAL_WORLD_PATTERNS = [
  /\bphysicist\b/i,
  /\bmathematician\b/i,
  /\bcomputer scientist\b/i,
  /\bscientist\b/i,
  /\bphilosopher\b/i,
  /\bastronomer\b/i,
  /\bhistorian\b/i,
  /\bempire\b/i,
  /\bcivilization\b/i,
  /\bsovereign state\b/i,
  /\bcountry in\b/i,
  /\bcity in\b/i,
  /\bmountain\b/i,
  /\bprogramming language\b/i,
  /\bbranch of\b/i,
  /\bfield of\b/i,
  /\bphysical theory\b/i,
  /\bfundamental theory\b/i,
  /\bchemical element\b/i,
  /\bspecies of\b/i,
  /\bgenus of\b/i,
  /\bplanet\b/i,
  /\bgalaxy\b/i,
  /\bcontinent\b/i,
  /\bocean\b/i,
  /\briver\b/i,
  /\bregion of spacetime\b/i,
];

function stripHtmlTags(input: string): string {
  return input
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

interface VerifiedThumbnailMetadata {
  licenseShortName: string;
  licenseUrl?: string;
  artist?: string;
}

/**
 * `verified`: the image has a usable free licence. `rejected`: Wikipedia answered and there is no usable image
 * (no page image, or a non-free licence). `unavailable`: the check itself failed (network, timeout, cancellation),
 * so the absence of a thumbnail says nothing about the image and the result must not be persisted.
 */
type ThumbnailVerification =
  | { status: 'verified'; metadata: VerifiedThumbnailMetadata }
  | { status: 'rejected' }
  | { status: 'unavailable' };

async function fetchVerifiedThumbnailMetadata(
  canonicalKey: string,
  signal?: AbortSignal
): Promise<ThumbnailVerification> {
  try {
    const pageImgUrl = `${WIKIPEDIA_ACTION_API_URL}?action=query&titles=${encodeURIComponent(canonicalKey)}&prop=pageimages&piprop=name&format=json&formatversion=2&origin=*`;
    const pageImgData = await fetchJsonWithTimeout<{
      query?: { pages?: Array<{ pageimage?: string }> };
    }>(pageImgUrl, signal);

    const fileName = pageImgData?.query?.pages?.[0]?.pageimage;
    if (!fileName) return { status: 'rejected' };

    const infoUrl = `${WIKIPEDIA_ACTION_API_URL}?action=query&titles=${encodeURIComponent(`File:${fileName}`)}&prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=LicenseShortName|LicenseUrl|Artist&format=json&formatversion=2&origin=*`;
    const infoData = await fetchJsonWithTimeout<{
      query?: {
        pages?: Array<{
          imageinfo?: Array<{
            extmetadata?: {
              LicenseShortName?: { value?: string };
              LicenseUrl?: { value?: string };
              Artist?: { value?: string };
            };
          }>;
        }>;
      };
    }>(infoUrl, signal);

    const meta = infoData?.query?.pages?.[0]?.imageinfo?.[0]?.extmetadata;
    const licenseShortName = meta?.LicenseShortName?.value
      ? stripHtmlTags(meta.LicenseShortName.value)
      : '';

    if (
      !licenseShortName ||
      /fair use|non-free|copyrighted/i.test(licenseShortName)
    ) {
      return { status: 'rejected' };
    }

    return {
      status: 'verified',
      metadata: {
        licenseShortName,
        licenseUrl: meta?.LicenseUrl?.value
          ? validateExternalReferenceUrl(stripHtmlTags(meta.LicenseUrl.value))
          : undefined,
        artist: meta?.Artist?.value
          ? stripHtmlTags(meta.Artist.value)
          : undefined,
      },
    };
  } catch {
    return { status: 'unavailable' };
  }
}

function normalizeImageUrl(url?: string): string | undefined {
  return validateWikimediaImageUrl(url);
}

export function extractWikipediaKey(idOrTitle: string): string {
  const trimmed = idOrTitle.trim();
  const withoutPrefix = trimmed.startsWith('wiki:')
    ? trimmed.slice(5)
    : trimmed;
  return withoutPrefix.replace(/\s+/g, '_');
}

function classifyWikipediaTopic(
  description: string,
  extract: string,
  isDisambiguation: boolean
): { mode: ContentMode; classificationNote: string } {
  if (isDisambiguation) {
    return {
      mode: 'unknown',
      classificationNote:
        'Disambiguation page — multiple subjects share this title.',
    };
  }

  const combined = `${description} ${extract.slice(0, 220)}`;

  if (FICTIONAL_PATTERNS.some((pattern) => pattern.test(combined))) {
    return {
      mode: 'fictional',
      classificationNote:
        'Identified as a fictional or creative-work subject from Wikipedia metadata.',
    };
  }

  if (
    description &&
    REAL_WORLD_PATTERNS.some((pattern) => pattern.test(description))
  ) {
    return {
      mode: 'real-world',
      classificationNote:
        'Classified as real-world from Wikipedia description metadata.',
    };
  }

  return {
    mode: 'unknown',
    classificationNote:
      'Classification unconfirmed — Wikidata entity typing will verify this in a future stage.',
  };
}

/**
 * Wikipedia titles are case-insensitive only in their first letter, so that is the only normalisation applied
 * to cache keys ("ATM" and "Atm" are different articles and must not share a cached summary).
 */
function normalizeSummaryCacheKey(key: string): string {
  const first = key.charAt(0).toUpperCase();
  return first.length === 1 ? first + key.slice(1) : key;
}

const CONTENT_MODES: ReadonlySet<unknown> = new Set([
  'real-world',
  'fictional',
  'unknown',
]);

/** Accepts a persisted search-results payload only if it still has the shape and safe URLs this provider produces. */
function decodeSearchResults(
  payload: unknown
): KnowledgeSearchResult[] | undefined {
  if (!Array.isArray(payload)) return undefined;
  const sanitized: KnowledgeSearchResult[] = [];
  for (const item of payload) {
    if (
      !isPlainObject(item) ||
      typeof item.id !== 'string' ||
      !item.id.startsWith('wiki:') ||
      typeof item.title !== 'string' ||
      item.provider !== 'wikipedia'
    ) {
      return undefined;
    }
    const thumbObj = isPlainObject(item.thumbnail) ? item.thumbnail : undefined;
    const safeThumbUrl = thumbObj
      ? validateWikimediaImageUrl(thumbObj.url)
      : undefined;
    sanitized.push({
      ...(item as unknown as KnowledgeSearchResult),
      thumbnail:
        safeThumbUrl && thumbObj
          ? {
              url: safeThumbUrl,
              width:
                typeof thumbObj.width === 'number' ? thumbObj.width : undefined,
              height:
                typeof thumbObj.height === 'number'
                  ? thumbObj.height
                  : undefined,
            }
          : undefined,
    });
  }
  return sanitized;
}

/** Accepts a persisted topic payload only if it still has the shape, non-disambiguation status, and safe URLs this provider produces. */
function decodeTopic(payload: unknown): KnowledgeTopic | undefined {
  if (
    !isPlainObject(payload) ||
    typeof payload.id !== 'string' ||
    !payload.id.startsWith('wiki:') ||
    typeof payload.title !== 'string' ||
    typeof payload.description !== 'string' ||
    typeof payload.summary !== 'string' ||
    !CONTENT_MODES.has(payload.mode) ||
    payload.provenance !== 'wikipedia' ||
    typeof payload.retrievedAt !== 'string' ||
    !Array.isArray(payload.sources) ||
    payload.sources.length === 0 ||
    payload.isDisambiguation === true
  ) {
    return undefined;
  }
  const sanitizedSources: KnowledgeTopic['sources'] = [];
  for (const source of payload.sources) {
    if (
      !isPlainObject(source) ||
      typeof source.id !== 'string' ||
      source.provider !== 'wikipedia' ||
      typeof source.title !== 'string' ||
      typeof source.retrievedAt !== 'string'
    ) {
      return undefined;
    }
    const safeSourceUrl =
      source.url !== undefined
        ? validateWikimediaArticleUrl(source.url)
        : undefined;
    const safeLicenseUrl =
      source.licenseUrl !== undefined
        ? validateExternalReferenceUrl(source.licenseUrl)
        : undefined;
    sanitizedSources.push({
      ...(source as unknown as KnowledgeTopic['sources'][number]),
      url: safeSourceUrl,
      licenseUrl: safeLicenseUrl,
    });
  }
  const thumbObj = isPlainObject(payload.thumbnail)
    ? payload.thumbnail
    : undefined;
  const safeThumbUrl = thumbObj
    ? validateWikimediaImageUrl(thumbObj.url)
    : undefined;
  const safeThumbLicenseUrl =
    thumbObj && thumbObj.licenseUrl !== undefined
      ? validateExternalReferenceUrl(thumbObj.licenseUrl)
      : undefined;

  return {
    ...(payload as unknown as KnowledgeTopic),
    thumbnail:
      safeThumbUrl && thumbObj
        ? {
            ...(thumbObj as unknown as NonNullable<KnowledgeTopic['thumbnail']>),
            url: safeThumbUrl,
            licenseUrl: safeThumbLicenseUrl,
          }
        : undefined,
    sources: sanitizedSources,
  };
}

async function fetchJsonWithTimeout<T>(
  url: string,
  externalSignal?: AbortSignal
): Promise<T> {
  // `navigator.onLine` is deliberately not consulted: it only says whether the device has a network interface,
  // not whether Wikipedia can be reached (a captive portal or a blocked host reports "online"; some browsers
  // report "offline" on a working connection). The request is attempted and its real failure is reported.
  if (externalSignal?.aborted) {
    throw new KnowledgeProviderError('ABORTED', 'Request was cancelled.');
  }

  const controller = new AbortController();
  let timedOut = false;

  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (response.status === 404) {
      throw new KnowledgeProviderError(
        'NOT_FOUND',
        'No Wikipedia article was found for this topic.',
        404
      );
    }

    if (response.status === 429) {
      throw new KnowledgeProviderError(
        'RATE_LIMITED',
        'Wikipedia API rate limit reached. Please wait a moment and try again.',
        429
      );
    }

    if (!response.ok) {
      throw new KnowledgeProviderError(
        'HTTP_ERROR',
        `Wikipedia returned an unexpected error (HTTP ${response.status}).`,
        response.status
      );
    }

    const data: unknown = await response.json();
    return data as T;
  } catch (error) {
    if (error instanceof KnowledgeProviderError) {
      throw error;
    }

    if (error instanceof DOMException && error.name === 'AbortError') {
      if (timedOut) {
        throw new KnowledgeProviderError(
          'TIMEOUT',
          'Wikipedia took too long to respond. Please try again.'
        );
      }
      throw new KnowledgeProviderError('ABORTED', 'Request was cancelled.');
    }

    throw new KnowledgeProviderError(
      'OFFLINE',
      'Wikipedia could not be reached. Check your connection and try again.'
    );
  } finally {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

function abortedError(): KnowledgeProviderError {
  return new KnowledgeProviderError('ABORTED', 'Request was cancelled.');
}

/**
 * Reads go memory → persistent cache → live API. A live response is only cached once it has been validated; a
 * transient failure (offline, timeout, rate limit, 5xx) is answered from a stale persisted record when one exists.
 */
export class WikipediaKnowledgeProvider implements KnowledgeProvider {
  readonly providerId = 'wikipedia';
  private readonly now: () => number;
  private readonly persistent: PersistentCacheLayer;
  private readonly searchCache: ExpiringMemoryCache<KnowledgeSearchResult[]>;
  private readonly topicCache: ExpiringMemoryCache<KnowledgeTopic>;
  private readonly inflightTopics = new Map<string, Promise<KnowledgeTopic>>();
  private readonly inflightSearches = new Map<string, SharedSearch>();

  /** Omit `options.cache` for the shared app cache; `null` disables persistence. */
  constructor(options: PersistentCacheLayerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.persistent = new PersistentCacheLayer({ ...options, now: this.now });
    this.searchCache = new ExpiringMemoryCache(MAX_CACHE_ENTRIES, this.now);
    this.topicCache = new ExpiringMemoryCache(MAX_CACHE_ENTRIES, this.now);
  }

  async searchTopics(
    query: string,
    options?: KnowledgeSearchOptions
  ): Promise<KnowledgeSearchResult[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const signal = options?.signal;
    const limit = Math.min(Math.max(options?.limit ?? 5, 1), 10);
    const cacheKey = `${trimmed.toLowerCase()}::${limit}`;
    const cached = this.searchCache.get(cacheKey);
    if (cached) return cached;

    // A caller that has already given up starts nothing, and does not keep a shared request alive.
    if (signal?.aborted) throw abortedError();

    let shared = this.inflightSearches.get(cacheKey);
    if (!shared) {
      const created: SharedSearch = {
        controller: new AbortController(),
        waiters: 0,
        settled: false,
        promise: Promise.resolve([]),
      };
      created.promise = this.loadSearch(
        trimmed,
        limit,
        cacheKey,
        created.controller.signal
      ).finally(() => {
        created.settled = true;
        // Only remove our own entry: a cache clear or a newer search may have replaced it.
        if (this.inflightSearches.get(cacheKey) === created) {
          this.inflightSearches.delete(cacheKey);
        }
      });
      // Every waiter handles the outcome itself; this keeps a search nobody is waiting for from being reported
      // as an unhandled rejection.
      created.promise.catch(() => undefined);
      this.inflightSearches.set(cacheKey, created);
      shared = created;
    }
    return this.joinSearch(shared, cacheKey, signal);
  }

  /**
   * Waits for a shared search on behalf of one caller. The caller's own cancellation rejects only that caller;
   * the shared request is cancelled only when no caller is left waiting for it.
   */
  private joinSearch(
    shared: SharedSearch,
    cacheKey: string,
    signal?: AbortSignal
  ): Promise<KnowledgeSearchResult[]> {
    shared.waiters += 1;
    return new Promise<KnowledgeSearchResult[]>((resolve, reject) => {
      let done = false;
      const finish = () => {
        done = true;
        shared.waiters -= 1;
        signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        if (done) return;
        finish();
        if (shared.waiters === 0 && !shared.settled) {
          if (this.inflightSearches.get(cacheKey) === shared) {
            this.inflightSearches.delete(cacheKey);
          }
          shared.controller.abort();
        }
        reject(abortedError());
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      shared.promise.then(
        (results) => {
          if (done) return;
          finish();
          resolve(results);
        },
        (error) => {
          if (done) return;
          finish();
          reject(error);
        }
      );
    });
  }

  private async loadSearch(
    trimmed: string,
    limit: number,
    cacheKey: string,
    signal: AbortSignal
  ): Promise<KnowledgeSearchResult[]> {
    const persistKey = providerCacheKey(
      'wikipedia',
      'search-results',
      `limit=${limit}`,
      trimmed.toLowerCase()
    );
    const persisted = await this.persistent.read(
      persistKey,
      decodeSearchResults
    );
    if (signal?.aborted) throw abortedError();
    if (persisted?.status === 'fresh') {
      this.searchCache.set(
        cacheKey,
        persisted.value,
        this.promotedExpiry(persisted)
      );
      return persisted.value;
    }

    const ticket = this.persistent.begin();
    const url = `${WIKIPEDIA_REST_SEARCH_URL}?q=${encodeURIComponent(trimmed)}&limit=${limit}`;
    let data: { pages?: WikiSearchPage[] };
    try {
      data = await fetchJsonWithTimeout<{ pages?: WikiSearchPage[] }>(
        url,
        signal
      );
    } catch (error) {
      // An expired saved copy is a better answer than none, but every suggestion says that it is one.
      if (persisted && isTransientProviderError(error)) {
        const retrievedAt = new Date(persisted.storedAt).toISOString();
        return persisted.value.map((result) =>
          withDelivery(result, 'stale-cache', retrievedAt)
        );
      }
      throw error;
    }

    if (!data || !Array.isArray(data.pages)) {
      throw new KnowledgeProviderError(
        'INVALID_RESPONSE',
        'Received an unexpected search response from Wikipedia.'
      );
    }

    const results: KnowledgeSearchResult[] = data.pages
      .filter((page) => typeof page?.key === 'string' && typeof page?.title === 'string')
      .map((page) => {
        const cleanDesc = page.description
          ? page.description.trim()
          : page.excerpt
            ? stripHtmlTags(page.excerpt)
            : undefined;
        const thumbUrl = normalizeImageUrl(page.thumbnail?.url);
        const descLower = page.description?.toLowerCase() ?? '';
        const isDisambiguation =
          descLower.includes('disambiguation') ||
          descLower.includes('topics referred to by the same term');

        return {
          id: `wiki:${page.key}`,
          title: page.title,
          description: cleanDesc,
          thumbnail: thumbUrl
            ? {
                url: thumbUrl,
                width: page.thumbnail?.width ?? undefined,
                height: page.thumbnail?.height ?? undefined,
              }
            : undefined,
          provider: 'wikipedia' as const,
          isDisambiguation,
        };
      });

    // Cache only a validated response from a request that is still wanted, and never let an older request
    // replace the result of one that started after it.
    if (!signal?.aborted && this.persistent.accept(persistKey, ticket)) {
      const expiresAt = this.now() + SEARCH_RESULTS_TTL_MS;
      this.searchCache.set(cacheKey, results, expiresAt);
      this.persistent.write(
        persistKey,
        'wikipedia',
        'search-results',
        results,
        expiresAt
      );
    }
    return results;
  }

  /** A record promoted from persistent storage keeps its original expiry; it never gets a fresh lease. */
  private promotedExpiry(hit: PersistedHit<unknown>): number {
    return hit.expiresAt ?? this.now() + SHORT_MEMORY_TTL_MS;
  }

  async getTopicById(
    id: string,
    options?: KnowledgeRequestOptions
  ): Promise<KnowledgeTopic> {
    const key = extractWikipediaKey(id);
    if (!key) {
      throw new KnowledgeProviderError('NOT_FOUND', 'Empty topic identifier.');
    }
    return this.fetchSummaryByKey(key, options?.signal);
  }

  async getTopicByTitle(
    title: string,
    options?: KnowledgeRequestOptions
  ): Promise<KnowledgeTopic> {
    const key = extractWikipediaKey(title);
    if (!key) {
      throw new KnowledgeProviderError('NOT_FOUND', 'Empty topic title.');
    }
    return this.fetchSummaryByKey(key, options?.signal);
  }

  private async fetchSummaryByKey(
    key: string,
    signal?: AbortSignal
  ): Promise<KnowledgeTopic> {
    const cacheKey = normalizeSummaryCacheKey(key);
    const cached = this.topicCache.get(cacheKey);
    if (cached) return withDelivery(cached, 'cache', cached.retrievedAt);

    if (!signal) {
      const existingInflight = this.inflightTopics.get(cacheKey);
      if (existingInflight) return existingInflight;
    }

    // Started (and registered for de-duplication) before the first await, so concurrent callers share the whole
    // lookup: persistent cache, network request and thumbnail verification.
    const requestPromise = this.loadSummary(key, cacheKey, signal);

    if (!signal) {
      this.inflightTopics.set(cacheKey, requestPromise);
    }

    try {
      return await requestPromise;
    } finally {
      if (!signal && this.inflightTopics.get(cacheKey) === requestPromise) {
        this.inflightTopics.delete(cacheKey);
      }
    }
  }

  private async loadSummary(
    key: string,
    cacheKey: string,
    signal?: AbortSignal
  ): Promise<KnowledgeTopic> {
    const persistKey = providerCacheKey(
      'wikipedia',
      'topic-summary',
      cacheKey
    );
    const persisted = await this.persistent.read(persistKey, decodeTopic);
    if (signal?.aborted) throw abortedError();
    if (persisted?.status === 'fresh') {
      this.topicCache.set(
        cacheKey,
        persisted.value,
        this.promotedExpiry(persisted)
      );
      return withDelivery(
        persisted.value,
        'cache',
        persisted.value.retrievedAt
      );
    }

    const ticket = this.persistent.begin();
    try {
      return await this.fetchLiveSummary(key, cacheKey, ticket, signal);
    } catch (error) {
      // An expired saved copy is a better answer than none when the live request failed transiently, but it
      // is labelled as such so nothing downstream presents it as freshly retrieved.
      if (persisted && isTransientProviderError(error)) {
        return withDelivery(
          persisted.value,
          'stale-cache',
          persisted.value.retrievedAt
        );
      }
      throw error;
    }
  }

  /**
   * Forgets everything this provider holds in memory and cuts in-flight requests off from the cache, so a
   * response that arrives after a cache clear cannot repopulate it. The persistent store is cleared separately
   * (`clearKnowledgeStorage`); call this first.
   */
  invalidateCaches(): void {
    this.persistent.invalidate();
    this.searchCache.clear();
    this.topicCache.clear();
    this.inflightTopics.clear();
    this.inflightSearches.clear();
  }

  private async fetchLiveSummary(
    key: string,
    cacheKey: string,
    ticket: number,
    signal?: AbortSignal
  ): Promise<KnowledgeTopic> {
    const url = `${WIKIPEDIA_REST_SUMMARY_URL}/${encodeURIComponent(key)}?redirect=true`;
    const data = await fetchJsonWithTimeout<WikiSummaryResponse>(url, signal);

    if (!data || typeof data.title !== 'string') {
      throw new KnowledgeProviderError(
        'INVALID_RESPONSE',
        'Received an incomplete article summary from Wikipedia.'
      );
    }

    const canonicalKey = data.titles?.canonical || key;
    const retrievedAt = new Date(this.now()).toISOString();
    const isDisambiguation = data.type === 'disambiguation';
    const description =
      typeof data.description === 'string' ? data.description.trim() : '';
    const summary =
      typeof data.extract === 'string' && data.extract.trim().length > 0
        ? data.extract.trim()
        : description || 'No summary extract is available for this article.';

    const { mode, classificationNote } = classifyWikipediaTopic(
      description,
      summary,
      isDisambiguation
    );

    const rawThumbnailUrl = normalizeImageUrl(data.thumbnail?.source);
    const verification = rawThumbnailUrl
      ? await fetchVerifiedThumbnailMetadata(canonicalKey, signal)
      : null;
    const verifiedImageMeta =
      verification?.status === 'verified' ? verification.metadata : null;
    const thumbnailUrl = verifiedImageMeta ? rawThumbnailUrl : undefined;
    const sourceUrl =
      validateWikimediaArticleUrl(data.content_urls?.desktop?.page) ??
      `https://en.wikipedia.org/wiki/${encodeURIComponent(canonicalKey)}`;

    const topic: KnowledgeTopic = {
      id: `wiki:${canonicalKey}`,
      title: data.title,
      description: description || 'Wikipedia article',
      summary,
      mode,
      category: description || undefined,
      wikidataId:
        typeof data.wikibase_item === 'string' ? data.wikibase_item : undefined,
      thumbnail:
        thumbnailUrl && verifiedImageMeta
          ? {
              url: thumbnailUrl,
              width: data.thumbnail?.width,
              height: data.thumbnail?.height,
              licenseShortName: verifiedImageMeta.licenseShortName,
              licenseUrl: verifiedImageMeta.licenseUrl,
              artist: verifiedImageMeta.artist,
            }
          : undefined,
      retrievedAt,
      provenance: 'wikipedia',
      isDisambiguation,
      classificationNote,
      sources: [
        {
          id: `wikipedia:${data.pageid ?? canonicalKey}`,
          provider: 'wikipedia',
          title: data.title,
          url: sourceUrl,
          retrievedAt,
          revisionId: data.revision ? String(data.revision) : undefined,
          license: 'CC BY-SA 4.0',
          licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
          mediaLicenseNote:
            thumbnailUrl && verifiedImageMeta
              ? `Image license: ${verifiedImageMeta.licenseShortName}${verifiedImageMeta.artist ? ` (by ${verifiedImageMeta.artist})` : ''}.`
              : rawThumbnailUrl
                ? 'Thumbnail omitted because image license metadata could not be verified.'
                : undefined,
        },
      ],
    };

    // Cache only a validated, non-disambiguation response from a request that is still wanted. A summary whose
    // thumbnail check could not complete is returned (as before) but kept in memory only, briefly: persisting
    // it would freeze a temporary failure into a week of image-less topic pages. Ambiguous disambiguation
    // pages must never be persisted as authoritative resolved topic summaries.
    if (!signal?.aborted && !isDisambiguation) {
      const complete = verification?.status !== 'unavailable';
      const expiresAt =
        this.now() + (complete ? TOPIC_SUMMARY_TTL_MS : SHORT_MEMORY_TTL_MS);
      const aliases = new Set([
        cacheKey,
        normalizeSummaryCacheKey(canonicalKey),
      ]);
      for (const alias of aliases) {
        const persistKey = providerCacheKey(
          'wikipedia',
          'topic-summary',
          alias
        );
        if (!this.persistent.accept(persistKey, ticket)) continue;
        this.topicCache.set(alias, topic, expiresAt);
        if (complete) {
          this.persistent.write(
            persistKey,
            'wikipedia',
            'topic-summary',
            topic,
            expiresAt
          );
        }
      }
    }
    // The cached copy stays untagged; only this delivery says it was retrieved just now.
    return withDelivery(topic, 'live', retrievedAt);
  }
}

export const wikipediaProvider = new WikipediaKnowledgeProvider();
