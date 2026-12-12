import { useCallback, useState, useSyncExternalStore } from 'react';
import {
  DESKTOP_MEDIA_QUERY,
  readExplorationViewPreferences,
  resolveExplorationView,
  saveExplorationViewPreference,
  viewportClassFor,
  type ExplorationView,
  type ViewportClass,
} from '../utils/explorationView';

function subscribeToViewport(onChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const query = window.matchMedia(DESKTOP_MEDIA_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function readIsDesktop(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
}

/** True at the `md` breakpoint and wider — the same line at which the desktop sidebar takes over. */
export function useIsDesktopViewport(): boolean {
  return useSyncExternalStore(subscribeToViewport, readIsDesktop, () => true);
}

export interface ExplorationViewControls {
  view: ExplorationView;
  /** Records an explicit choice for the current viewport class (mobile and desktop are remembered separately). */
  setView: (view: ExplorationView) => void;
  viewport: ViewportClass;
}

/**
 * The exploration view to show (Graph or Journey) and how to change it. Without an explicit choice for the
 * current viewport class the default applies: Journey on mobile, Graph on desktop.
 */
export function useExplorationView(): ExplorationViewControls {
  const viewport = viewportClassFor(useIsDesktopViewport());
  const [preferences, setPreferences] = useState(() =>
    readExplorationViewPreferences()
  );

  const setView = useCallback(
    (next: ExplorationView) => {
      setPreferences(saveExplorationViewPreference(viewport, next));
    },
    [viewport]
  );

  return {
    view: resolveExplorationView(preferences, viewport),
    setView,
    viewport,
  };
}
