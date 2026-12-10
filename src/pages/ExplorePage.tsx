import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Info,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { KnowledgeGraphCanvas } from '../components/graph/KnowledgeGraphCanvas';
import {
  TopicInfoPanel,
  type LazyNodeDetailsState,
  type WikidataPanelState,
} from '../components/graph/TopicInfoPanel';
import { getGraphDatasetForTopic } from '../data/graphs';
import { SAMPLE_TOPICS } from '../data/topics';
import { useLocalStorage } from '../hooks/useLocalStorage';
import {
  buildInitialDynamicGraphDataset,
  DEFAULT_GRAPH_LIMITS,
  mergeRelationshipsIntoGraph,
} from '../services/knowledge/graphAdapter';
import {
  CATEGORY_FILTER_LABELS,
  filterGraphByPerspectiveAndCategory,
  getAvailableCategoryFilters,
  type GraphCategoryFilter,
} from '../services/knowledge/graphFilters';
import { buildRelationshipEdgeId } from '../services/knowledge/graphIdentity';
import { mergeLoreAndWikimediaKnowledge } from '../services/knowledge/knowledgeMerger';
import { KnowledgeProviderError } from '../services/knowledge/KnowledgeProvider';
import {
  localLoreProvider,
  type LoreResolvedBundle,
} from '../services/knowledge/localLoreProvider';
import {
  DEFAULT_SPOILER_POLICY,
  shouldHideSpoiler,
  SPOILER_POLICY_OPTIONS,
} from '../services/knowledge/spoilerPolicy';
import { enrichTopicWithWikidata } from '../services/knowledge/wikidataEnrichment';
import { wikidataProvider } from '../services/knowledge/wikidataProvider';
import { wikipediaProvider } from '../services/knowledge/wikipediaProvider';
import type { DiscoveryMode } from '../types/discovery';
import type {
  GraphConceptNode,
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
  isLoading: boolean;
  loadError: string | null;
  onRetry: () => void;
  panelOpen: boolean;
  onTogglePanel: () => void;
  onClosePanel: () => void;
  onSelectCuratedTopic: (topicId: string) => void;
}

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

function ExploreWorkspace({
  headerTitle,
  headerMode,
  headerModeLabel,
  dataset,
  knowledgeTopic,
  wikidataState,
  allowDynamicExpansion,
  activeCuratedId,
  noticeText,
  isLoading,
  loadError,
  onRetry,
  panelOpen,
  onTogglePanel,
  onClosePanel,
  onSelectCuratedTopic,
}: ExploreWorkspaceProps) {
  const [conceptNodes, setConceptNodes] = useState<GraphConceptNode[]>(
    dataset.initialNodes
  );
  const [relationshipEdges, setRelationshipEdges] = useState<
    GraphRelationshipEdge[]
  >(dataset.initialEdges);
  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    dataset.rootTopicId
  );
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [expandedNodeIds, setExpandedNodeIds] = useState<string[]>([]);
  const [lastExpandedNodeId, setLastExpandedNodeId] = useState<string | null>(
    null
  );
  const [nodeExpansionStatusMap, setNodeExpansionStatusMap] = useState<
    Record<string, NodeExpansionStatus>
  >({});
  const [expansionErrors, setExpansionErrors] = useState<
    Record<string, string>
  >({});
  const [perspective, setPerspective] = useState<ExplorationPerspective>('all');
  const [categoryFilter, setCategoryFilter] =
    useState<GraphCategoryFilter>('all');
  const [spoilerPolicy, setSpoilerPolicy] = useLocalStorage<SpoilerPolicy>(
    'rh.spoilerPolicy',
    DEFAULT_SPOILER_POLICY
  );
  const [revealedSpoilerIds, setRevealedSpoilerIds] = useState<Set<string>>(
    () => new Set()
  );
  const [spoilerDismissed, setSpoilerDismissed] = useState(false);

  const [lazyNodeDetails, setLazyNodeDetails] =
    useState<LazyNodeDetailsState | null>(null);
  const lazyDetailsCacheRef = useRef<Map<string, LazyNodeDetailsState>>(
    new Map()
  );
  const panelScrollPositionsRef = useRef<Map<string, number>>(new Map());
  const activeSelectionRef = useRef<string>(dataset.rootTopicId);
  const nodesRef = useRef<GraphConceptNode[]>(conceptNodes);
  const edgesRef = useRef<GraphRelationshipEdge[]>(relationshipEdges);

  useEffect(() => {
    nodesRef.current = conceptNodes;
    edgesRef.current = relationshipEdges;
  }, [conceptNodes, relationshipEdges]);

  const loadLazyDetailsForNode = useCallback(
    async (nodeId: string, forceRetry = false) => {
      activeSelectionRef.current = nodeId;

      if (!allowDynamicExpansion || nodeId === dataset.rootTopicId) {
        setLazyNodeDetails(null);
        return;
      }

      if (!/^Q[1-9]\d*$/.test(nodeId)) {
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

      setLazyNodeDetails({ nodeId, status: 'loading' });

      try {
        const entity = await wikidataProvider.getEntity(nodeId);
        if (activeSelectionRef.current !== nodeId) return;

        const enwikiTitle = entity.sitelinks.enwiki?.title;
        if (!enwikiTitle) {
          const wikidataOnly: LazyNodeDetailsState = {
            nodeId,
            status: 'wikidata-only',
            wikidataDescription: entity.description,
            wikidataUrl: entity.source.url,
          };
          lazyDetailsCacheRef.current.set(nodeId, wikidataOnly);
          setLazyNodeDetails(wikidataOnly);
          return;
        }

        const wikiTopic = await wikipediaProvider.getTopicByTitle(enwikiTitle);
        if (activeSelectionRef.current !== nodeId) return;

        const readyState: LazyNodeDetailsState = {
          nodeId,
          status: 'ready',
          topic: wikiTopic,
          wikidataDescription: entity.description,
          wikidataUrl: entity.source.url,
        };
        lazyDetailsCacheRef.current.set(nodeId, readyState);
        setLazyNodeDetails(readyState);
      } catch (error) {
        if (activeSelectionRef.current !== nodeId) return;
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
    [allowDynamicExpansion, dataset.rootTopicId]
  );

  const handleSelectNode = useCallback(
    (nodeId: string) => {
      setSelectedEdgeId(null);
      setSelectedNodeId(nodeId);
      void loadLazyDetailsForNode(nodeId);
    },
    [loadLazyDetailsForNode]
  );

  const handleExpandNode = useCallback(
    async (nodeId: string) => {
      // Curated static expansion
      const staticExpansion = dataset.expansions[nodeId];
      if (staticExpansion) {
        setLastExpandedNodeId(nodeId);
        setExpandedNodeIds((prev) =>
          prev.includes(nodeId) ? prev : [...prev, nodeId]
        );
        setNodeExpansionStatusMap((prev) => ({
          ...prev,
          [nodeId]: 'expanded',
        }));

        setConceptNodes((prev) => {
          const existingIds = new Set(prev.map((n) => n.id));
          const newNodes = staticExpansion.nodes.filter(
            (n) => !existingIds.has(n.id)
          );
          return newNodes.length > 0 ? [...prev, ...newNodes] : prev;
        });

        setRelationshipEdges((prev) => {
          const existingIds = new Set(prev.map((e) => e.id));
          const newEdges = staticExpansion.edges.filter(
            (e) => !existingIds.has(e.id)
          );
          return newEdges.length > 0 ? [...prev, ...newEdges] : prev;
        });
        return;
      }

      if (!allowDynamicExpansion) return;

      const targetNode = nodesRef.current.find((n) => n.id === nodeId);
      const isWikidataNode = /^Q[1-9]\d*$/.test(nodeId);
      const isLoreNode =
        nodeId.startsWith('lore:') || Boolean(targetNode?.loreEntityId);

      if (!isWikidataNode && !isLoreNode) return;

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

      setNodeExpansionStatusMap((prev) => ({ ...prev, [nodeId]: 'loading' }));
      setExpansionErrors((prev) => {
        const next = { ...prev };
        delete next[nodeId];
        return next;
      });

      try {
        let workingNodes = [...nodesRef.current];
        let workingEdges = [...edgesRef.current];
        let totalAdded = 0;

        // 1. Check local lore pack expansion first (works 100% offline)
        const loreLookupId = targetNode?.loreEntityId ?? nodeId;
        const loreBundle = await localLoreProvider
          .resolveEntityBundle(loreLookupId)
          .catch(() => null);

        if (loreBundle && loreBundle.relationships.length > 0) {
          const existingIds = new Set(workingNodes.map((n) => n.id));
          const existingEdgeIds = new Set(workingEdges.map((e) => e.id));
          let loreAddedForNode = 0;

          for (const item of loreBundle.relationships) {
            const targetId =
              item.targetEntity.wikidataId ??
              `lore:${loreBundle.pack.metadata.packId}:${item.targetEntity.id}`;
            if (targetId === nodeId) continue;

            if (!existingIds.has(targetId)) {
              if (loreAddedForNode >= DEFAULT_GRAPH_LIMITS.perExpansion) continue;
              if (workingNodes.length >= DEFAULT_GRAPH_LIMITS.hardMaxNodes) break;

              workingNodes.push({
                id: targetId,
                title: item.targetEntity.name,
                category: item.targetEntity.category,
                summary: item.targetEntity.description,
                mode:
                  item.targetEntity.category === 'Creative Work'
                    ? 'real-world'
                    : 'fictional',
                fictionalCategory: item.targetEntity.category,
                canonStatus: item.targetEntity.canonStatus,
                continuity: item.targetEntity.continuity,
                universeName: loreBundle.universe.name,
                provenance: 'lore-pack',
                wikidataId: item.targetEntity.wikidataId,
                loreEntityId: `lore:${loreBundle.pack.metadata.packId}:${item.targetEntity.id}`,
                source: item.relationship.provenance,
                loreSource: item.relationship.provenance,
              });
              existingIds.add(targetId);
              loreAddedForNode += 1;
              totalAdded += 1;
            }

            const edgeId = buildRelationshipEdgeId({
              sourceId: nodeId,
              propertyId: item.relationship.propertyId,
              targetId,
            });
            if (!existingEdgeIds.has(edgeId)) {
              workingEdges.push({
                id: edgeId,
                source: nodeId,
                target: targetId,
                label: item.relationship.label,
                propertyId: item.relationship.propertyId,
                perspective: item.perspective,
                continuity: item.continuity,
                statementId: item.relationship.statementId,
                qualifiers: item.relationship.qualifiers,
                provenance: item.relationship.provenance,
              });
              existingEdgeIds.add(edgeId);
              totalAdded += 1;
            }
          }
        }

        // 2. Enrich with Wikidata relationships when node has a Q-ID
        const wikidataId = targetNode?.wikidataId ?? (isWikidataNode ? nodeId : null);
        if (wikidataId) {
          try {
            const enrichment = await enrichTopicWithWikidata(wikidataId);
            const remainingBudget = Math.max(
              0,
              DEFAULT_GRAPH_LIMITS.perExpansion - totalAdded
            );
            const merged = mergeRelationshipsIntoGraph({
              currentNodes: workingNodes,
              currentEdges: workingEdges,
              sourceNodeId: nodeId,
              relationships: enrichment.relationships,
              maxNewNodes: remainingBudget,
              limits: DEFAULT_GRAPH_LIMITS,
            });

            workingNodes = merged.nodes.map((n) =>
              n.id === nodeId
                ? {
                    ...n,
                    mode: enrichment.contentMode,
                    classification: enrichment.classification,
                    category: n.loreSource
                      ? n.category
                      : enrichment.classificationLabel,
                  }
                : n
            );
            workingEdges = merged.edges;
            totalAdded += merged.addedNodeCount + merged.addedEdgeCount;
          } catch (wikiErr) {
            // If local lore already expanded nodes, succeed gracefully offline
            if (totalAdded === 0) {
              throw wikiErr;
            }
          }
        }

        setLastExpandedNodeId(nodeId);
        setConceptNodes(workingNodes);
        setRelationshipEdges(workingEdges);

        if (totalAdded === 0) {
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
        }
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to expand connections right now.';
        setNodeExpansionStatusMap((prev) => ({ ...prev, [nodeId]: 'failed' }));
        setExpansionErrors((prev) => ({ ...prev, [nodeId]: message }));
      }
    },
    [dataset.expansions, allowDynamicExpansion, nodeExpansionStatusMap]
  );

  const handleResetGraph = useCallback(() => {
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
  }, [dataset]);

  const selectedNode = useMemo(
    () =>
      conceptNodes.find((n) => n.id === selectedNodeId) ??
      conceptNodes[0] ??
      dataset.initialNodes[0],
    [conceptNodes, selectedNodeId, dataset.initialNodes]
  );

  const selectedEdge = useMemo(
    () =>
      selectedEdgeId
        ? relationshipEdges.find((e) => e.id === selectedEdgeId) ?? null
        : null,
    [selectedEdgeId, relationshipEdges]
  );

  const edgeSourceNode = useMemo(
    () =>
      selectedEdge
        ? conceptNodes.find((n) => n.id === selectedEdge.source) ?? null
        : null,
    [selectedEdge, conceptNodes]
  );

  const edgeTargetNode = useMemo(
    () =>
      selectedEdge
        ? conceptNodes.find((n) => n.id === selectedEdge.target) ?? null
        : null,
    [selectedEdge, conceptNodes]
  );

  const connectedEntries = useMemo(() => {
    const nodeMap = new Map(conceptNodes.map((n) => [n.id, n]));
    const entries: {
      node: GraphConceptNode;
      relation: string;
      edgeId: string;
    }[] = [];

    for (const edge of relationshipEdges) {
      if (edge.source === selectedNode.id) {
        const target = nodeMap.get(edge.target);
        if (target) {
          entries.push({
            node: target,
            relation: edge.label,
            edgeId: edge.id,
          });
        }
      } else if (edge.target === selectedNode.id) {
        const source = nodeMap.get(edge.source);
        if (source) {
          entries.push({
            node: source,
            relation: edge.label,
            edgeId: edge.id,
          });
        }
      }
    }
    return entries;
  }, [conceptNodes, relationshipEdges, selectedNode.id]);

  const showPerspectiveSelector = useMemo(() => {
    const cls = wikidataState.data?.classification;
    return (
      headerMode === 'fictional' ||
      cls === 'fictional-entity' ||
      cls === 'fictional-work' ||
      cls === 'mythological'
    );
  }, [headerMode, wikidataState.data?.classification]);

  const showSpoilerNotice = useMemo(() => {
    if (spoilerDismissed) return false;
    const cls = wikidataState.data?.classification;
    return (
      cls === 'fictional-entity' ||
      cls === 'fictional-work' ||
      (headerMode === 'fictional' && Boolean(knowledgeTopic))
    );
  }, [spoilerDismissed, wikidataState.data?.classification, headerMode, knowledgeTopic]);

  const { visibleNodes, visibleEdges } = useMemo(
    () =>
      filterGraphByPerspectiveAndCategory({
        nodes: conceptNodes,
        edges: relationshipEdges,
        rootTopicId: dataset.rootTopicId,
        perspective: showPerspectiveSelector ? perspective : 'all',
        categoryFilter: showPerspectiveSelector ? categoryFilter : 'all',
        rootClassification: wikidataState.data?.classification,
      }),
    [
      conceptNodes,
      relationshipEdges,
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
  const visibleEdgeIds = useMemo(
    () => new Set(visibleEdges.map((e) => e.id)),
    [visibleEdges]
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

  const isMythologyContext =
    wikidataState.data?.classification === 'mythological' ||
    dataset.initialNodes[0]?.classification === 'mythological';

  const hiddenSpoilerNodeIds = useMemo(() => {
    const set = new Set<string>();
    if (!showPerspectiveSelector) return set;
    for (const node of conceptNodes) {
      if (node.isCentral) continue;
      const hide = shouldHideSpoiler({
        spoilerStatus: node.spoilerStatus,
        policy: spoilerPolicy,
        isMythological: isMythologyContext,
        isIndividuallyRevealed: revealedSpoilerIds.has(node.id),
        isFictionalContext: showPerspectiveSelector,
      });
      if (hide) set.add(node.id);
    }
    return set;
  }, [
    showPerspectiveSelector,
    conceptNodes,
    spoilerPolicy,
    isMythologyContext,
    revealedSpoilerIds,
  ]);

  const hiddenSpoilerEdgeIds = useMemo(() => {
    const set = new Set<string>();
    if (!showPerspectiveSelector) return set;
    for (const edge of relationshipEdges) {
      const hide =
        hiddenSpoilerNodeIds.has(edge.target) ||
        shouldHideSpoiler({
          spoilerStatus: edge.spoilerStatus,
          policy: spoilerPolicy,
          isMythological: isMythologyContext,
          isIndividuallyRevealed: revealedSpoilerIds.has(edge.id),
          isFictionalContext: showPerspectiveSelector,
        });
      if (hide) set.add(edge.id);
    }
    return set;
  }, [
    showPerspectiveSelector,
    relationshipEdges,
    hiddenSpoilerNodeIds,
    spoilerPolicy,
    isMythologyContext,
    revealedSpoilerIds,
  ]);

  const handleRevealSpoiler = useCallback((itemId: string) => {
    setRevealedSpoilerIds((prev) => {
      const next = new Set(prev);
      next.add(itemId);
      return next;
    });
  }, []);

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
    !selectedNode.isCentral &&
    (Boolean(dataset.expansions[selectedNode.id]) ||
      (allowDynamicExpansion && Boolean(selectedNode.wikidataId)));

  const selectedExpansionStatus: NodeExpansionStatus =
    nodeExpansionStatusMap[selectedNode.id] ??
    (expandedNodeIds.includes(selectedNode.id) ? 'expanded' : 'unexpanded');

  return (
    <div className="flex h-full min-h-[calc(100vh-3.5rem)] flex-col md:min-h-screen">
      {/* Top workspace bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#12151B] px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#1A1E26] px-2.5 py-1.5 text-xs font-medium text-[#9CA3AF] transition-colors hover:text-[#F2EFE9]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Home
          </Link>

          <div className="flex items-center gap-2.5">
            <h1 className="font-editorial text-lg font-normal text-[#F2EFE9] sm:text-xl">
              {headerTitle}
            </h1>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${badge.className}`}
            >
              {badge.label}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden text-xs text-[#999BA5] sm:inline">
            {visibleNodes.length}
            {visibleNodes.length !== conceptNodes.length
              ? ` / ${conceptNodes.length}`
              : ''}{' '}
            nodes · Double-click or + to expand
          </span>

          <button
            type="button"
            onClick={onTogglePanel}
            aria-label={panelOpen ? 'Hide topic panel' : 'Show topic panel'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#1A1E26] px-3 py-1.5 text-xs font-medium text-[#F2EFE9] transition-colors hover:bg-[#212631]"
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
        </div>
      </div>

      {/* Topic switcher safe bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#101318] px-4 py-2 sm:px-6">
        <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
          {SAMPLE_TOPICS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectCuratedTopic(t.id)}
              className={`shrink-0 whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                t.id === activeCuratedId
                  ? 'border-[#8B7CF6]/50 bg-[#1D222B] text-[#F2EFE9]'
                  : 'border-white/[0.07] bg-[#15181E] text-[#9CA3AF] hover:border-white/15 hover:text-[#F2EFE9]'
              }`}
            >
              {t.title}
            </button>
          ))}
        </div>

        {(showPerspectiveSelector ||
          graphLimitReached ||
          softWarningReached ||
          noticeText) && (
          <div className="flex flex-wrap items-center gap-3">
            {showPerspectiveSelector && (
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Exploration perspective"
                  className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#15171C] p-0.5"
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
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        perspective === item.id
                          ? 'bg-[#21242C] text-[#F0EFEA]'
                          : 'text-[#999BA5] hover:text-[#F0EFEA]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <div
                  role="group"
                  aria-label="Spoiler policy"
                  className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#15171C] p-0.5"
                >
                  <ShieldAlert className="ml-1.5 h-3 w-3 text-[#A78BFA]" />
                  {SPOILER_POLICY_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.description}
                      onClick={() => setSpoilerPolicy(opt.id)}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        spoilerPolicy === opt.id
                          ? 'bg-[#21242C] text-[#F0EFEA]'
                          : 'text-[#999BA5] hover:text-[#F0EFEA]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(graphLimitReached || softWarningReached || noticeText) && (
              <p className="flex items-center gap-1.5 text-xs text-[#9CA3AF]">
                <Info className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                <span>
                  {graphLimitReached
                    ? `Graph safety limit reached (${DEFAULT_GRAPH_LIMITS.hardMaxNodes} nodes). Reset graph to explore a new branch.`
                    : softWarningReached
                      ? `Large graph (${conceptNodes.length}/${DEFAULT_GRAPH_LIMITS.hardMaxNodes} nodes).`
                      : noticeText}
                </span>
              </p>
            )}
          </div>
        )}
      </div>

      {/* Universe Context & Category Filters Bar */}
      {(universeName || availableCategories.length > 2) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#101114] px-4 py-2 text-xs sm:px-6">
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
            <div className="flex flex-wrap items-center gap-1.5">
              <div
                role="group"
                aria-label="Category filter"
                className="flex items-center gap-1 overflow-x-auto"
              >
                {availableCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      categoryFilter === cat
                        ? 'border-[#A78BFA]/50 bg-[#191B21] text-[#F0EFEA]'
                        : 'border-white/[0.07] bg-transparent text-[#999BA5] hover:text-[#F0EFEA]'
                    }`}
                  >
                    {CATEGORY_FILTER_LABELS[cat]}
                  </button>
                ))}
              </div>

              {(categoryFilter !== 'all' || perspective !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('all');
                    setPerspective('all');
                  }}
                  className="rounded-md px-2 py-0.5 text-[11px] font-medium text-[#67D9E8] hover:underline"
                >
                  Clear Filters
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {isSelectedNodeHiddenByFilter && (
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] bg-[#15171C] px-4 py-1.5 text-xs text-[#999BA5] sm:px-6">
          <span>
            Selected node “{selectedNode.title}” is hidden by the active
            category or perspective filter.
          </span>
          <button
            type="button"
            onClick={() => {
              setCategoryFilter('all');
              setPerspective('all');
            }}
            className="font-medium text-[#67D9E8] hover:underline"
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
            className="rounded p-1 text-amber-200/80 hover:bg-amber-400/10 hover:text-amber-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main split workspace */}
      <div className="relative flex flex-1 overflow-hidden">
        <div className="relative flex-1 overflow-hidden">
          {(isLoading || wikidataState.status === 'loading') && (
            <div className="absolute top-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/[0.1] bg-[#15181E]/95 px-4 py-1.5 text-xs text-[#F2EFE9] shadow-lg">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38BDF8]" />
              <span>
                {isLoading
                  ? 'Retrieving topic from Wikipedia…'
                  : 'Loading Wikidata connections…'}
              </span>
            </div>
          )}

          {loadError && (
            <div className="absolute top-4 left-1/2 z-20 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center justify-between gap-3 rounded-xl border border-amber-400/30 bg-[#181B22]/95 px-4 py-3 text-xs shadow-xl">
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
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-[#1F242E] px-2.5 py-1.5 font-medium text-[#F2EFE9] hover:border-[#38BDF8]/40"
              >
                <RefreshCw className="h-3 w-3" />
                Retry
              </button>
            </div>
          )}

          <KnowledgeGraphCanvas
            dataset={dataset}
            conceptNodes={conceptNodes}
            relationshipEdges={relationshipEdges}
            selectedNodeId={selectedNodeId}
            selectedEdgeId={selectedEdgeId}
            expandedNodeIds={expandedNodeIds}
            lastExpandedNodeId={lastExpandedNodeId}
            nodeExpansionStatusMap={nodeExpansionStatusMap}
            visibleNodeIds={visibleNodeIds}
            visibleEdgeIds={visibleEdgeIds}
            hiddenSpoilerNodeIds={hiddenSpoilerNodeIds}
            hiddenSpoilerEdgeIds={hiddenSpoilerEdgeIds}
            allowDynamicExpansion={allowDynamicExpansion}
            onSelectNode={handleSelectNode}
            onSelectEdge={setSelectedEdgeId}
            onExpandNode={handleExpandNode}
            onResetGraph={handleResetGraph}
          />
        </div>

        {panelOpen && (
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
            graphLimitReached={graphLimitReached}
            onExpandNode={handleExpandNode}
            onSelectNode={handleSelectNode}
            onSelectEdge={setSelectedEdgeId}
            onRetryLazyNodeDetails={(id) => void loadLazyDetailsForNode(id, true)}
            isNodeSpoilerHidden={hiddenSpoilerNodeIds.has(selectedNode.id)}
            isEdgeSpoilerHidden={
              selectedEdge ? hiddenSpoilerEdgeIds.has(selectedEdge.id) : false
            }
            onRevealSpoiler={handleRevealSpoiler}
            onClose={onClosePanel}
            scrollPositionsRef={panelScrollPositionsRef}
          />
        )}
      </div>
    </div>
  );
}

export function ExplorePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const topicParam = searchParams.get('topic');
  const queryParam = searchParams.get('q');
  const modeParam = searchParams.get('mode') as DiscoveryMode | null;

  const [panelOpen, setPanelOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  const [retrievedTopic, setRetrievedTopic] = useState<KnowledgeTopic | null>(
    null
  );
  const [fetchState, setFetchState] = useState<{
    completedKey: string | null;
    error: string | null;
  }>({ completedKey: null, error: null });
  const [retryTick, setRetryTick] = useState(0);

  const [wikidataResultState, setWikidataResultState] = useState<{
    completedKey: string | null;
    data: WikidataEnrichmentResult | null;
    error: string | null;
  }>({ completedKey: null, data: null, error: null });

  const [loreBundleState, setLoreBundleState] = useState<{
    key: string | null;
    bundle: LoreResolvedBundle | null;
  }>({ key: null, bundle: null });

  const isLoreTopicParam = Boolean(topicParam?.startsWith('lore:'));
  const isWikiTopicParam = Boolean(topicParam?.startsWith('wiki:'));
  const isRemoteQuery = !topicParam && Boolean(queryParam);

  const remoteRequestKey = isWikiTopicParam
    ? `id:${topicParam}:${retryTick}`
    : isRemoteQuery
      ? `q:${queryParam}:${retryTick}`
      : null;

  const isLoading =
    remoteRequestKey !== null && fetchState.completedKey !== remoteRequestKey;
  const loadError =
    remoteRequestKey !== null && fetchState.completedKey === remoteRequestKey
      ? fetchState.error
      : null;

  // Fetch Wikipedia topic when ?topic=wiki:... or ?q=...&mode=real-world is requested
  useEffect(() => {
    if (!remoteRequestKey) return;

    const controller = new AbortController();

    const request =
      isWikiTopicParam && topicParam
        ? wikipediaProvider.getTopicById(topicParam, {
            signal: controller.signal,
          })
        : wikipediaProvider.getTopicByTitle(queryParam ?? '', {
            signal: controller.signal,
          });

    request
      .then((topic) => {
        if (controller.signal.aborted) return;
        setRetrievedTopic(topic);
        setFetchState({ completedKey: remoteRequestKey, error: null });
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
            : 'Unable to load topic from Wikipedia.';
        setFetchState({ completedKey: remoteRequestKey, error: message });
      });

    return () => {
      controller.abort();
    };
  }, [remoteRequestKey, isWikiTopicParam, topicParam, queryParam]);

  const activeMode: DiscoveryMode | null =
    modeParam === 'real-world' || modeParam === 'fictional' ? modeParam : null;

  const curatedResolution = useMemo(() => {
    if (topicParam && !topicParam.startsWith('wiki:')) {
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

  const usingRetrievedTopic =
    (isWikiTopicParam || isRemoteQuery) && retrievedTopic !== null;

  const loreLookupKey = isLoreTopicParam
    ? topicParam
    : usingRetrievedTopic && retrievedTopic?.wikidataId
      ? retrievedTopic.wikidataId
      : null;

  useEffect(() => {
    if (!loreLookupKey) return;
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
  }, [loreLookupKey]);

  const activeLoreBundle =
    loreLookupKey && loreBundleState.key === loreLookupKey
      ? loreBundleState.bundle
      : null;

  const activeWikidataId =
    activeLoreBundle?.entity.wikidataId ??
    (usingRetrievedTopic && retrievedTopic?.wikidataId
      ? retrievedTopic.wikidataId
      : null);

  const wikidataRequestKey = activeWikidataId
    ? `${activeLoreBundle?.topic.id ?? retrievedTopic?.id}:${activeWikidataId}`
    : null;

  useEffect(() => {
    if (!activeWikidataId || !wikidataRequestKey) return;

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
  }, [activeWikidataId, wikidataRequestKey]);

  const wikidataState: WikidataPanelState = useMemo(() => {
    if (!usingRetrievedTopic && !activeLoreBundle) {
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
    activeWikidataId,
    wikidataRequestKey,
    wikidataResultState,
  ]);

  const activeEnrichment =
    (usingRetrievedTopic || Boolean(activeLoreBundle)) &&
    wikidataState.status === 'ready' &&
    wikidataState.data?.entity.id === activeWikidataId
      ? wikidataState.data
      : null;

  const usingDynamicOrLore = usingRetrievedTopic || Boolean(activeLoreBundle);

  const activeDataset = useMemo(() => {
    if (activeLoreBundle) {
      return mergeLoreAndWikimediaKnowledge({
        loreBundle: activeLoreBundle,
        wikiTopic: usingRetrievedTopic ? retrievedTopic : null,
        wikidataEnrichment: activeEnrichment,
        limits: DEFAULT_GRAPH_LIMITS,
      }).dataset;
    }
    if (usingRetrievedTopic && retrievedTopic) {
      return buildInitialDynamicGraphDataset(
        retrievedTopic,
        activeEnrichment,
        DEFAULT_GRAPH_LIMITS
      );
    }
    return getGraphDatasetForTopic(curatedResolution.topic);
  }, [
    activeLoreBundle,
    usingRetrievedTopic,
    retrievedTopic,
    activeEnrichment,
    curatedResolution.topic,
  ]);

  const handleSelectCuratedTopic = (topicId: string) => {
    const exists = SAMPLE_TOPICS.some((t) => t.id === topicId);
    if (!exists) return;
    setRetrievedTopic(null);
    setFetchState({ completedKey: null, error: null });
    setWikidataResultState({ completedKey: null, data: null, error: null });
    setSearchParams({ topic: topicId });
  };

  if ((isWikiTopicParam || isRemoteQuery) && !retrievedTopic) {
    return (
      <div className="flex h-full min-h-[calc(100vh-3.5rem)] flex-col md:min-h-screen">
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
            <div className="max-w-md rounded-2xl border border-white/[0.08] bg-[#15181E] p-6 shadow-xl">
              <AlertCircle className="mx-auto h-6 w-6 text-amber-400" />
              <h1 className="font-editorial mt-3 text-2xl font-normal text-[#F2EFE9]">
                Topic could not be loaded
              </h1>
              <p className="mt-2 text-sm text-[#9CA3AF]">
                {loadError ??
                  'No matching Wikipedia article was found for this query.'}
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setRetryTick((t) => t + 1)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B7CF6] px-4 py-2 text-xs font-medium text-[#0F1115] hover:bg-[#9D90F8]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </button>
                <Link
                  to="/"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#1A1E26] px-4 py-2 text-xs font-medium text-[#F2EFE9] hover:bg-[#212631]"
                >
                  Back to Home
                </Link>
              </div>

              <div className="mt-6 border-t border-white/[0.07] pt-4">
                <p className="text-[11px] uppercase tracking-wider text-[#6B7280]">
                  Curated Offline Topics
                </p>
                <div className="mt-2.5 flex flex-wrap justify-center gap-1.5">
                  {SAMPLE_TOPICS.slice(0, 4).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleSelectCuratedTopic(t.id)}
                      className="rounded-lg border border-white/[0.08] bg-[#1A1E26] px-2.5 py-1 text-xs text-[#9CA3AF] hover:border-[#8B7CF6]/40 hover:text-[#F2EFE9]"
                    >
                      {t.title}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  let noticeText: string | null = null;
  if (usingRetrievedTopic && retrievedTopic) {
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
        'Wikidata enrichment unavailable — showing Wikipedia summary.';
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

  const workspaceKey = `${activeDataset.rootTopicId}:${activeEnrichment ? 'enriched' : 'base'}:${activeLoreBundle ? 'lore' : 'nolore'}`;

  return (
    <ExploreWorkspace
      key={workspaceKey}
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
      allowDynamicExpansion={usingDynamicOrLore}
      activeCuratedId={
        usingDynamicOrLore ? null : curatedFallback.id
      }
      noticeText={noticeText}
      isLoading={isLoading}
      loadError={loadError}
      onRetry={() => setRetryTick((t) => t + 1)}
      panelOpen={panelOpen}
      onTogglePanel={() => setPanelOpen((prev) => !prev)}
      onClosePanel={() => setPanelOpen(false)}
      onSelectCuratedTopic={handleSelectCuratedTopic}
    />
  );
}
