import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  Info,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { ExplorationViewSwitch } from '../components/ExplorationViewSwitch';
import {
  useExplorationSession,
  type ExplorationSession,
  type ExplorationWorkspaceSnapshot,
  type GraphViewportSnapshot,
} from '../hooks/useExplorationSession';
import { JourneyView } from '../components/journey/JourneyView';
import { KnowledgeGraphCanvas } from '../components/graph/KnowledgeGraphCanvas';
import {
  TopicInfoPanel,
  type LazyNodeDetailsState,
  type WikidataPanelState,
} from '../components/graph/TopicInfoPanel';
import { getGraphDatasetForTopic } from '../data/graphs';
import { SAMPLE_TOPICS } from '../data/topics';
import { TopicLookupRecovery } from '../components/TopicLookupRecovery';
import { useExplorationView } from '../hooks/useExplorationView';
import { useLocalStorage } from '../hooks/useLocalStorage';
import {
  applyAsyncExpansionResult,
  buildUnifiedTopicDataset,
  mergeDatasetEnrichmentIntoWorkspaceState,
} from '../services/knowledge/exploreEngine';
import { DEFAULT_GRAPH_LIMITS } from '../services/knowledge/graphAdapter';
import {
  buildConnectedEntries,
  CATEGORY_FILTER_LABELS,
  filterGraphByPerspectiveAndCategory,
  getAvailableCategoryFilters,
  type GraphCategoryFilter,
} from '../services/knowledge/graphFilters';
import { describeKnowledgeNotice } from '../services/knowledge/knowledgeFreshness';
import { preserveReviewedSummary } from '../services/knowledge/knowledgeMerger';
import { groupEquivalentRelationships } from '../services/knowledge/relationshipGrouping';
import { getVerifiedWikidataId } from '../services/knowledge/graphIdentity';
import { KnowledgeProviderError } from '../services/knowledge/KnowledgeProvider';
import {
  localLoreProvider,
  type LoreResolvedBundle,
} from '../services/knowledge/localLoreProvider';
import {
  computeHiddenSpoilerIds,
  DEFAULT_SPOILER_POLICY,
  resolveExplorationNarrativeContext,
  shouldHideSpoiler,
  SPOILER_POLICY_OPTIONS,
} from '../services/knowledge/spoilerPolicy';
import {
  classifyLookupError,
  findCuratedAlternatives,
  lookupTopicWithRecovery,
  type TopicLookupFailure,
} from '../services/knowledge/topicLookup';
import { resolveNodeIdentityAndDetails } from '../services/knowledge/topicResolver';
import { enrichTopicWithWikidata } from '../services/knowledge/wikidataEnrichment';
import { wikipediaProvider } from '../services/knowledge/wikipediaProvider';
import { HIDDEN_TOPIC_TITLE } from '../services/knowledge/journeyModel';
import type { DiscoveryMode } from '../types/discovery';
import type {
  GraphConceptNode,
  GraphLayoutMode,
  GraphRelationshipEdge,
  KnowledgeGraphDataset,
  NodeExpansionStatus,
} from '../types/graph';
import type {
  ContentMode,
  ExplorationPerspective,
  KnowledgeTopic,
  SpoilerPolicy,
  WikidataEnrichmentResult,
} from '../types/knowledge';
import {
  createTrail,
  goBack,
  jumpToIndex,
  resolveTrail,
  returnToRoot,
  visitTopic,
} from '../utils/journeyTrail';
import { computeFocusGraph } from '../utils/graphFocus';

/**
 * Touch-friendly sizing for the shared filter / topic controls: at least 44px tall on mobile and tablet,
 * compact on desktop (1024px+) where controls keep their original density.
 */
const TOUCH_CONTROL =
  'inline-flex min-h-11 items-center justify-center lg:min-h-0';

interface ExploreWorkspaceProps {
  headerTitle: string;
  headerMode: ContentMode;
  headerModeLabel?: string;
  dataset: KnowledgeGraphDataset;
  knowledgeTopic: KnowledgeTopic | null;
  wikidataState: WikidataPanelState;
  allowDynamicExpansion: boolean;
  activeCuratedId: string | null;
  noticeText: string | null;
  /** Retrying could improve what the notice describes (an expired saved copy, or a partial result). */
  noticeRetryable?: boolean;
  isLoading: boolean;
  loadError: string | null;
  onRetry: () => void;
  panelOpen: boolean;
  onTogglePanel: () => void;
  onOpenPanel: () => void;
  onClosePanel: () => void;
  onSelectCuratedTopic: (topicId: string) => void;
  initialSnapshot?: ExplorationWorkspaceSnapshot | null;
  onPersistWorkspace?: (snapshot: ExplorationWorkspaceSnapshot) => void;
  hasLoreBundle?: boolean;
}

const PARTIAL_EXPANSION_MESSAGE =
  'Some Wikidata details could not be loaded, so connections for this topic may be missing. Try again when Wikidata can be reached.';
const PARTIAL_EXPANSION_NOTE =
  'Partial result: some Wikidata details could not be loaded, so more connections may exist.';

function getHeaderBadge(mode: ContentMode, customLabel?: string) {
  if (mode === 'fictional') {
    return {
      label: customLabel || 'Fictional',
      className: 'bg-[#8B7CF6]/15 text-[#A89CF8]',
    };
  }
  if (mode === 'real-world') {
    return {
      label: customLabel || 'Real World',
      className: 'bg-[#38BDF8]/12 text-[#7DD3FC]',
    };
  }
  return {
    label: customLabel || 'Unconfirmed',
    className: 'bg-white/[0.08] text-[#D1D5DB]',
  };
}

export function ExploreWorkspace({
  headerTitle,
  headerMode,
  headerModeLabel,
  dataset,
  knowledgeTopic,
  wikidataState,
  allowDynamicExpansion,
  activeCuratedId,
  noticeText,
  noticeRetryable = false,
  isLoading,
  loadError,
  onRetry,
  panelOpen,
  onTogglePanel,
  onOpenPanel,
  onClosePanel,
  onSelectCuratedTopic,
  initialSnapshot = null,
  onPersistWorkspace,
  hasLoreBundle = false,
}: ExploreWorkspaceProps) {
  const [conceptNodes, setConceptNodes] = useState<GraphConceptNode[]>(
    () => initialSnapshot?.conceptNodes ?? dataset.initialNodes
  );
  const [relationshipEdges, setRelationshipEdges] = useState<
    GraphRelationshipEdge[]
  >(() => initialSnapshot?.relationshipEdges ?? dataset.initialEdges);
  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    () => initialSnapshot?.selectedNodeId ?? dataset.rootTopicId
  );
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(
    () => initialSnapshot?.selectedEdgeId ?? null
  );
  const [expandedNodeIds, setExpandedNodeIds] = useState<string[]>(
    () => initialSnapshot?.expandedNodeIds ?? []
  );
  const [lastExpandedNodeId, setLastExpandedNodeId] = useState<string | null>(
    () => initialSnapshot?.lastExpandedNodeId ?? null
  );
  const [nodeExpansionStatusMap, setNodeExpansionStatusMap] = useState<
    Record<string, NodeExpansionStatus>
  >(() => {
    const saved = initialSnapshot?.nodeExpansionStatusMap;
    if (!saved) return {};
    const normalized: Record<string, NodeExpansionStatus> = {};
    for (const [id, status] of Object.entries(saved)) {
      // Interrupted in-flight expansions are aborted on unmount; never restore a stuck 'loading' state.
      normalized[id] = status === 'loading' ? 'unexpanded' : status;
    }
    return normalized;
  });
  const [expansionErrors, setExpansionErrors] = useState<
    Record<string, string>
  >(() => initialSnapshot?.expansionErrors ?? {});
  /** Per node: its connections were expanded from a partial Wikidata result, so some may be missing. */
  const [expansionNotes, setExpansionNotes] = useState<
    Record<string, string>
  >(() => initialSnapshot?.expansionNotes ?? {});
  const [perspective, setPerspective] = useState<ExplorationPerspective>(
    () => initialSnapshot?.perspective ?? 'all'
  );
  const [categoryFilter, setCategoryFilter] = useState<GraphCategoryFilter>(
    () => initialSnapshot?.categoryFilter ?? 'all'
  );
  const [spoilerPolicy, setSpoilerPolicy] = useLocalStorage<SpoilerPolicy>(
    'rh.spoilerPolicy',
    DEFAULT_SPOILER_POLICY
  );
  const [revealedSpoilerIds, setRevealedSpoilerIds] = useState<Set<string>>(
    () => new Set(initialSnapshot?.revealedSpoilerIds ?? [])
  );
  const [spoilerDismissed, setSpoilerDismissed] = useState(
    () => initialSnapshot?.spoilerDismissed ?? false
  );

  // Journey / Graph: only a presentation choice. Both views read the state below, which this component owns, so
  // switching never resets, re-fetches or cancels anything.
  const { view, setView } = useExplorationView();
  // The canvas is created the first time the Graph is shown and then kept (hidden, not unmounted) while Journey is
  // shown, so its layout, dragged positions and camera survive a round trip.
  const [graphMounted, setGraphMounted] = useState(view === 'graph');
  if (view === 'graph' && !graphMounted) setGraphMounted(true);
  const renderGraph = graphMounted || view === 'graph';
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(() => {
    if (initialSnapshot) return initialSnapshot.focusMode;
    return typeof window !== 'undefined' ? window.innerWidth < 768 : false;
  });
  const [layoutMode, setLayoutMode] = useState<GraphLayoutMode>(
    () => initialSnapshot?.layoutMode ?? 'standard'
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mobileSheetExpanded, setMobileSheetExpanded] = useState(
    () => initialSnapshot?.mobileSheetExpanded ?? false
  );
  /** The path of topics walked so far (root first). Shared: graph selections extend it too. */
  const [trail, setTrail] = useState<string[]>(
    () => initialSnapshot?.trail ?? createTrail(dataset.rootTopicId)
  );
  const journeyScrollPositionsRef = useRef<Map<string, number>>(
    new Map(initialSnapshot?.journeyScrollEntries ?? [])
  );

  const [lazyNodeDetails, setLazyNodeDetails] =
    useState<LazyNodeDetailsState | null>(null);
  const lazyDetailsCacheRef = useRef<Map<string, LazyNodeDetailsState>>(
    new Map(initialSnapshot?.lazyDetailsCacheEntries ?? [])
  );
  const panelScrollPositionsRef = useRef<Map<string, number>>(
    new Map(initialSnapshot?.panelScrollEntries ?? [])
  );
  const initialNodePositions = useMemo(
    () =>
      initialSnapshot && initialSnapshot.nodePositionsEntries.length > 0
        ? new Map(initialSnapshot.nodePositionsEntries)
        : undefined,
    // Only read on mount for this workspace instance
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const initialViewport = useMemo(
    () => initialSnapshot?.cameraViewport ?? null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const nodePositionsRef = useRef<Map<string, { x: number; y: number }>>(
    new Map(initialSnapshot?.nodePositionsEntries ?? [])
  );
  const cameraViewportRef = useRef<GraphViewportSnapshot | null>(
    initialSnapshot?.cameraViewport ?? null
  );
  const activeSelectionRef = useRef<string>(
    initialSnapshot?.selectedNodeId ?? dataset.rootTopicId
  );
  const workspaceGenerationRef = useRef(0);
  const inFlightExpansionsRef = useRef<Set<string>>(new Set());
  const lazyAbortRef = useRef<AbortController | null>(null);
  const nodesRef = useRef<GraphConceptNode[]>(conceptNodes);
  const edgesRef = useRef<GraphRelationshipEdge[]>(relationshipEdges);

  useEffect(() => {
    nodesRef.current = conceptNodes;
    edgesRef.current = relationshipEdges;
  }, [conceptNodes, relationshipEdges]);

  const buildWorkspaceSnapshot = useCallback(
    (): ExplorationWorkspaceSnapshot => ({
      conceptNodes: nodesRef.current,
      relationshipEdges: edgesRef.current,
      selectedNodeId,
      selectedEdgeId,
      expandedNodeIds,
      lastExpandedNodeId,
      nodeExpansionStatusMap,
      expansionErrors,
      expansionNotes,
      perspective,
      categoryFilter,
      revealedSpoilerIds: [...revealedSpoilerIds],
      spoilerDismissed,
      focusMode,
      layoutMode,
      mobileSheetExpanded,
      trail,
      lazyDetailsCacheEntries: [...lazyDetailsCacheRef.current.entries()],
      panelScrollEntries: [...panelScrollPositionsRef.current.entries()],
      journeyScrollEntries: [...journeyScrollPositionsRef.current.entries()],
      nodePositionsEntries: [...nodePositionsRef.current.entries()],
      cameraViewport: cameraViewportRef.current,
    }),
    [
      selectedNodeId,
      selectedEdgeId,
      expandedNodeIds,
      lastExpandedNodeId,
      nodeExpansionStatusMap,
      expansionErrors,
      expansionNotes,
      perspective,
      categoryFilter,
      revealedSpoilerIds,
      spoilerDismissed,
      focusMode,
      layoutMode,
      mobileSheetExpanded,
      trail,
    ]
  );

  const buildSnapshotRef = useRef(buildWorkspaceSnapshot);
  useEffect(() => {
    buildSnapshotRef.current = buildWorkspaceSnapshot;
  }, [buildWorkspaceSnapshot]);

  useEffect(() => {
    onPersistWorkspace?.(buildWorkspaceSnapshot());
  }, [buildWorkspaceSnapshot, conceptNodes, relationshipEdges, onPersistWorkspace]);

  const handlePersistGraphState = useCallback(
    (state: {
      positions: Map<string, { x: number; y: number }>;
      viewport: GraphViewportSnapshot | null;
    }) => {
      nodePositionsRef.current = state.positions;
      cameraViewportRef.current = state.viewport;
      onPersistWorkspace?.(buildSnapshotRef.current());
    },
    [onPersistWorkspace]
  );

  useEffect(() => {
    const abortRef = lazyAbortRef;
    const inFlightRef = inFlightExpansionsRef;
    return () => {
      onPersistWorkspace?.(buildSnapshotRef.current());
      workspaceGenerationRef.current += 1;
      abortRef.current?.abort();
      inFlightRef.current.clear();
    };
  }, [onPersistWorkspace]);

  // Merge incoming asynchronous root enrichment without resetting user state
  useEffect(() => {
    const merged = mergeDatasetEnrichmentIntoWorkspaceState({
      currentNodes: nodesRef.current,
      currentEdges: edgesRef.current,
      incomingDataset: dataset,
    });
    nodesRef.current = merged.nodes;
    edgesRef.current = merged.edges;
    setConceptNodes(merged.nodes);
    setRelationshipEdges(merged.edges);
  }, [dataset]);

  const loadLazyDetailsForNode = useCallback(
    async (nodeId: string, forceRetry = false, ignoreHidden = false) => {
      // Clearing the selection (a click on the graph background) is not a topic: the last topic's details, and any
      // load still in flight for it, are left alone so Journey can keep showing it.
      if (!nodeId) return;
      activeSelectionRef.current = nodeId;
      lazyAbortRef.current?.abort();

      if (!allowDynamicExpansion || nodeId === dataset.rootTopicId) {
        setLazyNodeDetails(null);
        return;
      }

      const targetNode = nodesRef.current.find((n) => n.id === nodeId);
      const narrative = resolveExplorationNarrativeContext({
        headerMode,
        remoteClassification: wikidataState.data?.classification,
        dataset,
        conceptNodes: nodesRef.current,
        relationshipEdges: edgesRef.current,
        hasLoreBundle,
        knowledgeTopic,
      });
      const isNodeHidden =
        targetNode !== undefined &&
        shouldHideSpoiler({
          spoilerStatus: targetNode.spoilerStatus,
          policy: spoilerPolicy,
          isMythological: narrative.isMythological,
          isIndividuallyRevealed: revealedSpoilerIds.has(nodeId),
          isFictionalContext: narrative.isSpoilerContext,
        });
      if (!targetNode || (!ignoreHidden && isNodeHidden)) {
        setLazyNodeDetails(null);
        return;
      }

      if (!forceRetry) {
        const cached = lazyDetailsCacheRef.current.get(nodeId);
        if (cached) {
          setLazyNodeDetails(cached);
          return;
        }
      }

      const controller = new AbortController();
      lazyAbortRef.current = controller;
      const gen = workspaceGenerationRef.current;

      setLazyNodeDetails({ nodeId, status: 'loading' });

      try {
        const resolved = await resolveNodeIdentityAndDetails({
          node: targetNode,
          signal: controller.signal,
          enrich: false,
        });

        if (
          controller.signal.aborted ||
          activeSelectionRef.current !== nodeId ||
          workspaceGenerationRef.current !== gen
        ) {
          return;
        }

        // Update node metadata in place when canonical identity or Wikipedia summary is resolved
        if (resolved.wikidataId || resolved.wikiTopic) {
          const wikipediaSource =
            resolved.wikiTopic?.sources.find((s) => s.provider === 'wikipedia') ??
            resolved.wikiTopic?.sources[0];
          const updatedNodes = nodesRef.current.map((n) => {
            if (n.id !== nodeId) return n;
            return {
              ...n,
              wikidataId: resolved.wikidataId ?? n.wikidataId,
              reviewedSummary: preserveReviewedSummary(n),
              summary: resolved.wikiTopic?.summary ?? n.summary,
              summarySource: wikipediaSource ?? n.summarySource,
              entitySource: resolved.wikidataUrl
                ? {
                    id: `wikidata:${resolved.wikidataId}`,
                    provider: 'wikidata' as const,
                    title: n.title,
                    url: resolved.wikidataUrl,
                    retrievedAt: new Date().toISOString(),
                    license: 'CC0 1.0',
                    licenseUrl:
                      'https://creativecommons.org/publicdomain/zero/1.0/',
                  }
                : n.entitySource,
            };
          });
          nodesRef.current = updatedNodes;
          setConceptNodes(updatedNodes);
        }

        if (resolved.status === 'disambiguation') {
          const disambigState: LazyNodeDetailsState = {
            nodeId,
            status: 'disambiguation',
            topic: resolved.wikiTopic,
            note: resolved.note,
          };
          lazyDetailsCacheRef.current.set(nodeId, disambigState);
          setLazyNodeDetails(disambigState);
          return;
        }

        if (resolved.status === 'unresolved') {
          const unresolvedState: LazyNodeDetailsState = {
            nodeId,
            status: 'unresolved',
            note: resolved.note,
          };
          lazyDetailsCacheRef.current.set(nodeId, unresolvedState);
          setLazyNodeDetails(unresolvedState);
          return;
        }

        if (resolved.status === 'wikidata-only') {
          const wikidataOnly: LazyNodeDetailsState = {
            nodeId,
            status: 'wikidata-only',
            wikidataDescription: resolved.wikidataDescription,
            wikidataUrl: resolved.wikidataUrl,
          };
          lazyDetailsCacheRef.current.set(nodeId, wikidataOnly);
          setLazyNodeDetails(wikidataOnly);
          return;
        }

        const readyState: LazyNodeDetailsState = {
          nodeId,
          status: 'ready',
          topic: resolved.wikiTopic,
          wikidataDescription: resolved.wikidataDescription,
          wikidataUrl: resolved.wikidataUrl,
        };
        lazyDetailsCacheRef.current.set(nodeId, readyState);
        setLazyNodeDetails(readyState);
      } catch (error) {
        if (
          controller.signal.aborted ||
          activeSelectionRef.current !== nodeId ||
          workspaceGenerationRef.current !== gen ||
          (error instanceof KnowledgeProviderError && error.code === 'ABORTED')
        ) {
          return;
        }
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to load details for this node.';
        setLazyNodeDetails({
          nodeId,
          status: 'error',
          error: message,
        });
      }
    },
    [
      allowDynamicExpansion,
      dataset,
      headerMode,
      wikidataState.data?.classification,
      hasLoreBundle,
      knowledgeTopic,
      spoilerPolicy,
      revealedSpoilerIds,
    ]
  );

  /** Selects a topic (and loads its details) without touching the trail — used when moving along the trail. */
  const selectTopicInPlace = useCallback(
    (nodeId: string) => {
      setSelectedEdgeId(null);
      setSelectedNodeId(nodeId);
      void loadLazyDetailsForNode(nodeId);
    },
    [loadLazyDetailsForNode]
  );

  /** Selecting a topic from either view: it becomes the selection and the newest step of the trail. */
  const handleSelectNode = useCallback(
    (nodeId: string) => {
      selectTopicInPlace(nodeId);
      // The canvas reports an empty id when the background is clicked (a deselect, not a visit).
      if (nodeId) {
        setTrail((prev) => visitTopic(prev, nodeId));
        if (
          view === 'graph' &&
          typeof window !== 'undefined' &&
          window.innerWidth < 1024
        ) {
          onOpenPanel();
        }
      }
    },
    [selectTopicInPlace, view, onOpenPanel]
  );

  const handleSelectEdge = useCallback(
    (edgeId: string | null) => {
      setSelectedEdgeId(edgeId);
      if (
        edgeId &&
        typeof window !== 'undefined' &&
        window.innerWidth < 1024
      ) {
        onOpenPanel();
        setMobileSheetExpanded(true);
      }
    },
    [onOpenPanel]
  );

  const handleExpandNode = useCallback(
    async (nodeId: string) => {
      const staticExpansion = dataset.expansions[nodeId] ?? null;
      if (!allowDynamicExpansion && !staticExpansion) return;

      const targetNode = nodesRef.current.find((n) => n.id === nodeId);
      if (!targetNode) return;

      if (inFlightExpansionsRef.current.has(nodeId)) return;

      const currentStatus = nodeExpansionStatusMap[nodeId] ?? 'unexpanded';
      if (
        currentStatus === 'loading' ||
        currentStatus === 'expanded' ||
        currentStatus === 'exhausted'
      ) {
        return;
      }

      if (nodesRef.current.length >= DEFAULT_GRAPH_LIMITS.hardMaxNodes) {
        return;
      }

      const gen = workspaceGenerationRef.current;
      inFlightExpansionsRef.current.add(nodeId);
      setNodeExpansionStatusMap((prev) => ({ ...prev, [nodeId]: 'loading' }));
      setExpansionErrors((prev) => {
        const next = { ...prev };
        delete next[nodeId];
        return next;
      });
      setExpansionNotes((prev) => {
        if (!(nodeId in prev)) return prev;
        const next = { ...prev };
        delete next[nodeId];
        return next;
      });

      try {
        // 1. Check local lore pack expansion first (works 100% offline)
        const loreLookupId =
          targetNode.loreEntityId ??
          getVerifiedWikidataId(nodeId, targetNode.wikidataId) ??
          nodeId;
        const loreBundle = await localLoreProvider
          .resolveEntityBundle(loreLookupId)
          .catch(() => null);

        // 2. Resolve canonical identity & Wikidata enrichment if dynamic expansion is enabled
        let resolvedEnrichment: WikidataEnrichmentResult | null = null;
        let resolvedWikiTopic: KnowledgeTopic | undefined;
        let networkError: unknown = null;

        if (allowDynamicExpansion) {
          try {
            const resolved = await resolveNodeIdentityAndDetails({
              node: targetNode,
              enrich: true,
            });
            resolvedEnrichment = resolved.enrichment ?? null;
            resolvedWikiTopic = resolved.wikiTopic;
          } catch (err) {
            networkError = err;
          }
        }

        // Discard stale async results if graph was reset or unmounted
        if (workspaceGenerationRef.current !== gen) {
          return;
        }

        const hasOfflineSeed =
          Boolean(staticExpansion) ||
          Boolean(loreBundle && loreBundle.relationships.length > 0);
        if (networkError && !hasOfflineSeed) {
          throw networkError;
        }

        // Commit atomically against the latest nodesRef/edgesRef so concurrent expansions never overwrite each other
        const applied = applyAsyncExpansionResult({
          currentNodes: nodesRef.current,
          currentEdges: edgesRef.current,
          sourceNodeId: nodeId,
          staticExpansion,
          loreBundle,
          wikidataEnrichment: resolvedEnrichment,
          limits: DEFAULT_GRAPH_LIMITS,
        });

        let finalNodes = applied.nodes;
        if (resolvedWikiTopic) {
          const wikiSource =
            resolvedWikiTopic.sources.find((s) => s.provider === 'wikipedia') ??
            resolvedWikiTopic.sources[0];
          finalNodes = finalNodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  reviewedSummary: preserveReviewedSummary(n),
                  summary: resolvedWikiTopic?.summary ?? n.summary,
                  summarySource: wikiSource ?? n.summarySource,
                  wikidataId: resolvedWikiTopic?.wikidataId ?? n.wikidataId,
                }
              : n
          );
        }

        nodesRef.current = finalNodes;
        edgesRef.current = applied.edges;

        setLastExpandedNodeId(nodeId);
        setConceptNodes(finalNodes);
        setRelationshipEdges(applied.edges);

        // A partial Wikidata result must not be read as "nothing more to find": with nothing added the node stays
        // retryable, and with something added it says that more connections may be missing.
        const partialExpansion = Boolean(resolvedEnrichment?.partial);
        if (applied.addedCount === 0 && partialExpansion) {
          setNodeExpansionStatusMap((prev) => ({ ...prev, [nodeId]: 'failed' }));
          setExpansionErrors((prev) => ({
            ...prev,
            [nodeId]: PARTIAL_EXPANSION_MESSAGE,
          }));
        } else if (applied.addedCount === 0) {
          setNodeExpansionStatusMap((prev) => ({
            ...prev,
            [nodeId]: 'exhausted',
          }));
        } else {
          setExpandedNodeIds((prev) =>
            prev.includes(nodeId) ? prev : [...prev, nodeId]
          );
          setNodeExpansionStatusMap((prev) => ({
            ...prev,
            [nodeId]: 'expanded',
          }));
          if (partialExpansion) {
            setExpansionNotes((prev) => ({
              ...prev,
              [nodeId]: PARTIAL_EXPANSION_NOTE,
            }));
          }
        }
      } catch (error) {
        if (workspaceGenerationRef.current !== gen) return;
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to expand connections right now.';
        setNodeExpansionStatusMap((prev) => ({ ...prev, [nodeId]: 'failed' }));
        setExpansionErrors((prev) => ({ ...prev, [nodeId]: message }));
      } finally {
        inFlightExpansionsRef.current.delete(nodeId);
      }
    },
    [dataset.expansions, allowDynamicExpansion, nodeExpansionStatusMap]
  );

  const handleResetGraph = useCallback(() => {
    workspaceGenerationRef.current += 1;
    inFlightExpansionsRef.current.clear();
    lazyAbortRef.current?.abort();
    nodesRef.current = dataset.initialNodes;
    edgesRef.current = dataset.initialEdges;
    setConceptNodes(dataset.initialNodes);
    setRelationshipEdges(dataset.initialEdges);
    setSelectedNodeId(dataset.rootTopicId);
    activeSelectionRef.current = dataset.rootTopicId;
    setSelectedEdgeId(null);
    setExpandedNodeIds([]);
    setLastExpandedNodeId(null);
    setNodeExpansionStatusMap({});
    setExpansionErrors({});
    setLazyNodeDetails(null);
    setLayoutMode('standard');
    setTrail(createTrail(dataset.rootTopicId));
  }, [dataset]);

  const selectedNode = useMemo(
    () =>
      conceptNodes.find((n) => n.id === selectedNodeId) ??
      conceptNodes[0] ??
      dataset.initialNodes[0],
    [conceptNodes, selectedNodeId, dataset.initialNodes]
  );

  // Presentation layer: identical/equivalent claims (e.g. "created by" + "author" + "author") become one
  // visual relationship that keeps every original claim as evidence. Stored edges are never modified.
  const displayEdges = useMemo(
    () => groupEquivalentRelationships(relationshipEdges),
    [relationshipEdges]
  );

  const narrativeContext = useMemo(
    () =>
      resolveExplorationNarrativeContext({
        headerMode,
        remoteClassification: wikidataState.data?.classification,
        dataset,
        conceptNodes,
        relationshipEdges,
        hasLoreBundle,
        knowledgeTopic,
      }),
    [
      headerMode,
      wikidataState.data?.classification,
      dataset,
      conceptNodes,
      relationshipEdges,
      hasLoreBundle,
      knowledgeTopic,
    ]
  );

  const showPerspectiveSelector = narrativeContext.showPerspectiveControls;
  const showSpoilerControls = narrativeContext.showSpoilerControls;
  const isSpoilerContext = narrativeContext.isSpoilerContext;

  const showSpoilerNotice = useMemo(() => {
    if (spoilerDismissed) return false;
    return isSpoilerContext && !narrativeContext.isMythological;
  }, [spoilerDismissed, isSpoilerContext, narrativeContext.isMythological]);

  const { visibleNodes, visibleEdges } = useMemo(
    () =>
      filterGraphByPerspectiveAndCategory({
        nodes: conceptNodes,
        edges: displayEdges,
        rootTopicId: dataset.rootTopicId,
        perspective: showPerspectiveSelector ? perspective : 'all',
        categoryFilter: showPerspectiveSelector ? categoryFilter : 'all',
        rootClassification: wikidataState.data?.classification,
      }),
    [
      conceptNodes,
      displayEdges,
      dataset.rootTopicId,
      showPerspectiveSelector,
      perspective,
      categoryFilter,
      wikidataState.data?.classification,
    ]
  );

  const visibleNodeIds = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes]
  );

  const focusGraph = useMemo(
    () =>
      computeFocusGraph({
        focusMode,
        selectedNodeId,
        selectedEdgeId,
        rootTopicId: dataset.rootTopicId,
        visibleNodes,
        visibleEdges,
      }),
    [
      focusMode,
      selectedNodeId,
      selectedEdgeId,
      dataset.rootTopicId,
      visibleNodes,
      visibleEdges,
    ]
  );

  const availableCategories = useMemo(
    () =>
      showPerspectiveSelector
        ? getAvailableCategoryFilters(conceptNodes, dataset.rootTopicId)
        : [],
    [showPerspectiveSelector, conceptNodes, dataset.rootTopicId]
  );

  const isSelectedNodeHiddenByFilter =
    Boolean(selectedNodeId) && !visibleNodeIds.has(selectedNodeId);

  const isMythologyContext = narrativeContext.isMythological;

  const { hiddenNodeIds: hiddenSpoilerNodeIds, hiddenEdgeIds: hiddenSpoilerEdgeIds } =
    useMemo(
      () =>
        computeHiddenSpoilerIds({
          nodes: conceptNodes,
          edges: displayEdges,
          policy: spoilerPolicy,
          isMythological: isMythologyContext,
          revealedIds: revealedSpoilerIds,
          isFictionalContext: isSpoilerContext,
        }),
      [
        conceptNodes,
        displayEdges,
        spoilerPolicy,
        isMythologyContext,
        revealedSpoilerIds,
        isSpoilerContext,
      ]
    );

  const handleRevealSpoiler = useCallback(
    (itemId: string) => {
      const wasHidden = hiddenSpoilerNodeIds.has(itemId);
      setRevealedSpoilerIds((prev) => {
        const next = new Set(prev);
        next.add(itemId);
        return next;
      });
      if (wasHidden && activeSelectionRef.current === itemId) {
        void loadLazyDetailsForNode(itemId, false, true);
      }
    },
    [hiddenSpoilerNodeIds, loadLazyDetailsForNode]
  );

  // Inspection and the connected-topics list read the SAME filtered view as the canvas, so a relationship
  // hidden by the perspective/category filter can never be selected or listed.
  const selectedEdge = useMemo(
    () =>
      selectedEdgeId
        ? visibleEdges.find((e) => e.id === selectedEdgeId) ?? null
        : null,
    [selectedEdgeId, visibleEdges]
  );

  const edgeSourceNode = useMemo(
    () =>
      selectedEdge
        ? visibleNodes.find((n) => n.id === selectedEdge.source) ?? null
        : null,
    [selectedEdge, visibleNodes]
  );

  const edgeTargetNode = useMemo(
    () =>
      selectedEdge
        ? visibleNodes.find((n) => n.id === selectedEdge.target) ?? null
        : null,
    [selectedEdge, visibleNodes]
  );

  const connectedEntries = useMemo(
    () => buildConnectedEntries(selectedNode.id, visibleNodes, visibleEdges),
    [selectedNode.id, visibleNodes, visibleEdges]
  );

  const rootNode = conceptNodes[0] ?? dataset.initialNodes[0];
  const universeName =
    wikidataState.data?.universe?.name ?? rootNode?.universeName;
  const universeTargetTopic =
    universeName === 'One Piece universe'
      ? 'lore:one-piece:one-piece-manga'
      : universeName === 'Greek mythology'
        ? 'greek-mythology'
        : wikidataState.data?.universe?.wikidataId
          ? wikidataState.data.universe.wikidataId
          : null;

  const availableSourceLabels = useMemo(() => {
    const labels: string[] = [];
    if (rootNode?.loreSource) labels.push('Lore Pack');
    if (
      knowledgeTopic?.sources.some((s) => s.provider === 'wikipedia') ||
      rootNode?.summarySource?.provider === 'wikipedia'
    ) {
      labels.push('Wikipedia');
    }
    if (wikidataState.status === 'ready' || rootNode?.entitySource) {
      labels.push('Wikidata');
    }
    if (labels.length === 0 && rootNode?.provenance === 'curated-local') {
      labels.push('Curated Local');
    }
    return labels;
  }, [rootNode, knowledgeTopic, wikidataState.status]);

  const badge = getHeaderBadge(headerMode, headerModeLabel);
  const graphLimitReached =
    conceptNodes.length >= DEFAULT_GRAPH_LIMITS.hardMaxNodes;
  const softWarningReached =
    conceptNodes.length >= DEFAULT_GRAPH_LIMITS.softWarningNodes;

  const selectedCanExpand =
    Boolean(dataset.expansions[selectedNode.id]) || allowDynamicExpansion;

  const selectedExpansionStatus: NodeExpansionStatus =
    nodeExpansionStatusMap[selectedNode.id] ??
    (expandedNodeIds.includes(selectedNode.id) ? 'expanded' : 'unexpanded');

  // ---- Journey: derived from the same shared state ------------------------------------------------------------
  const nodeIdSet = useMemo(
    () => new Set(conceptNodes.map((n) => n.id)),
    [conceptNodes]
  );
  const journeyTrail = useMemo(
    () => resolveTrail(trail, nodeIdSet, dataset.rootTopicId),
    [trail, nodeIdSet, dataset.rootTopicId]
  );
  // The topic Journey shows: the shared selection, or — when the graph background was clicked and nothing is
  // selected — the latest step of the trail.
  const journeyTopicId =
    selectedNodeId && nodeIdSet.has(selectedNodeId)
      ? selectedNodeId
      : journeyTrail[journeyTrail.length - 1];
  const journeyExpansionStatus: NodeExpansionStatus =
    nodeExpansionStatusMap[journeyTopicId] ??
    (expandedNodeIds.includes(journeyTopicId) ? 'expanded' : 'unexpanded');
  const journeyCanExpand =
    Boolean(dataset.expansions[journeyTopicId]) || allowDynamicExpansion;
  const filtersActive = categoryFilter !== 'all' || perspective !== 'all';

  const moveAlongTrail = useCallback(
    (nextTrail: string[]) => {
      setTrail(nextTrail);
      const target = nextTrail[nextTrail.length - 1];
      if (target) selectTopicInPlace(target);
    },
    [selectTopicInPlace]
  );
  const handleJourneyBack = useCallback(
    () => moveAlongTrail(goBack(journeyTrail)),
    [moveAlongTrail, journeyTrail]
  );
  const handleJourneyJump = useCallback(
    (index: number) => moveAlongTrail(jumpToIndex(journeyTrail, index)),
    [moveAlongTrail, journeyTrail]
  );
  const handleJourneyToRoot = useCallback(
    () => moveAlongTrail(returnToRoot(dataset.rootTopicId)),
    [moveAlongTrail, dataset.rootTopicId]
  );
  const handleClearFilters = useCallback(() => {
    setCategoryFilter('all');
    setPerspective('all');
  }, []);

  const isJourney = view === 'journey';
  const focusTargetLabel = useMemo(() => {
    if (!focusGraph.active || !focusGraph.targetNodeId) return undefined;
    if (hiddenSpoilerNodeIds.has(focusGraph.targetNodeId)) {
      return HIDDEN_TOPIC_TITLE;
    }
    return visibleNodes.find((n) => n.id === focusGraph.targetNodeId)?.title;
  }, [focusGraph, hiddenSpoilerNodeIds, visibleNodes]);

  const handleViewChange = useCallback(
    (nextView: 'graph' | 'journey') => {
      if (nextView === 'journey') setIsFullscreen(false);
      setView(nextView);
    },
    [setView]
  );
  const hasFilterControls =
    showPerspectiveSelector || showSpoilerControls || availableCategories.length > 2;
  const hasCategoryBar = Boolean(universeName) || availableCategories.length > 2;

  const renderStatusOverlays = (topClass: string) => (
    <>
      {(isLoading || wikidataState.status === 'loading') && (
        <div
          role="status"
          className={`absolute ${topClass} left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/[0.1] bg-[#15181E]/95 px-4 py-1.5 text-xs text-[#F2EFE9] shadow-lg`}
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38BDF8]" />
          <span>
            {isLoading
              ? 'Retrieving topic from Wikipedia…'
              : 'Loading Wikidata connections…'}
          </span>
        </div>
      )}

      {loadError && (
        <div
          className={`absolute ${topClass} left-1/2 z-20 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center justify-between gap-3 rounded-xl border border-amber-400/30 bg-[#181B22]/95 px-4 py-3 text-xs shadow-xl`}
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-medium text-[#F2EFE9]">{loadError}</p>
              <p className="mt-0.5 text-[#9CA3AF]">
                Curated offline graphs above remain available.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className={`${TOUCH_CONTROL} shrink-0 gap-1 rounded-lg border border-white/10 bg-[#1F242E] px-3 font-medium text-[#F2EFE9] hover:border-[#38BDF8]/40 md:px-2.5 md:py-1.5`}
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        </div>
      )}
    </>
  );

  const hasNoticeOrLimits =
    graphLimitReached || softWarningReached || Boolean(noticeText);
  const showMobileFilterBar =
    filtersOpen || hasNoticeOrLimits;

  // The filter, notice and topic-switcher bars. The graph shows them above the canvas; Journey shows them at
  // the top of its scroll area. On mobile (< 768 px), the curated-topic strip is omitted during active
  // explorations so connected topics appear earlier; filters open via the compact header toggle.
  const workspaceBars = (
    <>
      {/* Topic switcher (desktop/tablet) + expandable filter & notice bar */}
      {(showMobileFilterBar || hasFilterControls) && (
        <div
          className={`${showMobileFilterBar ? 'flex' : 'hidden'} min-w-0 max-w-full flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#101318] px-3 py-2 sm:px-6 md:flex`}
        >
          <div className="hidden min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5 md:flex md:max-w-full md:flex-none">
            {SAMPLE_TOPICS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectCuratedTopic(t.id)}
                className={`${TOUCH_CONTROL} shrink-0 whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors md:px-2.5 md:py-1 ${
                  t.id === activeCuratedId
                    ? 'border-[#8B7CF6]/50 bg-[#1D222B] text-[#F2EFE9]'
                    : 'border-white/[0.07] bg-[#15181E] text-[#9CA3AF] hover:border-white/15 hover:text-[#F2EFE9]'
                }`}
              >
                {t.title}
              </button>
            ))}
          </div>

          {(showPerspectiveSelector || showSpoilerControls || hasNoticeOrLimits) && (
            <div className="flex w-full flex-wrap items-center gap-3 md:w-auto">
              {(showPerspectiveSelector || showSpoilerControls) && (
                <div
                  id="exploration-filters"
                  className={`${filtersOpen ? 'flex' : 'hidden'} w-full flex-wrap items-center gap-2 md:flex md:w-auto`}
                >
                  {showPerspectiveSelector && (
                    <div
                      role="group"
                      aria-label="Exploration perspective"
                      className="flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-[#15171C] p-0.5"
                    >
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'real-world', label: 'Real-World' },
                          { id: 'in-universe', label: 'In-Universe' },
                          { id: 'mythological', label: 'Mythological' },
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setPerspective(item.id)}
                          aria-pressed={perspective === item.id}
                          className={`${TOUCH_CONTROL} rounded-md px-3 text-xs font-medium transition-colors md:px-2 md:py-0.5 md:text-[11px] ${
                            perspective === item.id
                              ? 'bg-[#21242C] text-[#F0EFEA]'
                              : 'text-[#999BA5] hover:text-[#F0EFEA]'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {showSpoilerControls && (
                    <div
                      role="group"
                      aria-label="Spoiler policy"
                      className="flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-[#15171C] p-0.5"
                    >
                      <ShieldAlert className="ml-1.5 h-3 w-3 text-[#A78BFA]" />
                      {SPOILER_POLICY_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          title={opt.description}
                          onClick={() => setSpoilerPolicy(opt.id)}
                          aria-pressed={spoilerPolicy === opt.id}
                          className={`${TOUCH_CONTROL} rounded-md px-3 text-xs font-medium transition-colors md:px-2 md:py-0.5 md:text-[11px] ${
                            spoilerPolicy === opt.id
                              ? 'bg-[#21242C] text-[#F0EFEA]'
                              : 'text-[#999BA5] hover:text-[#F0EFEA]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {hasNoticeOrLimits && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3AF]">
                  <p className="flex items-center gap-1.5">
                    <Info className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                    <span>
                      {graphLimitReached
                        ? `Graph safety limit reached (${DEFAULT_GRAPH_LIMITS.hardMaxNodes} nodes). Reset graph to explore a new branch.`
                        : softWarningReached
                          ? `Large graph (${conceptNodes.length}/${DEFAULT_GRAPH_LIMITS.hardMaxNodes} nodes).`
                          : noticeText}
                    </span>
                  </p>
                  {!graphLimitReached &&
                    (loadError ||
                      wikidataState.status === 'error' ||
                      noticeRetryable) && (
                      <button
                        type="button"
                        onClick={onRetry}
                        className={`${TOUCH_CONTROL} gap-1 rounded-md border border-white/10 bg-[#1A1E26] px-3 text-xs font-medium text-[#F2EFE9] hover:border-[#38BDF8]/40 md:px-2 md:py-0.5 md:text-[11px]`}
                      >
                        <RefreshCw className="h-3 w-3" />
                        Retry
                      </button>
                    )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Universe Context & Category Filters Bar */}
      {hasCategoryBar && (
        <div
          className={`${universeName || filtersOpen ? 'flex' : 'hidden'} flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#101114] px-4 py-2 text-xs sm:px-6 md:flex`}
        >
          <div className="flex flex-wrap items-center gap-2 text-[#999BA5]">
            {universeName && (
              <span className="inline-flex items-center gap-1.5">
                <span className="text-[#6B6E78]">Universe:</span>
                {universeTargetTopic &&
                universeTargetTopic !== dataset.rootTopicId ? (
                  <Link
                    to={`/explore?topic=${encodeURIComponent(universeTargetTopic)}&mode=fictional`}
                    className="font-medium text-[#67D9E8] hover:underline"
                  >
                    {universeName}
                  </Link>
                ) : (
                  <span className="font-medium text-[#F0EFEA]">
                    {universeName}
                  </span>
                )}
              </span>
            )}
            {rootNode?.continuity && (
              <span>· {rootNode.continuity}</span>
            )}
            {availableSourceLabels.length > 0 && (
              <span className="hidden sm:inline">
                · Sources: {availableSourceLabels.join(', ')}
              </span>
            )}
          </div>

          {availableCategories.length > 2 && (
            <div
              className={`${filtersOpen ? 'flex' : 'hidden'} w-full flex-wrap items-center gap-1.5 md:flex md:w-auto`}
            >
              <div
                role="group"
                aria-label="Category filter"
                className="flex min-w-0 max-w-full flex-wrap items-center gap-1 md:flex-nowrap md:overflow-x-auto"
              >
                {availableCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    aria-pressed={categoryFilter === cat}
                    className={`${TOUCH_CONTROL} shrink-0 whitespace-nowrap rounded-md border px-3 text-xs font-medium transition-colors md:px-2 md:py-0.5 md:text-[11px] ${
                      categoryFilter === cat
                        ? 'border-[#A78BFA]/50 bg-[#191B21] text-[#F0EFEA]'
                        : 'border-white/[0.07] bg-transparent text-[#999BA5] hover:text-[#F0EFEA]'
                    }`}
                  >
                    {CATEGORY_FILTER_LABELS[cat]}
                  </button>
                ))}
              </div>

              {filtersActive && (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className={`${TOUCH_CONTROL} rounded-md px-3 text-xs font-medium text-[#67D9E8] hover:underline md:px-2 md:py-0.5 md:text-[11px]`}
                >
                  Clear Filters
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {!isJourney && isSelectedNodeHiddenByFilter && (
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] bg-[#15171C] px-4 py-1.5 text-xs text-[#999BA5] sm:px-6">
          <span>
            Selected node “
            {hiddenSpoilerNodeIds.has(selectedNode.id)
              ? HIDDEN_TOPIC_TITLE
              : selectedNode.title}
            ” is hidden by the active category or perspective filter.
          </span>
          <button
            type="button"
            onClick={handleClearFilters}
            className={`${TOUCH_CONTROL} px-2 font-medium text-[#67D9E8] hover:underline`}
          >
            Clear Filters
          </button>
        </div>
      )}

      {/* General Spoiler Notice (when spoiler metadata is incomplete) */}
      {showSpoilerNotice && (
        <div className="flex items-center justify-between gap-3 border-b border-amber-400/20 bg-amber-400/[0.06] px-4 py-2 text-xs text-amber-200 sm:px-6">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            <span>
              Spoiler notice: Fictional summaries and relationships may contain
              plot details. Chapter- or episode-level filtering is not yet
              available.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSpoilerDismissed(true)}
            aria-label="Dismiss spoiler notice"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded text-amber-200/80 hover:bg-amber-400/10 hover:text-amber-100 md:h-auto md:w-auto md:p-1"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </>
  );

  return (
    <div className="flex h-full min-h-0 min-w-0 max-w-full flex-col overflow-x-hidden">
      {/* Top workspace bar: compact on mobile Journey (no duplicate title), full on desktop & Graph */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-white/[0.07] bg-[#12151B] px-3 py-1.5 sm:px-6 md:py-3">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3 md:flex-none">
          {/* On narrow screens Home lives in the bottom navigation. */}
          <Link
            to="/"
            className="hidden min-h-11 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#1A1E26] px-3 py-1.5 text-xs font-medium text-[#9CA3AF] transition-colors hover:text-[#F2EFE9] md:inline-flex lg:min-h-0 lg:px-2.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Home
          </Link>

          <div className="hidden min-w-0 items-center gap-2.5 md:flex">
            <h1 className="font-editorial min-w-0 truncate text-base font-normal text-[#F2EFE9] sm:text-xl">
              {headerTitle}
            </h1>
            <span
              className={`hidden shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium sm:inline-block ${badge.className}`}
            >
              {badge.label}
            </span>
          </div>

          {!isJourney && (
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden md:hidden">
              <span className="min-w-0 truncate text-xs font-medium text-[#F2EFE9]">
                {hiddenSpoilerNodeIds.has(dataset.rootTopicId)
                  ? HIDDEN_TOPIC_TITLE
                  : (rootNode?.title ?? headerTitle)}
              </span>
              <span className="shrink-0 whitespace-nowrap text-[11px] text-[#9CA3AF]">
                · {conceptNodes.length}
                <span className="hidden min-[360px]:inline">
                  {' '}
                  {conceptNodes.length === 1 ? 'topic' : 'topics'}
                </span>
                <span className="sr-only min-[360px]:hidden">
                  {' '}
                  {conceptNodes.length === 1
                    ? 'topic discovered'
                    : 'topics discovered'}
                </span>
              </span>
            </div>
          )}

          {hasFilterControls && (
            <button
              type="button"
              onClick={() => setFiltersOpen((open) => !open)}
              aria-expanded={filtersOpen}
              aria-controls="exploration-filters"
              className={`${TOUCH_CONTROL} shrink-0 gap-1.5 rounded-lg border border-white/[0.08] bg-[#15171C] px-3 text-xs font-medium text-[#F2EFE9] md:hidden`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#A78BFA]" />
              Filters
              {filtersActive && (
                <span className="rounded-full bg-[#8B7CF6]/25 px-1.5 text-[10px] text-[#C4B5FD]">
                  on
                </span>
              )}
              <ChevronDown
                className={`h-3.5 w-3.5 text-[#9CA3AF] transition-transform ${filtersOpen ? 'rotate-180' : ''}`}
              />
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden text-xs text-[#999BA5] lg:inline">
            {isJourney ? (
              <>
                {conceptNodes.length}{' '}
                {conceptNodes.length === 1 ? 'topic' : 'topics'} discovered
              </>
            ) : (
              <>
                {visibleNodes.length}
                {visibleNodes.length !== conceptNodes.length
                  ? ` / ${conceptNodes.length}`
                  : ''}{' '}
                nodes · Double-click or + to expand
              </>
            )}
          </span>

          <ExplorationViewSwitch view={view} onChange={handleViewChange} />

          {!isJourney && (
            <button
              type="button"
              onClick={onTogglePanel}
              aria-label={panelOpen ? 'Hide topic panel' : 'Show topic panel'}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#1A1E26] px-3 py-1.5 text-xs font-medium text-[#F2EFE9] transition-colors hover:bg-[#212631] lg:min-h-0"
            >
              {panelOpen ? (
                <>
                  <PanelRightClose className="h-3.5 w-3.5 text-[#9CA3AF]" />
                  <span className="hidden sm:inline">Hide Panel</span>
                </>
              ) : (
                <>
                  <PanelRightOpen className="h-3.5 w-3.5 text-[#9CA3AF]" />
                  <span className="hidden sm:inline">Topic Info</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {!isJourney && workspaceBars}

      {/* Main workspace: the graph and the Journey are two presentations of the same state above. */}
      <div
        data-fullscreen={isFullscreen && !isJourney ? 'true' : undefined}
        className={
          isFullscreen && !isJourney
            ? 'fixed inset-0 z-40 flex overflow-hidden bg-[#0F1115] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]'
            : 'relative flex min-h-0 flex-1 overflow-hidden'
        }
      >
        {renderGraph && (
          <div
            data-view-surface="graph"
            aria-hidden={isJourney ? true : undefined}
            // React Flow sets `visibility: visible` on each node, which escapes the wrapper's
            // `invisible`. `inert` is what actually removes the parked graph from the tab order.
            inert={isJourney}
            className={
              isJourney
                ? 'pointer-events-none invisible absolute inset-0 overflow-hidden'
                : 'relative flex-1 overflow-hidden'
            }
          >
            {!isJourney && renderStatusOverlays('top-4')}

            <KnowledgeGraphCanvas
              dataset={dataset}
              conceptNodes={conceptNodes}
              relationshipEdges={displayEdges}
              selectedNodeId={selectedNodeId}
              selectedEdgeId={selectedEdgeId}
              expandedNodeIds={expandedNodeIds}
              lastExpandedNodeId={lastExpandedNodeId}
              nodeExpansionStatusMap={nodeExpansionStatusMap}
              visibleNodeIds={focusGraph.focusedNodeIds}
              visibleEdgeIds={focusGraph.focusedEdgeIds}
              hiddenSpoilerNodeIds={hiddenSpoilerNodeIds}
              hiddenSpoilerEdgeIds={hiddenSpoilerEdgeIds}
              allowDynamicExpansion={allowDynamicExpansion}
              showSpoilerStatus={isSpoilerContext}
              isParked={isJourney}
              reserveRightDrawer={panelOpen}
              hasMobileSheetOpen={panelOpen && !isJourney}
              focusMode={focusGraph.active}
              focusTargetLabel={focusTargetLabel}
              layoutMode={layoutMode}
              onChangeLayoutMode={setLayoutMode}
              isFullscreen={isFullscreen && !isJourney}
              trail={journeyTrail}
              rootClassification={wikidataState.data?.classification}
              isFictionalContext={isSpoilerContext}
              onSelectNode={handleSelectNode}
              onSelectEdge={handleSelectEdge}
              onExpandNode={handleExpandNode}
              onResetGraph={handleResetGraph}
              onReturnToRoot={() => handleSelectNode(dataset.rootTopicId)}
              onToggleFocusMode={() => setFocusMode((prev) => !prev)}
              onToggleFullscreen={() => setIsFullscreen((prev) => !prev)}
              initialNodePositions={initialNodePositions}
              initialViewport={initialViewport}
              onPersistGraphState={handlePersistGraphState}
            />
          </div>
        )}

        {isJourney && (
          <div
            data-view-surface="journey"
            className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden"
          >
            {renderStatusOverlays('top-16')}
            <JourneyView
              nodes={conceptNodes}
              visibleNodes={visibleNodes}
              visibleEdges={visibleEdges}
              allEdges={displayEdges}
              rootTopicId={dataset.rootTopicId}
              topicId={journeyTopicId}
              trail={journeyTrail}
              knowledgeTopic={knowledgeTopic}
              wikidataState={wikidataState}
              lazyNodeDetails={lazyNodeDetails}
              spoilerPolicy={spoilerPolicy}
              isFictionalContext={isSpoilerContext}
              hiddenSpoilerNodeIds={hiddenSpoilerNodeIds}
              hiddenSpoilerEdgeIds={hiddenSpoilerEdgeIds}
              expandedNodeIds={expandedNodeIds}
              canExpand={journeyCanExpand}
              expansionStatus={journeyExpansionStatus}
              expansionError={expansionErrors[journeyTopicId]}
              expansionNote={expansionNotes[journeyTopicId]}
              graphLimitReached={graphLimitReached}
              filtersActive={filtersActive}
              bars={workspaceBars}
              scrollPositionsRef={journeyScrollPositionsRef}
              onSelectTopic={handleSelectNode}
              onBack={handleJourneyBack}
              onJumpTo={handleJourneyJump}
              onReturnToRoot={handleJourneyToRoot}
              onExpand={handleExpandNode}
              onReveal={handleRevealSpoiler}
              onRetryDetails={(id) => void loadLazyDetailsForNode(id, true)}
              onClearFilters={handleClearFilters}
            />
          </div>
        )}

        {!isJourney && panelOpen && (
          <TopicInfoPanel
            selectedNode={selectedNode}
            selectedEdge={selectedEdge}
            edgeSourceNode={edgeSourceNode}
            edgeTargetNode={edgeTargetNode}
            knowledgeTopic={knowledgeTopic}
            wikidataState={wikidataState}
            lazyNodeDetails={lazyNodeDetails}
            connectedEntries={connectedEntries}
            canExpand={selectedCanExpand}
            expansionStatus={selectedExpansionStatus}
            expansionError={expansionErrors[selectedNode.id]}
            expansionNote={expansionNotes[selectedNode.id]}
            graphLimitReached={graphLimitReached}
            onExpandNode={handleExpandNode}
            onSelectNode={handleSelectNode}
            onSelectEdge={handleSelectEdge}
            onRetryLazyNodeDetails={(id) => void loadLazyDetailsForNode(id, true)}
            isNodeSpoilerHidden={hiddenSpoilerNodeIds.has(selectedNode.id)}
            isEdgeSpoilerHidden={
              selectedEdge ? hiddenSpoilerEdgeIds.has(selectedEdge.id) : false
            }
            hiddenSpoilerNodeIds={hiddenSpoilerNodeIds}
            hiddenSpoilerEdgeIds={hiddenSpoilerEdgeIds}
            onRevealSpoiler={handleRevealSpoiler}
            spoilerPolicy={spoilerPolicy}
            isFictionalContext={isSpoilerContext}
            onClose={onClosePanel}
            scrollPositionsRef={panelScrollPositionsRef}
            isMobileSheetExpanded={mobileSheetExpanded}
            onToggleMobileSheet={() =>
              setMobileSheetExpanded((prev) => !prev)
            }
            isFullscreen={isFullscreen && !isJourney}
          />
        )}
      </div>
    </div>
  );
}

export function ExplorePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const sessionCtx = useExplorationSession();

  const rawTopicParam = searchParams.get('topic');
  const rawQueryParam = searchParams.get('q');
  const rawModeParam = searchParams.get('mode') as DiscoveryMode | null;
  const hasExplicitUrlTarget = Boolean(
    rawTopicParam || rawQueryParam || rawModeParam
  );

  // Resume an active in-app exploration when returning to bare `/explore` OR via Browser Back/Forward to the same session.
  const [resumedSession] = useState<ExplorationSession | null>(() => {
    const active = sessionCtx?.getActiveSession() ?? null;
    if (!active) return null;
    if (!hasExplicitUrlTarget) return active;
    if (active.search === searchParams.toString()) return active;
    if (
      rawTopicParam &&
      !rawTopicParam.startsWith('wiki:') &&
      !rawTopicParam.startsWith('lore:') &&
      active.sessionKey === `curated:${rawTopicParam}`
    ) {
      return active;
    }
    return null;
  });

  const effectiveSearchParams = useMemo(() => {
    if (!hasExplicitUrlTarget && resumedSession?.search) {
      return new URLSearchParams(resumedSession.search);
    }
    return searchParams;
  }, [hasExplicitUrlTarget, resumedSession, searchParams]);

  useEffect(() => {
    if (!hasExplicitUrlTarget && resumedSession?.search) {
      setSearchParams(resumedSession.search, { replace: true });
    }
  }, [hasExplicitUrlTarget, resumedSession, setSearchParams]);

  const topicParam = effectiveSearchParams.get('topic');
  const queryParam = effectiveSearchParams.get('q');
  const modeParam = effectiveSearchParams.get('mode') as DiscoveryMode | null;

  const [panelOpen, setPanelOpen] = useState(() =>
    resumedSession
      ? resumedSession.panelOpen
      : typeof window !== 'undefined'
        ? window.innerWidth >= 1024
        : true
  );

  const [retrievedTopicState, setRetrievedTopicState] = useState<{
    key: string;
    topic: KnowledgeTopic;
  } | null>(() => resumedSession?.retrievedTopicState ?? null);
  const [fetchState, setFetchState] = useState<{
    completedKey: string | null;
    error: string | null;
    /** Structured reason (no-match vs temporary failure …) so the recovery screen can respond correctly. */
    failure: TopicLookupFailure | null;
  }>(
    () =>
      resumedSession?.fetchState ?? {
        completedKey: null,
        error: null,
        failure: null,
      }
  );
  const [lookupSpoilerPolicy] = useLocalStorage<SpoilerPolicy>(
    'rh.spoilerPolicy',
    DEFAULT_SPOILER_POLICY
  );
  const [retryTick, setRetryTick] = useState(0);

  const [wikidataResultState, setWikidataResultState] = useState<{
    completedKey: string | null;
    data: WikidataEnrichmentResult | null;
    error: string | null;
  }>(
    () =>
      resumedSession?.wikidataResultState ?? {
        completedKey: null,
        data: null,
        error: null,
      }
  );

  const [loreBundleState, setLoreBundleState] = useState<{
    key: string | null;
    bundle: LoreResolvedBundle | null;
  }>(() => resumedSession?.loreBundleState ?? { key: null, bundle: null });

  const activeMode: DiscoveryMode | null =
    modeParam === 'real-world' || modeParam === 'fictional' ? modeParam : null;

  // Authoritative visit identity: separates topic identity (workspaceKey) from visit identity (generation).
  // Reuses resumedSession.generation only when resuming the exact same active visit on mount;
  // any topic switch (even A -> B -> A) allocates a fresh monotonic generation.
  const [visitState, setVisitState] = useState<{
    workspaceKey: string;
    generation: number;
  }>(() => {
    const initKey =
      !hasExplicitUrlTarget && resumedSession
        ? resumedSession.sessionKey
        : topicParam && !topicParam.startsWith('wiki:') && !topicParam.startsWith('lore:')
          ? (() => {
              const byId = SAMPLE_TOPICS.find((t) => t.id === topicParam);
              return byId ? `curated:${byId.id}` : `${topicParam ?? ''}:${queryParam ?? ''}:${modeParam ?? ''}`;
            })()
          : !topicParam && !queryParam
            ? `curated:${(activeMode ? SAMPLE_TOPICS.filter((t) => t.mode === activeMode)[0] : SAMPLE_TOPICS[0])?.id ?? 'black-holes'}`
            : queryParam && activeMode === 'fictional'
              ? (() => {
                  const normalized = queryParam.toLowerCase();
                  const pool = SAMPLE_TOPICS.filter((t) => t.mode === 'fictional');
                  const byQuery = pool.find(
                    (t) =>
                      t.title.toLowerCase().includes(normalized) ||
                      t.category.toLowerCase().includes(normalized) ||
                      t.tags.some((tag) => tag.toLowerCase().includes(normalized))
                  );
                  return `curated:${(byQuery ?? pool[0] ?? SAMPLE_TOPICS[0]).id}`;
                })()
              : `${topicParam ?? ''}:${queryParam ?? ''}:${modeParam ?? ''}`;

    const gen =
      resumedSession && resumedSession.sessionKey === initKey
        ? resumedSession.generation
        : sessionCtx
          ? sessionCtx.nextGeneration()
          : 1;
    return { workspaceKey: initKey, generation: gen };
  });

  const curatedResolution = useMemo(() => {
    if (topicParam && !topicParam.startsWith('wiki:') && !topicParam.startsWith('lore:')) {
      const byId = SAMPLE_TOPICS.find((t) => t.id === topicParam);
      if (byId) return { topic: byId, unmatchedFictional: false };
    }

    if (queryParam && activeMode === 'fictional') {
      const normalized = queryParam.toLowerCase();
      const pool = SAMPLE_TOPICS.filter((t) => t.mode === 'fictional');
      const byQuery = pool.find(
        (t) =>
          t.title.toLowerCase().includes(normalized) ||
          t.category.toLowerCase().includes(normalized) ||
          t.tags.some((tag) => tag.toLowerCase().includes(normalized))
      );
      if (byQuery) return { topic: byQuery, unmatchedFictional: false };
      return {
        topic: pool[0] ?? SAMPLE_TOPICS[0],
        unmatchedFictional: true,
      };
    }

    const defaultPool = activeMode
      ? SAMPLE_TOPICS.filter((t) => t.mode === activeMode)
      : SAMPLE_TOPICS;
    return {
      topic: defaultPool[0] ?? SAMPLE_TOPICS[0],
      unmatchedFictional: false,
    };
  }, [topicParam, queryParam, activeMode]);

  const isLoreTopicParam = Boolean(topicParam?.startsWith('lore:'));
  const isWikiTopicParam = Boolean(topicParam?.startsWith('wiki:'));
  const isRemoteQuery = !topicParam && Boolean(queryParam);
  const isCuratedEntry = !isLoreTopicParam && !isWikiTopicParam && !isRemoteQuery;

  const curatedWikidataId = isCuratedEntry
    ? getVerifiedWikidataId(curatedResolution.topic.id)
    : null;

  const remoteRequestKey = isWikiTopicParam
    ? `id:${topicParam}:${retryTick}`
    : isRemoteQuery
      ? `q:${queryParam}:${retryTick}`
      : isCuratedEntry
        ? `curated:${curatedResolution.topic.id}:${retryTick}`
        : null;

  const isLoading =
    remoteRequestKey !== null && fetchState.completedKey !== remoteRequestKey;
  const loadError =
    remoteRequestKey !== null && fetchState.completedKey === remoteRequestKey
      ? fetchState.error
      : null;

  // Unified Wikipedia lookup for live search, wiki: IDs, and curated topics
  useEffect(() => {
    if (!remoteRequestKey) return;
    if (fetchState.completedKey === remoteRequestKey) return;

    const controller = new AbortController();

    if (isRemoteQuery) {
      const query = queryParam ?? '';
      lookupTopicWithRecovery({
        provider: wikipediaProvider,
        query,
        signal: controller.signal,
      })
        .then((outcome) => {
          if (controller.signal.aborted) return;
          if (outcome.status === 'found') {
            setRetrievedTopicState({ key: remoteRequestKey, topic: outcome.topic });
            setFetchState({ completedKey: remoteRequestKey, error: null, failure: null });
          } else {
            setFetchState({
              completedKey: remoteRequestKey,
              error: outcome.failure.message,
              failure: outcome.failure,
            });
          }
        })
        .catch((error) => {
          if (
            controller.signal.aborted ||
            (error instanceof KnowledgeProviderError && error.code === 'ABORTED')
          ) {
            return;
          }
          const failure = classifyLookupError(error, query);
          setFetchState({
            completedKey: remoteRequestKey,
            error: failure.message,
            failure,
          });
        });
      return () => {
        controller.abort();
      };
    }

    const request =
      isWikiTopicParam && topicParam
        ? wikipediaProvider.getTopicById(topicParam, {
            signal: controller.signal,
          })
        : isCuratedEntry
          ? wikipediaProvider.getTopicByTitle(curatedResolution.topic.title, {
              signal: controller.signal,
            })
          : wikipediaProvider.getTopicByTitle(queryParam ?? '', {
              signal: controller.signal,
            });

    request
      .then((topic) => {
        if (controller.signal.aborted) return;
        setRetrievedTopicState({ key: remoteRequestKey, topic });
        setFetchState({ completedKey: remoteRequestKey, error: null, failure: null });
      })
      .catch((error) => {
        if (
          controller.signal.aborted ||
          (error instanceof KnowledgeProviderError && error.code === 'ABORTED')
        ) {
          return;
        }
        // Keep something editable in the recovery screen: the title behind a wiki: link, or the curated title.
        const recoveryQuery =
          isWikiTopicParam && topicParam
            ? topicParam.slice('wiki:'.length).replace(/_/g, ' ')
            : isCuratedEntry
              ? curatedResolution.topic.title
              : (queryParam ?? '');
        const failure = classifyLookupError(error, recoveryQuery);
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to load topic from Wikipedia.';
        setFetchState({ completedKey: remoteRequestKey, error: message, failure });
      });

    return () => {
      controller.abort();
    };
  }, [
    remoteRequestKey,
    isWikiTopicParam,
    isRemoteQuery,
    isCuratedEntry,
    curatedResolution.topic.title,
    topicParam,
    queryParam,
    fetchState.completedKey,
  ]);

  const retrievedTopic =
    remoteRequestKey && retrievedTopicState?.key === remoteRequestKey
      ? retrievedTopicState.topic
      : null;

  const usingRetrievedTopic =
    (isWikiTopicParam || isRemoteQuery || isCuratedEntry) &&
    retrievedTopic !== null;

  const loreLookupKey = isLoreTopicParam
    ? topicParam
    : retrievedTopic?.wikidataId ?? curatedWikidataId ?? null;

  useEffect(() => {
    if (!loreLookupKey) return;
    if (loreBundleState.key === loreLookupKey) return;
    let cancelled = false;

    localLoreProvider
      .resolveEntityBundle(loreLookupKey)
      .then((bundle) => {
        if (!cancelled) {
          setLoreBundleState({ key: loreLookupKey, bundle });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoreBundleState({ key: loreLookupKey, bundle: null });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [loreLookupKey, loreBundleState.key]);

  const activeLoreBundle =
    loreLookupKey && loreBundleState.key === loreLookupKey
      ? loreBundleState.bundle
      : null;

  const activeWikidataId =
    activeLoreBundle?.entity.wikidataId ??
    (usingRetrievedTopic && retrievedTopic?.wikidataId
      ? retrievedTopic.wikidataId
      : curatedWikidataId);

  const wikidataRequestKey = activeWikidataId
    ? `${activeLoreBundle?.topic.id ?? retrievedTopic?.id ?? curatedResolution.topic.id}:${activeWikidataId}:${retryTick}`
    : null;

  useEffect(() => {
    if (!activeWikidataId || !wikidataRequestKey) return;
    if (wikidataResultState.completedKey === wikidataRequestKey) return;

    const controller = new AbortController();

    enrichTopicWithWikidata(activeWikidataId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setWikidataResultState({
          completedKey: wikidataRequestKey,
          data: result,
          error: null,
        });
      })
      .catch((error) => {
        if (
          controller.signal.aborted ||
          (error instanceof KnowledgeProviderError && error.code === 'ABORTED')
        ) {
          return;
        }
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to retrieve Wikidata relationships.';
        setWikidataResultState({
          completedKey: wikidataRequestKey,
          data: null,
          error: message,
        });
      });

    return () => {
      controller.abort();
    };
  }, [activeWikidataId, wikidataRequestKey, wikidataResultState.completedKey]);

  const wikidataState: WikidataPanelState = useMemo(() => {
    if (!usingRetrievedTopic && !activeLoreBundle && !isCuratedEntry) {
      return { status: 'idle', data: null, error: null };
    }
    if (!activeWikidataId) {
      return { status: 'unavailable', data: null, error: null };
    }
    if (wikidataResultState.completedKey !== wikidataRequestKey) {
      return { status: 'loading', data: null, error: null };
    }
    if (wikidataResultState.error) {
      return { status: 'error', data: null, error: wikidataResultState.error };
    }
    return { status: 'ready', data: wikidataResultState.data, error: null };
  }, [
    usingRetrievedTopic,
    activeLoreBundle,
    isCuratedEntry,
    activeWikidataId,
    wikidataRequestKey,
    wikidataResultState,
  ]);

  const activeEnrichment =
    (usingRetrievedTopic || Boolean(activeLoreBundle) || isCuratedEntry) &&
    wikidataState.status === 'ready' &&
    wikidataState.data?.entity.id === activeWikidataId
      ? wikidataState.data
      : null;

  const usingDynamicOrLore =
    usingRetrievedTopic || Boolean(activeLoreBundle) || isCuratedEntry;

  const curatedDataset = useMemo(
    () =>
      isCuratedEntry ? getGraphDatasetForTopic(curatedResolution.topic) : null,
    [isCuratedEntry, curatedResolution.topic]
  );

  const activeDataset = useMemo(() => {
    if (
      !curatedDataset &&
      !activeLoreBundle &&
      !(usingRetrievedTopic && retrievedTopic)
    ) {
      return null;
    }
    return buildUnifiedTopicDataset({
      curatedDataset,
      loreBundle: activeLoreBundle,
      wikiTopic: usingRetrievedTopic ? retrievedTopic : null,
      wikidataEnrichment: activeEnrichment,
      limits: DEFAULT_GRAPH_LIMITS,
    });
  }, [
    curatedDataset,
    activeLoreBundle,
    usingRetrievedTopic,
    retrievedTopic,
    activeEnrichment,
  ]);

  const recoveryCurated = useMemo(
    () =>
      findCuratedAlternatives({
        query: queryParam ?? '',
        topics: SAMPLE_TOPICS,
        mode: activeMode,
      }),
    [queryParam, activeMode]
  );

  const workspaceKey = isCuratedEntry
    ? `curated:${curatedResolution.topic.id}`
    : `${topicParam ?? ''}:${queryParam ?? ''}:${modeParam ?? ''}`;

  const currentSearch = effectiveSearchParams.toString();

  if (visitState.workspaceKey !== workspaceKey) {
    const nextGen = sessionCtx ? sessionCtx.nextGeneration() : visitState.generation + 1;
    setVisitState({ workspaceKey, generation: nextGen });
  }
  const visitGeneration = visitState.generation;

  useEffect(() => {
    if (!sessionCtx) return;
    const existing = sessionCtx.getActiveSession();
    const preservedWorkspace =
      existing &&
      existing.sessionKey === workspaceKey &&
      existing.generation === visitGeneration
        ? existing.workspace
        : resumedSession &&
            resumedSession.sessionKey === workspaceKey &&
            resumedSession.generation === visitGeneration
          ? resumedSession.workspace
          : null;
    sessionCtx.saveSession({
      generation: visitGeneration,
      sessionKey: workspaceKey,
      search: currentSearch,
      panelOpen,
      retrievedTopicState,
      fetchState,
      wikidataResultState,
      loreBundleState,
      workspace: preservedWorkspace,
    });
  }, [
    sessionCtx,
    workspaceKey,
    visitGeneration,
    currentSearch,
    panelOpen,
    retrievedTopicState,
    fetchState,
    wikidataResultState,
    loreBundleState,
    resumedSession,
  ]);

  const handlePersistWorkspace = useCallback(
    (snapshot: ExplorationWorkspaceSnapshot) => {
      if (!sessionCtx) return;
      sessionCtx.updateWorkspaceSnapshot(workspaceKey, visitGeneration, snapshot);
    },
    [sessionCtx, workspaceKey, visitGeneration]
  );

  const handleSelectCuratedTopic = (topicId: string) => {
    const exists = SAMPLE_TOPICS.some((t) => t.id === topicId);
    if (!exists) return;
    setRetrievedTopicState(null);
    setFetchState({ completedKey: null, error: null, failure: null });
    setWikidataResultState({ completedKey: null, data: null, error: null });
    setSearchParams({ topic: topicId });
  };

  const isLoreLoading =
    isLoreTopicParam &&
    loreLookupKey !== null &&
    loreBundleState.key !== loreLookupKey;

  if ((isWikiTopicParam || isRemoteQuery) && !retrievedTopic) {
    return (
      <div className="flex min-h-full min-w-0 max-w-full flex-col overflow-x-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#12151B] px-4 py-3 sm:px-6">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#1A1E26] px-2.5 py-1.5 text-xs font-medium text-[#9CA3AF] transition-colors hover:text-[#F2EFE9]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Home
          </Link>
          <span className="text-xs text-[#6B7280]">Wikipedia Lookup</span>
        </div>

        <div className="bg-dot-grid flex flex-1 flex-col items-center justify-center bg-[#0F1115] px-6 text-center">
          {isLoading ? (
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="h-6 w-6 animate-spin text-[#38BDF8]" />
              <p className="text-sm text-[#F2EFE9]">
                Retrieving topic from Wikipedia…
              </p>
              <p className="text-xs text-[#6B7280]">
                Fetching summary, provenance, and metadata.
              </p>
            </div>
          ) : (
            <TopicLookupRecovery
              key={`${fetchState.completedKey}`}
              failure={
                fetchState.failure ?? {
                  kind: 'upstream-error',
                  query: queryParam ?? '',
                  message:
                    loadError ?? 'The topic could not be loaded right now.',
                  retryable: true,
                  suggestions: [],
                }
              }
              curatedAlternatives={recoveryCurated.topics}
              curatedAreRelevant={recoveryCurated.isRelevant}
              spoilerPolicy={lookupSpoilerPolicy}
              isFictionalMode={activeMode === 'fictional'}
              onSubmitSearch={(next) =>
                setSearchParams(
                  activeMode ? { q: next, mode: activeMode } : { q: next }
                )
              }
              onSelectSuggestion={(result) =>
                result.provider === 'local-curated'
                  ? handleSelectCuratedTopic(result.id)
                  : setSearchParams(
                      activeMode
                        ? { topic: result.id, mode: activeMode }
                        : { topic: result.id }
                    )
              }
              onSelectCurated={handleSelectCuratedTopic}
              onRetry={() => setRetryTick((t) => t + 1)}
            />
          )}
        </div>
      </div>
    );
  }

  if (!activeDataset) {
    return (
      <div className="flex min-h-full min-w-0 max-w-full flex-col overflow-x-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#12151B] px-4 py-3 sm:px-6">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#1A1E26] px-2.5 py-1.5 text-xs font-medium text-[#9CA3AF] transition-colors hover:text-[#F2EFE9]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Home
          </Link>
          <span className="text-xs text-[#6B7280]">Lore Pack Lookup</span>
        </div>

        <div className="bg-dot-grid flex flex-1 flex-col items-center justify-center bg-[#0F1115] px-6 text-center">
          {isLoreLoading ? (
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="h-6 w-6 animate-spin text-[#8B7CF6]" />
              <p className="text-sm text-[#F2EFE9]">
                Loading lore pack entity…
              </p>
            </div>
          ) : (
            <div className="max-w-md rounded-2xl border border-white/[0.08] bg-[#15181E] p-6 shadow-xl">
              <AlertCircle className="mx-auto h-6 w-6 text-amber-400" />
              <h1 className="font-editorial mt-3 text-2xl font-normal text-[#F2EFE9]">
                Topic could not be loaded
              </h1>
              <p className="mt-2 text-sm text-[#9CA3AF]">
                This lore entity could not be resolved from bundled packs.
              </p>
              <div className="mt-5 flex justify-center">
                <Link
                  to="/"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#1A1E26] px-4 py-2 text-xs font-medium text-[#F2EFE9] hover:bg-[#212631]"
                >
                  Back to Home
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  let noticeText: string | null = null;
  let noticeRetryable = false;
  // What is said about saved or incomplete knowledge: nothing for live data or an ordinary fresh saved copy.
  const knowledgeNotice = describeKnowledgeNotice({
    topicDelivery: usingRetrievedTopic ? retrievedTopic?.delivery : undefined,
    wikidata: { status: wikidataState.status, data: wikidataState.data },
  });
  if (isCuratedEntry && (loadError || wikidataState.status === 'error')) {
    noticeText =
      'Live enrichment unavailable (offline or network error) — showing curated seed graph.';
  } else if (knowledgeNotice) {
    noticeText = knowledgeNotice.text;
    noticeRetryable = knowledgeNotice.retryable;
  } else if (usingRetrievedTopic && retrievedTopic) {
    if (
      wikidataState.status === 'ready' &&
      activeEnrichment?.relationships.length === 0
    ) {
      noticeText =
        'No useful Wikidata relationships were extracted for this topic.';
    } else if (wikidataState.status === 'unavailable') {
      noticeText = 'No Wikidata entity ID linked — central node view only.';
    } else if (wikidataState.status === 'error') {
      noticeText =
        'Wikidata could not be reached — showing the Wikipedia summary only. Relationships are not available right now.';
    }
  } else if (curatedResolution.unmatchedFictional && queryParam) {
    noticeText = `No curated fictional world matched “${queryParam}”. Showing ${curatedResolution.topic.title}.`;
  }

  const curatedFallback = curatedResolution.topic;
  const headerTitle =
    usingRetrievedTopic && retrievedTopic
      ? retrievedTopic.title
      : activeLoreBundle
        ? activeLoreBundle.entity.name
        : curatedFallback.title;
  const headerMode: ContentMode =
    usingDynamicOrLore && activeEnrichment
      ? activeEnrichment.contentMode
      : activeLoreBundle
        ? activeLoreBundle.topic.mode
        : usingRetrievedTopic && retrievedTopic
          ? retrievedTopic.mode
          : curatedFallback.mode;
  const headerModeLabel =
    usingDynamicOrLore && activeEnrichment
      ? activeEnrichment.classificationLabel
      : activeLoreBundle
        ? activeLoreBundle.entity.category
        : undefined;

  const initialWorkspaceSnapshot =
    resumedSession &&
    resumedSession.sessionKey === workspaceKey &&
    resumedSession.generation === visitGeneration
      ? resumedSession.workspace
      : null;

  return (
    <ExploreWorkspace
      key={`${workspaceKey}:${visitGeneration}`}
      hasLoreBundle={Boolean(activeLoreBundle)}
      headerTitle={headerTitle}
      headerMode={headerMode}
      headerModeLabel={headerModeLabel}
      dataset={activeDataset}
      knowledgeTopic={
        usingRetrievedTopic
          ? retrievedTopic
          : activeLoreBundle
            ? activeLoreBundle.topic
            : null
      }
      wikidataState={wikidataState}
      allowDynamicExpansion={true}
      activeCuratedId={isCuratedEntry ? curatedFallback.id : null}
      noticeText={noticeText}
      noticeRetryable={noticeRetryable}
      isLoading={isLoading}
      loadError={loadError}
      onRetry={() => setRetryTick((t) => t + 1)}
      panelOpen={panelOpen}
      onTogglePanel={() => setPanelOpen((prev) => !prev)}
      onOpenPanel={() => setPanelOpen(true)}
      onClosePanel={() => setPanelOpen(false)}
      onSelectCuratedTopic={handleSelectCuratedTopic}
      initialSnapshot={initialWorkspaceSnapshot}
      onPersistWorkspace={handlePersistWorkspace}
    />
  );
}
