/**
 * Which exploration view (Graph or Journey) to show, and how the explicit choice is remembered.
 *
 * - Default: Journey on a mobile-width viewport, Graph on desktop.
 * - An explicit choice is remembered separately for mobile and desktop, so picking Graph on a phone does not
 *   change what a laptop opens, and vice versa.
 * - The preference lives under its own key (`wonder.explorationView`) and never touches the existing `rh.*` keys.
 * - Stored data is validated: anything unexpected is ignored (falling back to the defaults) rather than trusted.
 *
 * "Mobile" follows the app's existing responsive convention: the Tailwind `md` breakpoint (768px) is where the
 * sidebar becomes static, so anything narrower is mobile.
 */

export type ExplorationView = 'graph' | 'journey';
export type ViewportClass = 'mobile' | 'desktop';

export const EXPLORATION_VIEW_STORAGE_KEY = 'wonder.explorationView';
export const EXPLORATION_VIEW_STORAGE_VERSION = 1;

/** Matches Tailwind's `md:` — the width at which the desktop shell (static sidebar) takes over. */
export const DESKTOP_MEDIA_QUERY = '(min-width: 768px)';

export const DEFAULT_EXPLORATION_VIEW: Readonly<Record<ViewportClass, ExplorationView>> = {
  mobile: 'journey',
  desktop: 'graph',
};

export interface ExplorationViewPreferences {
  mobile?: ExplorationView;
  desktop?: ExplorationView;
}

/** The slice of `Storage` this module needs, so tests can supply a plain object. */
export interface PreferenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function isExplorationView(value: unknown): value is ExplorationView {
  return value === 'graph' || value === 'journey';
}

/** Parses stored text into preferences. Anything malformed, foreign or from another version yields none. */
export function parseExplorationViewPreferences(
  raw: string | null | undefined
): ExplorationViewPreferences {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
  const record = parsed as Record<string, unknown>;
  if (record.version !== EXPLORATION_VIEW_STORAGE_VERSION) return {};

  const preferences: ExplorationViewPreferences = {};
  if (isExplorationView(record.mobile)) preferences.mobile = record.mobile;
  if (isExplorationView(record.desktop)) preferences.desktop = record.desktop;
  return preferences;
}

export function serializeExplorationViewPreferences(
  preferences: ExplorationViewPreferences
): string {
  const payload: Record<string, unknown> = {
    version: EXPLORATION_VIEW_STORAGE_VERSION,
  };
  if (preferences.mobile) payload.mobile = preferences.mobile;
  if (preferences.desktop) payload.desktop = preferences.desktop;
  return JSON.stringify(payload);
}

/** The view to show: the explicit choice for this viewport class, otherwise the default for it. */
export function resolveExplorationView(
  preferences: ExplorationViewPreferences,
  viewport: ViewportClass
): ExplorationView {
  return preferences[viewport] ?? DEFAULT_EXPLORATION_VIEW[viewport];
}

export function viewportClassFor(isDesktopWidth: boolean): ViewportClass {
  return isDesktopWidth ? 'desktop' : 'mobile';
}

/** The browser's localStorage, or `null` where it is unavailable (private mode, disabled storage, SSR). */
export function getBrowserPreferenceStorage(): PreferenceStorage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readExplorationViewPreferences(
  storage: PreferenceStorage | null | undefined = getBrowserPreferenceStorage()
): ExplorationViewPreferences {
  if (!storage) return {};
  try {
    return parseExplorationViewPreferences(
      storage.getItem(EXPLORATION_VIEW_STORAGE_KEY)
    );
  } catch {
    return {};
  }
}

/**
 * Remembers an explicit choice for one viewport class, keeping the other class's choice as it was. Returns the
 * resulting preferences; a storage failure never throws (the choice then lasts only for this page view).
 */
export function saveExplorationViewPreference(
  viewport: ViewportClass,
  view: ExplorationView,
  storage: PreferenceStorage | null | undefined = getBrowserPreferenceStorage()
): ExplorationViewPreferences {
  const next: ExplorationViewPreferences = {
    ...readExplorationViewPreferences(storage),
    [viewport]: view,
  };
  if (!storage) return next;
  try {
    storage.setItem(
      EXPLORATION_VIEW_STORAGE_KEY,
      serializeExplorationViewPreferences(next)
    );
  } catch {
    // Quota or privacy-mode failure: keep working with the in-memory choice.
  }
  return next;
}
