import { useCallback, useRef, type ReactNode } from 'react';
import {
  ExplorationSessionContext,
  type ExplorationSession,
  type ExplorationWorkspaceSnapshot,
} from '../hooks/useExplorationSession';

/**
 * Holds the active in-app exploration snapshot across route changes (Home, Explore, Trails, Saved, Challenges,
 * Profile) without keeping a hidden React Flow canvas mounted on unrelated routes.
 */
export function ExplorationSessionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const sessionRef = useRef<ExplorationSession | null>(null);
  const generationRef = useRef(0);

  const getActiveSession = useCallback(() => sessionRef.current, []);

  const saveSession = useCallback((session: ExplorationSession) => {
    if (session.generation < generationRef.current) return;
    sessionRef.current = session;
  }, []);

  const updateWorkspaceSnapshot = useCallback(
    (
      sessionKey: string,
      generation: number,
      workspace: ExplorationWorkspaceSnapshot
    ) => {
      const current = sessionRef.current;
      if (
        !current ||
        current.sessionKey !== sessionKey ||
        current.generation !== generation ||
        generation < generationRef.current
      ) {
        return;
      }
      sessionRef.current = { ...current, workspace };
    },
    []
  );

  const updatePanelOpen = useCallback(
    (sessionKey: string, panelOpen: boolean) => {
      const current = sessionRef.current;
      if (!current || current.sessionKey !== sessionKey) return;
      sessionRef.current = { ...current, panelOpen };
    },
    []
  );

  const nextGeneration = useCallback(() => {
    generationRef.current += 1;
    return generationRef.current;
  }, []);

  const clearSession = useCallback(() => {
    generationRef.current += 1;
    sessionRef.current = null;
  }, []);

  return (
    <ExplorationSessionContext.Provider
      value={{
        getActiveSession,
        saveSession,
        updateWorkspaceSnapshot,
        updatePanelOpen,
        nextGeneration,
        clearSession,
      }}
    >
      {children}
    </ExplorationSessionContext.Provider>
  );
}
