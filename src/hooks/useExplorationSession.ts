import { createContext, useContext } from 'react';
import type { LoreResolvedBundle } from '../services/knowledge/localLoreProvider';
import type { TopicLookupFailure } from '../services/knowledge/topicLookup';
import type { LazyNodeDetailsState } from '../types/explore';
import type {
  GraphConceptNode,
  GraphLayoutMode,
  GraphRelationshipEdge,
  NodeExpansionStatus,
} from '../types/graph';
import type {
  ExplorationPerspective,
  KnowledgeTopic,
  WikidataEnrichmentResult,
} from '../types/knowledge';
import type { GraphCategoryFilter } from '../services/knowledge/graphFilters';

export interface GraphViewportSnapshot {
  x: number;
  y: number;
  zoom: number;
}

export interface ExplorationWorkspaceSnapshot {
  conceptNodes: GraphConceptNode[];
  relationshipEdges: GraphRelationshipEdge[];
  selectedNodeId: string;
  selectedEdgeId: string | null;
  expandedNodeIds: string[];
  lastExpandedNodeId: string | null;
  nodeExpansionStatusMap: Record<string, NodeExpansionStatus>;
  expansionErrors: Record<string, string>;
  expansionNotes: Record<string, string>;
  perspective: ExplorationPerspective;
  categoryFilter: GraphCategoryFilter;
  revealedSpoilerIds: string[];
  spoilerDismissed: boolean;
  focusMode: boolean;
  layoutMode: GraphLayoutMode;
  mobileSheetExpanded: boolean;
  trail: string[];
  lazyDetailsCacheEntries: Array<[string, LazyNodeDetailsState]>;
  panelScrollEntries: Array<[string, number]>;
  journeyScrollEntries: Array<[string, number]>;
  nodePositionsEntries: Array<[string, { x: number; y: number }]>;
  cameraViewport: GraphViewportSnapshot | null;
}

export interface ExplorationSession {
  /** Monotonic generation incremented whenever a new session starts; guards stale async writes. */
  generation: number;
  /** Canonical session key (e.g. `curated:black-holes`, `topic:wiki:...`, `q:Alan Turing:mode:real-world`). */
  sessionKey: string;
  /** URL search string (without leading `?`, or `""`) to restore when returning to bare `/explore`. */
  search: string;
  panelOpen: boolean;
  retrievedTopicState: { key: string; topic: KnowledgeTopic } | null;
  fetchState: {
    completedKey: string | null;
    error: string | null;
    failure: TopicLookupFailure | null;
  };
  wikidataResultState: {
    completedKey: string | null;
    data: WikidataEnrichmentResult | null;
    error: string | null;
  };
  loreBundleState: {
    key: string | null;
    bundle: LoreResolvedBundle | null;
  };
  workspace: ExplorationWorkspaceSnapshot | null;
}

export interface CommittedVisit {
  workspaceKey: string;
  generation: number;
}

export interface ExplorationSessionContextValue {
  getActiveSession: () => ExplorationSession | null;
  saveSession: (session: ExplorationSession) => void;
  updateWorkspaceSnapshot: (
    sessionKey: string,
    generation: number,
    workspace: ExplorationWorkspaceSnapshot
  ) => void;
  updatePanelOpen: (
    sessionKey: string,
    panelOpen: boolean,
    generation?: number
  ) => void;
  nextGeneration: () => number;
  activateVisit: (
    workspaceKey: string,
    resumedSession?: ExplorationSession | null
  ) => CommittedVisit;
  getVisitSnapshot: () => CommittedVisit | null;
  subscribeVisit: (listener: () => void) => () => void;
  clearSession: () => void;
}

export const ExplorationSessionContext =
  createContext<ExplorationSessionContextValue | null>(null);

export function useExplorationSession(): ExplorationSessionContextValue | null {
  return useContext(ExplorationSessionContext);
}
