import { useCallback, useRef, type ReactNode } from 'react';
import {
  ExplorationSessionContext,
  type CommittedVisit,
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
  const visitRef = useRef<CommittedVisit | null>(null);
  const visitListenersRef = useRef<Set<() => void>>(new Set());

  const notifyVisitListeners = useCallback(() => {
    for (const listener of visitListenersRef.current) {
      listener();
    }
  }, []);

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
    (sessionKey: string, panelOpen: boolean, generation?: number) => {
      const current = sessionRef.current;
      if (!current || current.sessionKey !== sessionKey) return;
      if (
        generation !== undefined &&
        (current.generation !== generation ||
          generation < generationRef.current)
      ) {
        return;
      }
      sessionRef.current = { ...current, panelOpen };
    },
    []
  );

  const nextGeneration = useCallback(() => {
    generationRef.current += 1;
    return generationRef.current;
  }, []);

  const activateVisit = useCallback(
    (
      workspaceKey: string,
      resumedSession?: ExplorationSession | null
    ): CommittedVisit => {
      if (visitRef.current?.workspaceKey === workspaceKey) {
        return visitRef.current;
      }
      const nextGen =
        visitRef.current === null &&
        resumedSession &&
        resumedSession.sessionKey === workspaceKey
          ? resumedSession.generation
          : (() => {
              generationRef.current += 1;
              return generationRef.current;
            })();
      const committed: CommittedVisit = { workspaceKey, generation: nextGen };
      visitRef.current = committed;
      notifyVisitListeners();
      return committed;
    },
    [notifyVisitListeners]
  );

  const getVisitSnapshot = useCallback(() => visitRef.current, []);

  const subscribeVisit = useCallback((listener: () => void) => {
    visitListenersRef.current.add(listener);
    return () => {
      visitListenersRef.current.delete(listener);
    };
  }, []);

  const clearSession = useCallback(() => {
    generationRef.current += 1;
    sessionRef.current = null;
    visitRef.current = null;
    notifyVisitListeners();
  }, [notifyVisitListeners]);

  return (
    <ExplorationSessionContext.Provider
      value={{
        getActiveSession,
        saveSession,
        updateWorkspaceSnapshot,
        updatePanelOpen,
        nextGeneration,
        activateVisit,
        getVisitSnapshot,
        subscribeVisit,
        clearSession,
      }}
    >
      {children}
    </ExplorationSessionContext.Provider>
  );
}
