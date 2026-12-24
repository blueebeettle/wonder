/**
 * Centralized external URL validation policy (Stage 3H.2 — W10).
 *
 * Uses strict `URL` parsing and exact-host or properly bounded subdomain checks (never substring
 * matching). Rejects unsafe protocols, embedded credentials, malformed values, deceptive suffixes,
 * and unexpected hosts for restricted resource types.
 */

export type ExternalUrlKind =
  | 'trusted-api'
  | 'wikimedia-article'
  | 'wikimedia-image'
  | 'external-reference';

const TRUSTED_API_HOSTS: ReadonlySet<string> = new Set([
  'en.wikipedia.org',
  'www.wikidata.org',
  'commons.wikimedia.org',
]);

const WIKIMEDIA_ARTICLE_DOMAINS: readonly string[] = [
  'wikipedia.org',
  'wikidata.org',
  'wikimedia.org',
];

const WIKIMEDIA_IMAGE_HOSTS: ReadonlySet<string> = new Set([
  'upload.wikimedia.org',
  'thumb.wikimedia.org',
  'commons.wikimedia.org',
]);

/**
 * Matches either the exact domain or a properly bounded subdomain (e.g. `en.wikipedia.org` matches
 * `wikipedia.org`, whereas `wikipedia.org.evil.com` and `evilwikipedia.org` do not).
 */
function matchesDomainOrSubdomain(hostname: string, domain: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === domain || lower.endsWith(`.${domain}`);
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Validates and normalizes an external URL against a resource-specific policy.
 * Returns the canonical HTTPS URL string, or `undefined` if rejected.
 */
export function validateExternalUrl(
  raw: unknown,
  kind: ExternalUrlKind,
  options?: { allowProtocolRelative?: boolean }
): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let value = raw.trim();
  if (value.length === 0) return undefined;

  // Reject control characters inside URLs
  if (hasControlChar(value)) return undefined;

  if (options?.allowProtocolRelative && value.startsWith('//')) {
    // Reject triple-slash or backslash-confused protocol-relative forms (`///evil`, `//\evil`)
    if (value.startsWith('///') || value.startsWith('//\\')) return undefined;
    value = `https:${value}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return undefined;
  }

  if (parsed.protocol !== 'https:') return undefined;
  if (parsed.username !== '' || parsed.password !== '') return undefined;

  const host = parsed.hostname.toLowerCase();
  if (!host) return undefined;

  switch (kind) {
    case 'trusted-api':
      return TRUSTED_API_HOSTS.has(host) ? parsed.toString() : undefined;

    case 'wikimedia-article':
      return WIKIMEDIA_ARTICLE_DOMAINS.some((domain) =>
        matchesDomainOrSubdomain(host, domain)
      )
        ? parsed.toString()
        : undefined;

    case 'wikimedia-image':
      return WIKIMEDIA_IMAGE_HOSTS.has(host) ? parsed.toString() : undefined;

    case 'external-reference':
      return parsed.toString();
  }
}

export function validateWikimediaArticleUrl(raw: unknown): string | undefined {
  return validateExternalUrl(raw, 'wikimedia-article');
}

export function validateWikimediaImageUrl(raw: unknown): string | undefined {
  return validateExternalUrl(raw, 'wikimedia-image', {
    allowProtocolRelative: true,
  });
}

export function validateExternalReferenceUrl(raw: unknown): string | undefined {
  return validateExternalUrl(raw, 'external-reference');
}
