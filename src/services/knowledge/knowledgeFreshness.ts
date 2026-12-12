/**
 * Delivery metadata for provider knowledge (Stage 3E.5): tagging a result with where it came from, and the single
 * policy that decides what — if anything — the interface says about it.
 *
 * Policy, in one place so every screen agrees:
 *  - `live` and fresh saved copies of ordinary age say nothing. A notice is only worth the user's attention when
 *    the data may be out of date or incomplete.
 *  - A saved copy older than `SAVED_COPY_NOTICE_AFTER_MS` gets a quiet "saved copy · retrieved <date>" tag.
 *  - A stale copy (served because the live request failed) is called out explicitly, with its retrieval date, and
 *    never worded as if it were freshly retrieved.
 *  - Incomplete Wikidata results are always described, whatever their origin.
 */
import type {
  KnowledgeDelivery,
  KnowledgeIncompleteReason,
  KnowledgeOrigin,
  WikidataEnrichmentResult,
} from '../../types/knowledge.ts';

/** A fresh saved copy is only mentioned once it is at least this old. */
export const SAVED_COPY_NOTICE_AFTER_MS = 24 * 60 * 60 * 1000;

/** Returns a copy of `value` tagged with how it was delivered. The original object is never modified. */
export function withDelivery<T extends { delivery?: KnowledgeDelivery }>(
  value: T,
  origin: KnowledgeOrigin,
  retrievedAt: string
): T {
  return { ...value, delivery: { origin, retrievedAt } };
}

export function isStaleDelivery(delivery: KnowledgeDelivery | undefined): boolean {
  return delivery?.origin === 'stale-cache';
}

/**
 * What a derived result learned about the knowledge it was built from (Stage 3E.7). Providers add to it as they
 * serve batch lookups; the enrichment reads it to decide how long its result stays valid and whether any part of it
 * came from an expired saved copy.
 */
export interface FreshnessTrace {
  /** Earliest expiry (epoch ms) among the fresh knowledge used, or `null` while none has been observed. */
  freshUntil: number | null;
  /** Oldest retrieval time (epoch ms) among the expired saved copies used, or `null` when there were none. */
  staleSince: number | null;
}

export function createFreshnessTrace(): FreshnessTrace {
  return { freshUntil: null, staleSince: null };
}

/** Records fresh knowledge that stays valid until `expiresAt`. A missing trace is ignored. */
export function observeFreshKnowledge(
  trace: FreshnessTrace | undefined,
  expiresAt: number
): void {
  if (!trace) return;
  trace.freshUntil =
    trace.freshUntil === null ? expiresAt : Math.min(trace.freshUntil, expiresAt);
}

/** Records an expired saved copy that was retrieved at `retrievedAt`. A missing trace is ignored. */
export function observeStaleKnowledge(
  trace: FreshnessTrace | undefined,
  retrievedAt: number
): void {
  if (!trace) return;
  trace.staleSince =
    trace.staleSince === null ? retrievedAt : Math.min(trace.staleSince, retrievedAt);
}

export interface DateFormatOptions {
  locale?: string;
  timeZone?: string;
}

/** `3 Dec 2026`-style date for a retrieval timestamp, or `null` when the timestamp cannot be read. */
export function formatRetrievalDate(
  retrievedAt: string,
  options: DateFormatOptions = {}
): string | null {
  const time = Date.parse(retrievedAt);
  if (!Number.isFinite(time)) return null;
  try {
    return new Intl.DateTimeFormat(options.locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: options.timeZone,
    }).format(new Date(time));
  } catch {
    return null;
  }
}

export type KnowledgeFreshnessNotice =
  | { kind: 'none' }
  /** A fresh saved copy that is old enough to date. Subtle. */
  | { kind: 'saved'; retrievedAt: string; text: string }
  /** An expired saved copy served because the live request failed. Explicit. */
  | { kind: 'stale'; retrievedAt: string; text: string };

export interface DescribeFreshnessOptions extends DateFormatOptions {
  now?: number;
  /** Who could not be reached, for the stale wording (default: "the source"). */
  source?: string;
}

export function describeKnowledgeFreshness(
  delivery: KnowledgeDelivery | undefined,
  options: DescribeFreshnessOptions = {}
): KnowledgeFreshnessNotice {
  if (!delivery || delivery.origin === 'live') return { kind: 'none' };

  const date = formatRetrievalDate(delivery.retrievedAt, options);

  if (delivery.origin === 'stale-cache') {
    const source = options.source ?? 'the source';
    return {
      kind: 'stale',
      retrievedAt: delivery.retrievedAt,
      text: date
        ? `Showing a saved copy retrieved ${date}. ${capitalize(source)} could not be reached to check for updates.`
        : `Showing a saved copy (retrieval date unknown). ${capitalize(source)} could not be reached to check for updates.`,
    };
  }

  const retrieved = Date.parse(delivery.retrievedAt);
  const now = options.now ?? Date.now();
  if (
    !date ||
    !Number.isFinite(retrieved) ||
    now - retrieved < SAVED_COPY_NOTICE_AFTER_MS
  ) {
    return { kind: 'none' };
  }
  return {
    kind: 'saved',
    retrievedAt: delivery.retrievedAt,
    text: `Saved copy · retrieved ${date}`,
  };
}

function capitalize(text: string): string {
  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);
}

const REASON_TEXT: Record<KnowledgeIncompleteReason, string> = {
  relationships: 'relationships could not be extracted',
  'relationship-labels':
    'some relationship labels could not be loaded, so those relationships are missing',
  classification:
    'type details were unavailable, so the classification may be less specific',
  universe: 'fictional-universe details could not be loaded',
};

export interface KnowledgeNotice {
  text: string;
  /** Trying again could improve what is shown (the source may be reachable by then). */
  retryable: boolean;
}

export interface DescribeNoticeInput extends DateFormatOptions {
  /** Delivery of the topic's Wikipedia summary, if it came from Wikipedia. */
  topicDelivery?: KnowledgeDelivery;
  wikidata?: {
    status: 'idle' | 'loading' | 'unavailable' | 'error' | 'ready';
    data: Pick<
      WikidataEnrichmentResult,
      'partial' | 'incompleteReasons' | 'delivery'
    > | null;
  };
}

function retrievedClause(
  retrievedAt: string | undefined,
  options: DateFormatOptions
): string {
  const date = retrievedAt ? formatRetrievalDate(retrievedAt, options) : null;
  return date ? ` retrieved ${date}` : '';
}

/**
 * The one notice the workspace shows about the knowledge on screen, or `null` when there is nothing worth
 * saying. Completeness comes first (it changes what the graph can be trusted to show), then expired saved
 * copies. Live data and fresh saved copies never produce one.
 */
export function describeKnowledgeNotice(
  input: DescribeNoticeInput
): KnowledgeNotice | null {
  const dateOptions: DateFormatOptions = {
    locale: input.locale,
    timeZone: input.timeZone,
  };
  const wikidata =
    input.wikidata?.status === 'ready' ? input.wikidata.data : null;
  const wikidataStale = isStaleDelivery(wikidata?.delivery);

  if (wikidata?.partial) {
    const base =
      describeIncompleteness(wikidata.incompleteReasons) ??
      'Partial result: some Wikidata details could not be loaded.';
    const suffix = wikidataStale
      ? ` Wikidata details are from a saved copy${retrievedClause(wikidata.delivery?.retrievedAt, dateOptions)}.`
      : '';
    return { text: `${base}${suffix}`, retryable: true };
  }
  if (isStaleDelivery(input.topicDelivery)) {
    return {
      text: `Showing a saved copy of this topic${retrievedClause(input.topicDelivery?.retrievedAt, dateOptions)}. Wikipedia could not be reached to check for updates.`,
      retryable: true,
    };
  }
  if (wikidataStale) {
    return {
      text: `Wikidata details are from a saved copy${retrievedClause(wikidata?.delivery?.retrievedAt, dateOptions)}. Wikidata could not be reached to check for updates.`,
      retryable: true,
    };
  }
  return null;
}

/**
 * One sentence saying what is missing from a partial Wikidata result, or `null` when it is complete. The
 * relationships that are shown are real; this only says the list may not be the whole list.
 */
export function describeIncompleteness(
  reasons: readonly KnowledgeIncompleteReason[] | undefined
): string | null {
  if (!reasons || reasons.length === 0) return null;
  const unique = Array.from(new Set(reasons));
  return `Partial result: ${unique.map((reason) => REASON_TEXT[reason]).join('; ')}.`;
}
