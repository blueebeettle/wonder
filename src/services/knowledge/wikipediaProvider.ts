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
} from './KnowledgeProvider';

const WIKIPEDIA_REST_SEARCH_URL =
  'https://en.wikipedia.org/w/rest.php/v1/search/page';
const WIKIPEDIA_REST_SUMMARY_URL =
  'https://en.wikipedia.org/api/rest_v1/page/summary';
const WIKIPEDIA_ACTION_API_URL = 'https://en.wikipedia.org/w/api.php';

const REQUEST_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 50;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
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

async function fetchVerifiedThumbnailMetadata(
  canonicalKey: string,
  signal?: AbortSignal
): Promise<{
  licenseShortName: string;
  licenseUrl?: string;
  artist?: string;
} | null> {
  try {
    const pageImgUrl = `${WIKIPEDIA_ACTION_API_URL}?action=query&titles=${encodeURIComponent(canonicalKey)}&prop=pageimages&piprop=name&format=json&formatversion=2&origin=*`;
    const pageImgData = await fetchJsonWithTimeout<{
      query?: { pages?: Array<{ pageimage?: string }> };
    }>(pageImgUrl, signal);

    const fileName = pageImgData?.query?.pages?.[0]?.pageimage;
    if (!fileName) return null;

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
      return null;
    }

    return {
      licenseShortName,
      licenseUrl: meta?.LicenseUrl?.value
        ? stripHtmlTags(meta.LicenseUrl.value)
        : undefined,
      artist: meta?.Artist?.value
        ? stripHtmlTags(meta.Artist.value)
        : undefined,
    };
  } catch {
    return null;
  }
}

function normalizeImageUrl(url?: string): string | undefined {
  if (!url) return undefined;
  if (url.startsWith('//')) return `https:${url}`;
  return url;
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

class BoundedCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
  }
}

async function fetchJsonWithTimeout<T>(
  url: string,
  externalSignal?: AbortSignal
): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new KnowledgeProviderError(
      'OFFLINE',
      'No internet connection. Curated offline topics remain available.'
    );
  }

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
      'Unable to reach Wikipedia. Check your connection and try again.'
    );
  } finally {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export class WikipediaKnowledgeProvider implements KnowledgeProvider {
  readonly providerId = 'wikipedia';
  private readonly searchCache = new BoundedCache<KnowledgeSearchResult[]>();
  private readonly topicCache = new BoundedCache<KnowledgeTopic>();
  private readonly inflightTopics = new Map<string, Promise<KnowledgeTopic>>();

  async searchTopics(
    query: string,
    options?: KnowledgeSearchOptions
  ): Promise<KnowledgeSearchResult[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const limit = Math.min(Math.max(options?.limit ?? 5, 1), 10);
    const cacheKey = `${trimmed.toLowerCase()}::${limit}`;
    const cached = this.searchCache.get(cacheKey);
    if (cached) return cached;

    const url = `${WIKIPEDIA_REST_SEARCH_URL}?q=${encodeURIComponent(trimmed)}&limit=${limit}`;
    const data = await fetchJsonWithTimeout<{ pages?: WikiSearchPage[] }>(
      url,
      options?.signal
    );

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

    this.searchCache.set(cacheKey, results);
    return results;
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
    const normalizedCacheKey = key.toLowerCase();
    const cached = this.topicCache.get(normalizedCacheKey);
    if (cached) return cached;

    if (!signal) {
      const existingInflight = this.inflightTopics.get(normalizedCacheKey);
      if (existingInflight) return existingInflight;
    }

    const requestPromise = (async () => {
      const url = `${WIKIPEDIA_REST_SUMMARY_URL}/${encodeURIComponent(key)}?redirect=true`;
      const data = await fetchJsonWithTimeout<WikiSummaryResponse>(url, signal);

      if (!data || typeof data.title !== 'string') {
        throw new KnowledgeProviderError(
          'INVALID_RESPONSE',
          'Received an incomplete article summary from Wikipedia.'
        );
      }

      const canonicalKey = data.titles?.canonical || key;
      const retrievedAt = new Date().toISOString();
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
      const verifiedImageMeta = rawThumbnailUrl
        ? await fetchVerifiedThumbnailMetadata(canonicalKey, signal)
        : null;
      const thumbnailUrl = verifiedImageMeta ? rawThumbnailUrl : undefined;
      const sourceUrl =
        data.content_urls?.desktop?.page ||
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

      this.topicCache.set(normalizedCacheKey, topic);
      this.topicCache.set(canonicalKey.toLowerCase(), topic);
      return topic;
    })();

    if (!signal) {
      this.inflightTopics.set(normalizedCacheKey, requestPromise);
    }

    try {
      return await requestPromise;
    } finally {
      if (!signal) {
        this.inflightTopics.delete(normalizedCacheKey);
      }
    }
  }
}

export const wikipediaProvider = new WikipediaKnowledgeProvider();
