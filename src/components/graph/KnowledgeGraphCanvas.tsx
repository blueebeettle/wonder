import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  type Edge,
  type FitViewOptions,
  type Node,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  Crosshair,
  Expand,
  Focus,
  Home,
  LayoutGrid,
  Maximize2,
  Minus,
  MoreHorizontal,
  Network,
  Plus,
  RotateCcw,
  Shrink,
  X,
} from 'lucide-react';
import { useViewport } from '@xyflow/react';
import type { EntityClassification } from '../../types/knowledge';
import {
  assignGraphNodeGroups,
  computeGroupedNetworkLayout,
  computeGroupRegionsFromPositions,
  placeIncrementalOrganizedNodes,
  type GraphGroupRegion,
} from '../../utils/groupedGraphLayout';
import { presentRelationship } from '../../services/knowledge/relationshipPresentation';
import type {
  GraphConceptNode,
  GraphLayoutMode,
  GraphRelationshipEdge,
  KnowledgeGraphDataset,
  NodeExpansionStatus,
  RelationshipEdgeData,
  TopicNodeData,
} from '../../types/graph';
import {
  CONCEPT_NODE_HEIGHT,
  CONCEPT_NODE_WIDTH,
  layoutGraphWithElk,
} from '../../utils/elkLayout';
import { placeIncrementalNodes } from '../../utils/incrementalLayout';
import {
  buildEdgeAccessibleLabels,
  buildNodeAccessibleLabel,
} from '../../utils/graphAccessibility';
import {
  initialZoomBand,
  nextZoomBand,
  type ZoomBand,
} from '../../utils/zoomLabelPolicy';
import {
  computeReadableInitialZoom,
  DEFAULT_NODE_TITLE_CSS_PX,
  isMobileGraphViewport,
} from '../../utils/graphCamera';
import { GraphViewContext } from './graphViewContext';
import { TopicGraphEdge } from './TopicGraphEdge';
import { TopicGraphNode } from './TopicGraphNode';

const NODE_TYPES = {
  topicNode: TopicGraphNode,
};

const EDGE_TYPES = {
  relationshipEdge: TopicGraphEdge,
};

const SAFE_AREA_FIT_OPTIONS: FitViewOptions = {
  padding: {
    top: '28px',
    right: '24px',
    bottom: '88px',
    left: '24px',
  },
  duration: 240,
};

interface KnowledgeGraphCanvasProps {
  dataset: KnowledgeGraphDataset;
  conceptNodes: GraphConceptNode[];
  relationshipEdges: GraphRelationshipEdge[];
  selectedNodeId: string;
  selectedEdgeId?: string | null;
  expandedNodeIds: string[];
  lastExpandedNodeId?: string | null;
  nodeExpansionStatusMap?: Record<string, NodeExpansionStatus>;
  visibleNodeIds?: Set<string>;
  visibleEdgeIds?: Set<string>;
  hiddenSpoilerNodeIds?: Set<string>;
  hiddenSpoilerEdgeIds?: Set<string>;
  /** Recorded Journey exploration path (empty or single-root when no navigation history exists). */
  trail?: string[];
  rootClassification?: EntityClassification;
  isFictionalContext?: boolean;
  allowDynamicExpansion?: boolean;
  /** Show reviewed-spoiler-safe markers (fictional/mythological context only). */
  showSpoilerStatus?: boolean;
  /** True while Journey View is active and this canvas is parked off-screen. */
  isParked?: boolean;
  /** True when the tablet/mobile overlay drawer is open over the right edge (768-1023px). */
  reserveRightDrawer?: boolean;
  /** True when the mobile bottom sheet (<768px) is open, so the toolbar shifts above it. */
  hasMobileSheetOpen?: boolean;
  focusMode?: boolean;
  /** Spoiler-safe label for the focused topic shown in the Focus Mode indicator. */
  focusTargetLabel?: string;
  layoutMode?: GraphLayoutMode;
  onChangeLayoutMode?: (mode: GraphLayoutMode) => void;
  isFullscreen?: boolean;
  onSelectNode: (nodeId: string) => void;
  onSelectEdge?: (edgeId: string | null) => void;
  onExpandNode: (nodeId: string) => void;
  onResetGraph: () => void;
  onReturnToRoot?: () => void;
  onToggleFocusMode?: () => void;
  onToggleFullscreen?: () => void;
  initialNodePositions?: Map<string, { x: number; y: number }>;
  initialViewport?: { x: number; y: number; zoom: number } | null;
  onPersistGraphState?: (state: {
    positions: Map<string, { x: number; y: number }>;
    viewport: { x: number; y: number; zoom: number } | null;
  }) => void;
}

function toFlowNodes(
  conceptNodes: GraphConceptNode[],
  dataset: KnowledgeGraphDataset,
  selectedNodeId: string,
  highlightedNodeIds: Set<string>,
  expandedNodeIds: Set<string>,
  nodeExpansionStatusMap: Record<string, NodeExpansionStatus> | undefined,
  allowDynamicExpansion: boolean,
  newlyAddedIds: Set<string>,
  visibleNodeIds: Set<string> | undefined,
  hiddenSpoilerNodeIds: Set<string> | undefined,
  showSpoilerStatus: boolean,
  onExpandNode: (nodeId: string) => void,
  existingPositions?: Map<string, { x: number; y: number }>,
  visitedNodeIds?: Set<string>,
  dimUnrelated: boolean = false
): Node<TopicNodeData>[] {
  return conceptNodes.map((concept) => {
    const isSelected = concept.id === selectedNodeId;
    const isHighlighted = !isSelected && highlightedNodeIds.has(concept.id);
    const isDimmed = dimUnrelated && !isSelected && !isHighlighted;
    const hasStaticExpansion = Boolean(dataset.expansions[concept.id]);
    const canExpand = hasStaticExpansion || allowDynamicExpansion;
    const isExpanded = expandedNodeIds.has(concept.id);
    const isVisited = visitedNodeIds?.has(concept.id) ?? false;
    const expansionStatus: NodeExpansionStatus =
      nodeExpansionStatusMap?.[concept.id] ??
      (isExpanded ? 'expanded' : 'unexpanded');
    const isSpoilerHidden = hiddenSpoilerNodeIds?.has(concept.id) ?? false;

    return {
      id: concept.id,
      type: 'topicNode',
      ariaLabel: buildNodeAccessibleLabel(concept, isSpoilerHidden),
      hidden: visibleNodeIds ? !visibleNodeIds.has(concept.id) : false,
      position: existingPositions?.get(concept.id) ?? { x: 0, y: 0 },
      data: {
        id: concept.id,
        title: concept.title,
        category: concept.category,
        summary: concept.summary,
        mode: concept.mode,
        classification: concept.classification,
        isCentral: Boolean(concept.isCentral),
        isSelected,
        isHighlighted,
        isDimmed,
        canExpand,
        isExpanded,
        isVisited,
        expansionStatus,
        isNewlyAdded: newlyAddedIds.has(concept.id),
        isSpoilerHidden,
        isReviewedSafe:
          showSpoilerStatus && concept.spoilerStatus === 'reviewed-safe',
        onExpand: onExpandNode,
      },
    };
  });
}

function toFlowEdges(
  relationshipEdges: GraphRelationshipEdge[],
  conceptNodes: GraphConceptNode[],
  hiddenSpoilerNodeIds: Set<string> | undefined,
  selectedNodeId: string,
  selectedEdgeId: string | null,
  visibleEdgeIds: Set<string> | undefined,
  hiddenSpoilerEdgeIds: Set<string> | undefined,
  onSelectEdge?: (edgeId: string | null) => void,
  trailPairKeys?: Set<string>
): Edge<RelationshipEdgeData>[] {
  const hasNodeSelection = selectedNodeId.length > 0;
  const isInspectingEdge = Boolean(selectedEdgeId);
  const nodeById = new Map(conceptNodes.map((n) => [n.id, n]));

  // Group edges by unordered node pair to compute parallel offsets
  const pairGroups = new Map<string, GraphRelationshipEdge[]>();
  for (const edge of relationshipEdges) {
    const key =
      edge.source < edge.target
        ? `${edge.source}::${edge.target}`
        : `${edge.target}::${edge.source}`;
    const list = pairGroups.get(key) ?? [];
    list.push(edge);
    pairGroups.set(key, list);
  }

  return relationshipEdges.map((edge) => {
    const key =
      edge.source < edge.target
        ? `${edge.source}::${edge.target}`
        : `${edge.target}::${edge.source}`;
    const group = pairGroups.get(key) ?? [edge];
    const parallelIndex = group.findIndex((e) => e.id === edge.id);
    const parallelCount = group.length;
    const isParallelReversed = edge.source > edge.target;

    const isSelected = selectedEdgeId === edge.id;
    const isHighlighted =
      isSelected ||
      (hasNodeSelection &&
        (edge.source === selectedNodeId || edge.target === selectedNodeId));
    const isDimmed = isInspectingEdge && !isSelected;
    const pairKey =
      edge.source < edge.target
        ? `${edge.source}::${edge.target}`
        : `${edge.target}::${edge.source}`;
    const isOnExplorationPath = trailPairKeys?.has(pairKey) ?? false;

    const isSpoilerHidden =
      (hiddenSpoilerEdgeIds?.has(edge.id) ?? false) ||
      (hiddenSpoilerNodeIds?.has(edge.source) ?? false) ||
      (hiddenSpoilerNodeIds?.has(edge.target) ?? false);
    const sourceTitle = nodeById.get(edge.source)?.title ?? '';
    const targetTitle = nodeById.get(edge.target)?.title ?? '';
    const accessible = buildEdgeAccessibleLabels({
      edge,
      sourceTitle,
      targetTitle,
      isSpoilerHidden,
    });
    const displayLabel = isSpoilerHidden
      ? edge.label
      : presentRelationship({
          sourceTitle,
          targetTitle,
          relationLabel: edge.label,
          direction: 'outgoing',
          propertyId: edge.propertyId,
          isHidden: false,
        }).label;

    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: 'relationshipEdge',
      focusable: false,
      interactionWidth: 28,
      hidden: visibleEdgeIds ? !visibleEdgeIds.has(edge.id) : false,
      ariaLabel: accessible.description,
      data: {
        label: displayLabel,
        propertyId: edge.propertyId,
        isSelected,
        isHighlighted,
        isDimmed,
        isOnExplorationPath,
        isSpoilerHidden,
        evidenceCount: edge.groupedEdges?.length ?? 1,
        accessibleLabel: accessible.inspect,
        parallelIndex,
        parallelCount,
        isParallelReversed,
        onSelect: onSelectEdge ? (edgeId) => onSelectEdge(edgeId) : undefined,
      },
    };
  });
}

const GROUP_ACCENT_CLASSES: Record<string, { border: string; bg: string; pill: string }> = {
  structure: {
    border: 'border-[#8B7CF6]/35',
    bg: 'bg-[#8B7CF6]/[0.035]',
    pill: 'border-[#8B7CF6]/40 bg-[#141322]/95 text-[#D8D1FF]',
  },
  phenomena: {
    border: 'border-[#38BDF8]/35',
    bg: 'bg-[#38BDF8]/[0.03]',
    pill: 'border-[#38BDF8]/40 bg-[#101A24]/95 text-[#BAE6FD]',
  },
  astrophysics: {
    border: 'border-[#38BDF8]/35',
    bg: 'bg-[#38BDF8]/[0.03]',
    pill: 'border-[#38BDF8]/40 bg-[#101A24]/95 text-[#BAE6FD]',
  },
  theories: {
    border: 'border-[#34D399]/30',
    bg: 'bg-[#34D399]/[0.025]',
    pill: 'border-[#34D399]/40 bg-[#101D1A]/95 text-[#A7F3D0]',
  },
  concepts: {
    border: 'border-[#34D399]/30',
    bg: 'bg-[#34D399]/[0.025]',
    pill: 'border-[#34D399]/40 bg-[#101D1A]/95 text-[#A7F3D0]',
  },
  broader: {
    border: 'border-[#FBBF24]/30',
    bg: 'bg-[#FBBF24]/[0.025]',
    pill: 'border-[#FBBF24]/35 bg-[#1D1910]/95 text-[#FDE68A]',
  },
  people: {
    border: 'border-[#F472B6]/30',
    bg: 'bg-[#F472B6]/[0.025]',
    pill: 'border-[#F472B6]/35 bg-[#1E121B]/95 text-[#FBCFE8]',
  },
  characters: {
    border: 'border-[#F472B6]/30',
    bg: 'bg-[#F472B6]/[0.025]',
    pill: 'border-[#F472B6]/35 bg-[#1E121B]/95 text-[#FBCFE8]',
  },
  factions: {
    border: 'border-[#FB923C]/30',
    bg: 'bg-[#FB923C]/[0.025]',
    pill: 'border-[#FB923C]/35 bg-[#1E1610]/95 text-[#FED7AA]',
  },
  locations: {
    border: 'border-[#60A5FA]/30',
    bg: 'bg-[#60A5FA]/[0.025]',
    pill: 'border-[#60A5FA]/35 bg-[#111722]/95 text-[#BFDBFE]',
  },
  events: {
    border: 'border-[#FBBF24]/30',
    bg: 'bg-[#FBBF24]/[0.025]',
    pill: 'border-[#FBBF24]/35 bg-[#1D1910]/95 text-[#FDE68A]',
  },
};

const DEFAULT_GROUP_ACCENT = {
  border: 'border-white/[0.16]',
  bg: 'bg-white/[0.02]',
  pill: 'border-white/[0.18] bg-[#14161C]/95 text-[#D1D5DB]',
};

function GroupRegionsLayer({
  regions,
  hidden,
}: {
  regions: GraphGroupRegion[];
  hidden: boolean;
}) {
  const { x, y, zoom } = useViewport();
  if (hidden || regions.length === 0) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <div
        style={{
          transform: `translate(${x}px, ${y}px) scale(${zoom})`,
          transformOrigin: '0 0',
        }}
      >
        {regions.map((r) => {
          const accent = GROUP_ACCENT_CLASSES[r.id] ?? DEFAULT_GROUP_ACCENT;
          return (
            <div
              key={r.id}
              data-graph-group-region={r.id}
              style={{
                left: `${r.x}px`,
                top: `${r.y}px`,
                width: `${r.width}px`,
                height: `${r.height}px`,
              }}
              className={`absolute rounded-3xl border border-dashed ${accent.border} ${accent.bg}`}
            >
              <span
                data-graph-group-heading={r.id}
                className={`absolute -top-3.5 left-4 inline-flex items-center rounded-full border px-3 py-0.5 text-xs font-semibold tracking-wide shadow-sm ${accent.pill}`}
              >
                {r.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function KnowledgeGraphCanvasInner({
  dataset,
  conceptNodes,
  relationshipEdges,
  selectedNodeId,
  selectedEdgeId = null,
  expandedNodeIds,
  lastExpandedNodeId = null,
  nodeExpansionStatusMap,
  visibleNodeIds,
  visibleEdgeIds,
  hiddenSpoilerNodeIds,
  hiddenSpoilerEdgeIds,
  trail = [],
  rootClassification,
  isFictionalContext = false,
  allowDynamicExpansion = false,
  showSpoilerStatus = false,
  isParked = false,
  reserveRightDrawer = false,
  hasMobileSheetOpen = false,
  focusMode = false,
  focusTargetLabel,
  layoutMode = 'standard',
  onChangeLayoutMode,
  isFullscreen = false,
  onSelectNode,
  onSelectEdge,
  onExpandNode,
  onResetGraph,
  onReturnToRoot,
  onToggleFocusMode,
  onToggleFullscreen,
  initialNodePositions,
  initialViewport = null,
  onPersistGraphState,
}: KnowledgeGraphCanvasProps) {
  const { fitView, setViewport, setCenter, zoomIn, zoomOut, getViewport } =
    useReactFlow();
  const nodesInitialized = useNodesInitialized();
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<TopicNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<
    Edge<RelationshipEdgeData>
  >([]);
  const [zoomPercent, setZoomPercent] = useState(100);
  // Semantic zoom: the band (with hysteresis) decides which relationship labels are drawn. It only changes
  // when a threshold is crossed, so panning/zooming within a band never re-renders the edges.
  const [zoomBand, setZoomBand] = useState<ZoomBand>('high');
  const zoomBandRef = useRef<ZoomBand>('high');
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [offscreenBranchNodeIds, setOffscreenBranchNodeIds] = useState<
    string[]
  >([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef<Node<TopicNodeData>[]>([]);
  const layoutModeRef = useRef<GraphLayoutMode>(layoutMode);
  useEffect(() => {
    layoutModeRef.current = layoutMode;
  }, [layoutMode]);
  const layoutVersionRef = useRef<string>('');
  const pendingFitKeyRef = useRef<string>('');
  const pendingRestoreViewportRef = useRef<{
    x: number;
    y: number;
    zoom: number;
  } | null>(initialViewport);
  const restoredPositionsUsedRef = useRef(false);
  const newlyAddedIdsRef = useRef<Set<string>>(new Set());
  const isDraggingOrPanningRef = useRef(false);
  const lastInteractionEndRef = useRef(0);

  const persistCurrentGraphState = useCallback(
    (overrideNodes?: Node<TopicNodeData>[]) => {
      if (!onPersistGraphState) return;
      const sourceNodes = overrideNodes ?? nodesRef.current;
      const positions = new Map<string, { x: number; y: number }>();
      for (const n of sourceNodes) {
        positions.set(n.id, n.position);
      }
      onPersistGraphState({
        positions,
        viewport: getViewport(),
      });
    },
    [onPersistGraphState, getViewport]
  );

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  const expandedSet = useMemo(
    () => new Set(expandedNodeIds),
    [expandedNodeIds]
  );

  const visitedNodeIds = useMemo(
    () => (trail.length > 1 ? new Set(trail) : new Set<string>()),
    [trail]
  );

  const trailPairKeys = useMemo(() => {
    const set = new Set<string>();
    if (trail.length <= 1) return set;
    for (let i = 0; i < trail.length - 1; i++) {
      const a = trail[i];
      const b = trail[i + 1];
      set.add(a < b ? `${a}::${b}` : `${b}::${a}`);
    }
    return set;
  }, [trail]);

  const highlightedNodeIds = useMemo(() => {
    const set = new Set<string>();
    if (selectedEdgeId) {
      const activeEdge = relationshipEdges.find((e) => e.id === selectedEdgeId);
      if (activeEdge) {
        set.add(activeEdge.source);
        set.add(activeEdge.target);
      }
      return set;
    }
    for (const edge of relationshipEdges) {
      if (edge.source === selectedNodeId) set.add(edge.target);
      if (edge.target === selectedNodeId) set.add(edge.source);
    }
    return set;
  }, [relationshipEdges, selectedNodeId, selectedEdgeId]);

  const structuralKey = useMemo(
    () =>
      `${dataset.rootTopicId}:${conceptNodes.map((n) => n.id).join(',')}:${relationshipEdges.map((e) => e.id).join(',')}`,
    [dataset.rootTopicId, conceptNodes, relationshipEdges]
  );

  const recomputeRegionsForPositions = useCallback(
    (positions: ReadonlyMap<string, { x: number; y: number }>) => {
      const visibleConcepts = visibleNodeIds
        ? conceptNodes.filter((n) => visibleNodeIds.has(n.id))
        : conceptNodes;
      const visibleRels = visibleEdgeIds
        ? relationshipEdges.filter((e) => visibleEdgeIds.has(e.id))
        : relationshipEdges;
      const nodeGroups = assignGraphNodeGroups({
        nodes: visibleConcepts,
        edges: visibleRels,
        rootTopicId: dataset.rootTopicId,
        rootClassification,
        isFictionalContext,
        hiddenSpoilerNodeIds,
        hiddenSpoilerEdgeIds,
      });
      return computeGroupRegionsFromPositions({
        nodes: visibleConcepts,
        positions,
        nodeGroups,
        rootTopicId: dataset.rootTopicId,
      });
    },
    [
      visibleNodeIds,
      visibleEdgeIds,
      conceptNodes,
      relationshipEdges,
      dataset.rootTopicId,
      rootClassification,
      isFictionalContext,
      hiddenSpoilerNodeIds,
      hiddenSpoilerEdgeIds,
    ]
  );

  // Derive contextual group boundaries directly from current node positions when in Organized mode
  const groupRegions = useMemo(() => {
    if (layoutMode !== 'organized' || isParked || nodes.length === 0) {
      return [];
    }
    const posMap = new Map(nodes.map((n) => [n.id, n.position]));
    return recomputeRegionsForPositions(posMap);
  }, [layoutMode, isParked, nodes, recomputeRegionsForPositions]);

  // Initial ELK layout OR incremental outward placement on expansion
  useEffect(() => {
    let cancelled = false;
    if (layoutVersionRef.current === structuralKey) return;

    const currentFlowNodes = nodesRef.current;
    const existingMap = new Map(currentFlowNodes.map((n) => [n.id, n]));
    const isInitialOrReset =
      currentFlowNodes.length === 0 ||
      conceptNodes.length <= dataset.initialNodes.length;

    const effectiveSelectedNode = selectedEdgeId ? '' : selectedNodeId;

    if (isInitialOrReset) {
      newlyAddedIdsRef.current = new Set();
      setOffscreenBranchNodeIds([]);

      const canRestoreSavedPositions =
        !restoredPositionsUsedRef.current &&
        Boolean(initialNodePositions) &&
        initialNodePositions!.size > 0 &&
        conceptNodes.every((c) => initialNodePositions!.has(c.id));

      const initialFlowNodes = toFlowNodes(
        conceptNodes,
        dataset,
        effectiveSelectedNode,
        highlightedNodeIds,
        expandedSet,
        nodeExpansionStatusMap,
        allowDynamicExpansion,
        newlyAddedIdsRef.current,
        visibleNodeIds,
        hiddenSpoilerNodeIds,
        showSpoilerStatus,
        onExpandNode,
        canRestoreSavedPositions ? initialNodePositions : undefined,
        visitedNodeIds,
        Boolean(selectedEdgeId)
      );
      const initialFlowEdges = toFlowEdges(
        relationshipEdges,
        conceptNodes,
        hiddenSpoilerNodeIds,
        effectiveSelectedNode,
        selectedEdgeId,
        visibleEdgeIds,
        hiddenSpoilerEdgeIds,
        onSelectEdge,
        trailPairKeys
      );

      if (canRestoreSavedPositions) {
        restoredPositionsUsedRef.current = true;
        layoutVersionRef.current = structuralKey;
        pendingFitKeyRef.current = '';
        setNodes(initialFlowNodes);
        setEdges(initialFlowEdges);
        return;
      }

      layoutGraphWithElk(
        initialFlowNodes,
        initialFlowEdges,
        dataset.rootTopicId
      ).then((layoutedNodes) => {
        if (cancelled) return;
        layoutVersionRef.current = structuralKey;
        pendingFitKeyRef.current = structuralKey;
        setNodes(layoutedNodes);
        setEdges(initialFlowEdges);
        persistCurrentGraphState(layoutedNodes);
      });

      return () => {
        cancelled = true;
      };
    }

    // Incremental branch expansion: preserve ALL existing node positions
    const newConceptIds = conceptNodes
      .filter((c) => !existingMap.has(c.id))
      .map((c) => c.id);

    newlyAddedIdsRef.current = new Set(newConceptIds);

    const parentId =
      lastExpandedNodeId && existingMap.has(lastExpandedNodeId)
        ? lastExpandedNodeId
        : dataset.rootTopicId;

    const existingPositions = new Map(
      currentFlowNodes.map((n) => [n.id, n.position])
    );

    let incrementalPlacements: Map<string, { x: number; y: number }>;

    if (layoutModeRef.current === 'organized' && newConceptIds.length > 0) {
      const visibleSetForOrganized = visibleNodeIds
        ? new Set([...visibleNodeIds, ...newConceptIds])
        : null;
      const visibleConcepts = visibleSetForOrganized
        ? conceptNodes.filter((n) => visibleSetForOrganized.has(n.id))
        : conceptNodes;
      const visibleRels = visibleEdgeIds
        ? relationshipEdges.filter((e) => visibleEdgeIds.has(e.id))
        : relationshipEdges;

      const organizedResult = placeIncrementalOrganizedNodes({
        nodes: visibleConcepts,
        edges: visibleRels,
        existingPositions,
        newNodeIds: newConceptIds,
        parentNodeId: parentId,
        rootTopicId: dataset.rootTopicId,
        rootClassification,
        isFictionalContext,
        hiddenSpoilerNodeIds,
        hiddenSpoilerEdgeIds,
      });
      incrementalPlacements = organizedResult.placements;
    } else {
      const existingBoxes = currentFlowNodes.map((n) => ({
        id: n.id,
        position: n.position,
        width: n.measured?.width ?? CONCEPT_NODE_WIDTH,
        height: n.measured?.height ?? CONCEPT_NODE_HEIGHT,
      }));

      incrementalPlacements = placeIncrementalNodes({
        existingNodes: existingBoxes,
        newNodeIds: newConceptIds,
        parentNodeId: parentId,
        rootNodeId: dataset.rootTopicId,
        nodeWidth: CONCEPT_NODE_WIDTH,
        nodeHeight: CONCEPT_NODE_HEIGHT,
      });
    }

    const combinedPositions = new Map<string, { x: number; y: number }>();
    for (const [id, node] of existingMap.entries()) {
      combinedPositions.set(id, node.position);
    }
    for (const [id, pos] of incrementalPlacements.entries()) {
      combinedPositions.set(id, pos);
    }

    const updatedNodes = toFlowNodes(
      conceptNodes,
      dataset,
      effectiveSelectedNode,
      highlightedNodeIds,
      expandedSet,
      nodeExpansionStatusMap,
      allowDynamicExpansion,
      newlyAddedIdsRef.current,
      visibleNodeIds,
      hiddenSpoilerNodeIds,
      showSpoilerStatus,
      onExpandNode,
      combinedPositions,
      visitedNodeIds,
      Boolean(selectedEdgeId)
    );
    const updatedEdges = toFlowEdges(
      relationshipEdges,
      conceptNodes,
      hiddenSpoilerNodeIds,
      effectiveSelectedNode,
      selectedEdgeId,
      visibleEdgeIds,
      hiddenSpoilerEdgeIds,
      onSelectEdge,
      trailPairKeys
    );

    layoutVersionRef.current = structuralKey;
    setNodes(updatedNodes);
    setEdges(updatedEdges);
    persistCurrentGraphState(updatedNodes);

    // Check if any newly placed nodes are outside the current viewport
    if (newConceptIds.length > 0 && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const vp = getViewport();
      const outIds = newConceptIds.filter((id) => {
        const pos = incrementalPlacements.get(id);
        if (!pos) return false;
        const sx = pos.x * vp.zoom + vp.x;
        const sy = pos.y * vp.zoom + vp.y;
        const sw = CONCEPT_NODE_WIDTH * vp.zoom;
        const sh = CONCEPT_NODE_HEIGHT * vp.zoom;
        return (
          sx + sw < 20 ||
          sx > rect.width - 20 ||
          sy + sh < 20 ||
          sy > rect.height - 60
        );
      });
      setOffscreenBranchNodeIds(outIds);
    } else {
      setOffscreenBranchNodeIds([]);
    }
  }, [
    structuralKey,
    conceptNodes,
    relationshipEdges,
    dataset,
    rootClassification,
    isFictionalContext,
    selectedNodeId,
    selectedEdgeId,
    highlightedNodeIds,
    expandedSet,
    lastExpandedNodeId,
    nodeExpansionStatusMap,
    allowDynamicExpansion,
    visibleNodeIds,
    visibleEdgeIds,
    hiddenSpoilerNodeIds,
    hiddenSpoilerEdgeIds,
    showSpoilerStatus,
    onExpandNode,
    onSelectEdge,
    setNodes,
    setEdges,
    getViewport,
    initialNodePositions,
    persistCurrentGraphState,
    visitedNodeIds,
    trailPairKeys,
  ]);

  // Fit graph into safe area (or restore saved camera) once React Flow has measured nodes and is visible
  useEffect(() => {
    if (isParked || !nodesInitialized || nodes.length === 0) return;
    if (pendingRestoreViewportRef.current) {
      const saved = pendingRestoreViewportRef.current;
      pendingRestoreViewportRef.current = null;
      pendingFitKeyRef.current = '';
      setViewport(saved, { duration: 0 });
      const band = initialZoomBand(saved.zoom);
      zoomBandRef.current = band;
      setZoomBand(band);
      setZoomPercent(Math.round(saved.zoom * 100));
      return;
    }
    if (pendingFitKeyRef.current === structuralKey) {
      pendingFitKeyRef.current = '';
      const width =
        containerRef.current?.clientWidth ??
        (typeof window !== 'undefined' ? window.innerWidth : 1024);
      if (isMobileGraphViewport(width)) {
        const targetNode =
          nodes.find((n) => n.id === selectedNodeId && !n.hidden) ??
          nodes.find((n) => n.id === dataset.rootTopicId) ??
          nodes[0];
        const readableZoom = computeReadableInitialZoom({
          nodeTitleCssPx: DEFAULT_NODE_TITLE_CSS_PX,
        });
        if (targetNode) {
          const cx =
            targetNode.position.x +
            (targetNode.measured?.width ?? CONCEPT_NODE_WIDTH) / 2;
          const cy =
            targetNode.position.y +
            (targetNode.measured?.height ?? CONCEPT_NODE_HEIGHT) / 2;
          setCenter(cx, cy, { zoom: readableZoom, duration: 0 });
          const band = initialZoomBand(readableZoom);
          zoomBandRef.current = band;
          setZoomBand(band);
          setZoomPercent(Math.round(readableZoom * 100));
          persistCurrentGraphState();
          return;
        }
      }
      fitView(SAFE_AREA_FIT_OPTIONS);
    }
  }, [
    isParked,
    nodesInitialized,
    structuralKey,
    nodes,
    selectedNodeId,
    dataset.rootTopicId,
    fitView,
    setViewport,
    setCenter,
    persistCurrentGraphState,
  ]);

  // Update selection/highlight/status styling in-place without moving nodes (skipped while parked in Journey)
  useEffect(() => {
    if (isParked) return;
    const effectiveSelectedNode = selectedEdgeId ? '' : selectedNodeId;
    setNodes((prev) => {
      if (prev.length === 0) return prev;
      const positions = new Map(prev.map((n) => [n.id, n.position]));
      return toFlowNodes(
        conceptNodes,
        dataset,
        effectiveSelectedNode,
        highlightedNodeIds,
        expandedSet,
        nodeExpansionStatusMap,
        allowDynamicExpansion,
        newlyAddedIdsRef.current,
        visibleNodeIds,
        hiddenSpoilerNodeIds,
        showSpoilerStatus,
        onExpandNode,
        positions,
        visitedNodeIds,
        Boolean(selectedEdgeId)
      );
    });
    setEdges(
      toFlowEdges(
        relationshipEdges,
        conceptNodes,
        hiddenSpoilerNodeIds,
        effectiveSelectedNode,
        selectedEdgeId,
        visibleEdgeIds,
        hiddenSpoilerEdgeIds,
        onSelectEdge,
        trailPairKeys
      )
    );
  }, [
    selectedNodeId,
    selectedEdgeId,
    highlightedNodeIds,
    expandedSet,
    visitedNodeIds,
    trailPairKeys,
    nodeExpansionStatusMap,
    visibleNodeIds,
    visibleEdgeIds,
    hiddenSpoilerNodeIds,
    hiddenSpoilerEdgeIds,
    showSpoilerStatus,
    allowDynamicExpansion,
    isParked,
    conceptNodes,
    relationshipEdges,
    dataset,
    onExpandNode,
    onSelectEdge,
    setNodes,
    setEdges,
  ]);

  const updateZoomBand = useCallback(
    (zoom: number) => {
      if (isParked) return;
      const next = nextZoomBand(zoomBandRef.current, zoom);
      if (next !== zoomBandRef.current) {
        zoomBandRef.current = next;
        setZoomBand(next);
      }
    },
    [isParked]
  );

  const handleInit = useCallback(() => {
    const initial = initialZoomBand(getViewport().zoom);
    zoomBandRef.current = initial;
    setZoomBand(initial);
  }, [getViewport]);

  const isCompactViewport =
    typeof window !== 'undefined' ? isMobileGraphViewport(window.innerWidth) : false;

  const graphViewState = useMemo(
    () => ({ zoomBand, hoveredEdgeId, isCompact: isCompactViewport }),
    [zoomBand, hoveredEdgeId, isCompactViewport]
  );

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        moreMenuRef.current &&
        !moreMenuRef.current.contains(e.target as globalThis.Node)
      ) {
        setMoreMenuOpen(false);
        setConfirmResetOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreMenuOpen(false);
        setConfirmResetOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

  const wasRecentDragOrPan = () =>
    isDraggingOrPanningRef.current ||
    Date.now() - lastInteractionEndRef.current < 140;

  const handleNodeClick = useCallback(
    (_event: React.MouseEvent, node: Node<TopicNodeData>) => {
      if (wasRecentDragOrPan()) return;
      onSelectEdge?.(null);
      onSelectNode(node.id);
    },
    [onSelectNode, onSelectEdge]
  );

  const handleNodeDoubleClick = useCallback(
    (_event: React.MouseEvent, node: Node<TopicNodeData>) => {
      if (wasRecentDragOrPan()) return;
      onSelectEdge?.(null);
      onSelectNode(node.id);
      if (
        node.data.canExpand &&
        (node.data.expansionStatus === 'unexpanded' ||
          node.data.expansionStatus === 'failed')
      ) {
        onExpandNode(node.id);
      }
    },
    [onSelectNode, onSelectEdge, onExpandNode]
  );

  const handleEdgeClick = useCallback(
    (_event: React.MouseEvent, edge: Edge<RelationshipEdgeData>) => {
      if (wasRecentDragOrPan()) return;
      onSelectEdge?.(edge.id);
    },
    [onSelectEdge]
  );

  const handlePaneClick = useCallback(() => {
    if (wasRecentDragOrPan()) return;
    onSelectEdge?.(null);
    onSelectNode('');
  }, [onSelectEdge, onSelectNode]);

  const syncViewportState = useCallback(() => {
    if (isParked) return;
    const z = getViewport().zoom;
    updateZoomBand(z);
    setZoomPercent(Math.round(z * 100));
  }, [isParked, getViewport, updateZoomBand]);

  const handleFitView = useCallback(() => {
    setOffscreenBranchNodeIds([]);
    fitView(SAFE_AREA_FIT_OPTIONS);
    requestAnimationFrame(syncViewportState);
  }, [fitView, syncViewportState]);

  const handleCenterOnSelected = useCallback(() => {
    setOffscreenBranchNodeIds([]);
    const activeEdge = selectedEdgeId
      ? relationshipEdges.find((e) => e.id === selectedEdgeId)
      : null;
    const targetIds = activeEdge
      ? new Set([activeEdge.source, activeEdge.target])
      : selectedNodeId
        ? new Set([selectedNodeId])
        : new Set<string>();
    const targets = nodesRef.current.filter(
      (n) => targetIds.has(n.id) && !n.hidden
    );
    if (targets.length > 0) {
      fitView({
        ...SAFE_AREA_FIT_OPTIONS,
        nodes: targets,
        maxZoom: 1.15,
        duration: 240,
      });
    }
  }, [selectedEdgeId, selectedNodeId, relationshipEdges, fitView]);

  const handleReturnToRoot = useCallback(() => {
    setOffscreenBranchNodeIds([]);
    if (onReturnToRoot) {
      onReturnToRoot();
    } else {
      onSelectEdge?.(null);
      onSelectNode(dataset.rootTopicId);
    }
    const rootNode = nodesRef.current.find((n) => n.id === dataset.rootTopicId);
    if (rootNode) {
      fitView({
        ...SAFE_AREA_FIT_OPTIONS,
        nodes: [rootNode],
        maxZoom: 1.05,
        duration: 240,
      });
    }
  }, [onReturnToRoot, onSelectEdge, onSelectNode, dataset.rootTopicId, fitView]);

  useEffect(() => {
    if (!isFullscreen || !onToggleFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onToggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, onToggleFullscreen]);

  const handleFocusNewBranch = useCallback(() => {
    if (offscreenBranchNodeIds.length === 0) return;
    const focusIds = lastExpandedNodeId
      ? [lastExpandedNodeId, ...offscreenBranchNodeIds]
      : offscreenBranchNodeIds;
    const targetNodes = nodesRef.current.filter((n) => focusIds.includes(n.id));
    setOffscreenBranchNodeIds([]);
    if (targetNodes.length > 0) {
      fitView({
        ...SAFE_AREA_FIT_OPTIONS,
        nodes: targetNodes,
        duration: 300,
      });
    }
  }, [offscreenBranchNodeIds, lastExpandedNodeId, fitView]);

  const handleReorganizeGraph = useCallback(() => {
    setOffscreenBranchNodeIds([]);
    const currentNodes = nodesRef.current;
    const currentEdges = edges;
    if (currentNodes.length === 0) return;

    if (layoutMode === 'organized') {
      const visibleConcepts = visibleNodeIds
        ? conceptNodes.filter((n) => visibleNodeIds.has(n.id))
        : conceptNodes;
      const visibleRels = visibleEdgeIds
        ? relationshipEdges.filter((e) => visibleEdgeIds.has(e.id))
        : relationshipEdges;

      const organized = computeGroupedNetworkLayout({
        nodes: visibleConcepts,
        edges: visibleRels,
        rootTopicId: dataset.rootTopicId,
        rootClassification,
        isFictionalContext,
        hiddenSpoilerNodeIds,
        hiddenSpoilerEdgeIds,
      });
      const positionedNodes = currentNodes.map((n) => {
        const pos = organized.positions.get(n.id);
        return pos ? { ...n, position: pos } : n;
      });
      setNodes(positionedNodes);
      persistCurrentGraphState(positionedNodes);
      requestAnimationFrame(() => {
        fitView(SAFE_AREA_FIT_OPTIONS);
        requestAnimationFrame(syncViewportState);
      });
      return;
    }

    layoutGraphWithElk(currentNodes, currentEdges, dataset.rootTopicId).then(
      (layoutedNodes) => {
        setNodes(layoutedNodes);
        persistCurrentGraphState(layoutedNodes);
        requestAnimationFrame(() => {
          fitView(SAFE_AREA_FIT_OPTIONS);
          requestAnimationFrame(syncViewportState);
        });
      }
    );
  }, [
    layoutMode,
    edges,
    visibleNodeIds,
    visibleEdgeIds,
    conceptNodes,
    relationshipEdges,
    dataset.rootTopicId,
    rootClassification,
    isFictionalContext,
    hiddenSpoilerNodeIds,
    hiddenSpoilerEdgeIds,
    setNodes,
    fitView,
    persistCurrentGraphState,
    syncViewportState,
  ]);

  const handleOrganizeNetwork = useCallback(() => {
    setOffscreenBranchNodeIds([]);
    if (layoutMode === 'organized') {
      onChangeLayoutMode?.('standard');
      return;
    }

    const currentNodes = nodesRef.current;
    if (currentNodes.length === 0) return;

    const visibleConcepts = visibleNodeIds
      ? conceptNodes.filter((n) => visibleNodeIds.has(n.id))
      : conceptNodes;
    const visibleRels = visibleEdgeIds
      ? relationshipEdges.filter((e) => visibleEdgeIds.has(e.id))
      : relationshipEdges;

    const organized = computeGroupedNetworkLayout({
      nodes: visibleConcepts,
      edges: visibleRels,
      rootTopicId: dataset.rootTopicId,
      rootClassification,
      isFictionalContext,
      hiddenSpoilerNodeIds,
      hiddenSpoilerEdgeIds,
    });

    const positionedNodes = currentNodes.map((n) => {
      const pos = organized.positions.get(n.id);
      return pos ? { ...n, position: pos } : n;
    });
    onChangeLayoutMode?.('organized');
    setNodes(positionedNodes);
    persistCurrentGraphState(positionedNodes);
    requestAnimationFrame(() => {
      fitView(SAFE_AREA_FIT_OPTIONS);
      requestAnimationFrame(syncViewportState);
    });
  }, [
    layoutMode,
    onChangeLayoutMode,
    visibleNodeIds,
    visibleEdgeIds,
    conceptNodes,
    relationshipEdges,
    dataset.rootTopicId,
    rootClassification,
    isFictionalContext,
    hiddenSpoilerNodeIds,
    hiddenSpoilerEdgeIds,
    setNodes,
    fitView,
    persistCurrentGraphState,
    syncViewportState,
  ]);

  const handleZoomIn = useCallback(() => {
    zoomIn({ duration: 180 });
  }, [zoomIn]);

  const handleZoomOut = useCallback(() => {
    zoomOut({ duration: 180 });
  }, [zoomOut]);

  const executeReset = useCallback(() => {
    setConfirmResetOpen(false);
    setOffscreenBranchNodeIds([]);
    onChangeLayoutMode?.('standard');
    layoutVersionRef.current = '';
    pendingFitKeyRef.current = '';
    pendingRestoreViewportRef.current = null;
    restoredPositionsUsedRef.current = true;
    onPersistGraphState?.({ positions: new Map(), viewport: null });
    onSelectEdge?.(null);
    onResetGraph();
  }, [onChangeLayoutMode, onResetGraph, onSelectEdge, onPersistGraphState]);

  const handleResetClick = useCallback(() => {
    if (expandedNodeIds.length > 0) {
      setConfirmResetOpen(true);
    } else {
      executeReset();
    }
  }, [expandedNodeIds.length, executeReset]);

  return (
    <div ref={containerRef} className="relative h-full w-full bg-[#0F1115]">
      <GraphViewContext.Provider value={graphViewState}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={handleNodeClick}
        onNodeDoubleClick={handleNodeDoubleClick}
        onEdgeClick={handleEdgeClick}
        onPaneClick={handlePaneClick}
        onInit={handleInit}
        onNodeDragStart={() => {
          isDraggingOrPanningRef.current = true;
        }}
        onNodeDragStop={() => {
          isDraggingOrPanningRef.current = false;
          lastInteractionEndRef.current = Date.now();
          persistCurrentGraphState();
        }}
        onMoveStart={() => {
          isDraggingOrPanningRef.current = true;
        }}
        onMove={(_evt, viewport) => updateZoomBand(viewport.zoom)}
        onMoveEnd={(_evt, viewport) => {
          isDraggingOrPanningRef.current = false;
          lastInteractionEndRef.current = Date.now();
          if (isParked) return;
          updateZoomBand(viewport.zoom);
          setZoomPercent(Math.round(viewport.zoom * 100));
          if (offscreenBranchNodeIds.length > 0 && containerRef.current) {
            const rect = containerRef.current.getBoundingClientRect();
            const stillOffscreen = offscreenBranchNodeIds.filter((id) => {
              const node = nodesRef.current.find((n) => n.id === id);
              if (!node) return false;
              const sx = node.position.x * viewport.zoom + viewport.x;
              const sy = node.position.y * viewport.zoom + viewport.y;
              const sw = (node.measured?.width ?? CONCEPT_NODE_WIDTH) * viewport.zoom;
              const sh = (node.measured?.height ?? CONCEPT_NODE_HEIGHT) * viewport.zoom;
              return (
                sx + sw < 20 ||
                sx > rect.width - 20 ||
                sy + sh < 20 ||
                sy > rect.height - 60
              );
            });
            if (stillOffscreen.length !== offscreenBranchNodeIds.length) {
              setOffscreenBranchNodeIds(stillOffscreen);
            }
          }
          persistCurrentGraphState();
        }}
        onEdgeMouseEnter={(_evt, edge) => {
          if (!isParked) setHoveredEdgeId(edge.id);
        }}
        onEdgeMouseLeave={() => {
          if (!isParked) setHoveredEdgeId(null);
        }}
        edgesFocusable={false}
        minZoom={0.35}
        maxZoom={1.75}
        proOptions={{ hideAttribution: true }}
        nodesConnectable={false}
        className="bg-[#0F1115]"
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={24}
          size={1}
          color="rgba(255, 255, 255, 0.08)"
        />
        <GroupRegionsLayer regions={groupRegions} hidden={focusMode} />
      </ReactFlow>
      </GraphViewContext.Provider>

      {/* Focus Mode active indicator */}
      {focusMode && (
        <div
          role="status"
          className="absolute top-3 left-3 z-10 flex max-w-[calc(100%-9rem)] items-center gap-2 rounded-full border border-[#8B7CF6]/45 bg-[#15181E]/95 pl-3 pr-1.5 py-1 text-xs text-[#F2EFE9] shadow-lg"
        >
          <Focus className="h-3.5 w-3.5 shrink-0 text-[#A78BFA]" />
          <span className="truncate">
            Focus{focusTargetLabel ? `: ${focusTargetLabel}` : ''}
          </span>
          {onToggleFocusMode && (
            <button
              type="button"
              onClick={onToggleFocusMode}
              className="inline-flex min-h-9 shrink-0 items-center rounded-full bg-[#222736] px-2.5 text-[11px] font-medium text-[#E0E7FF] hover:bg-[#2B3144] lg:min-h-6"
            >
              View full network
            </button>
          )}
        </div>
      )}

      {/* Obvious Exit Full-Screen control */}
      {isFullscreen && onToggleFullscreen && (
        <button
          type="button"
          onClick={onToggleFullscreen}
          aria-label="Exit full-screen graph"
          className="absolute top-3 right-3 z-20 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-white/15 bg-[#15181E]/95 px-3.5 text-xs font-medium text-[#F2EFE9] shadow-lg hover:bg-[#1E232D]"
        >
          <Shrink className="h-4 w-4 text-[#A78BFA]" />
          <span>Exit Full Screen</span>
        </button>
      )}

      {/* Compact, non-obstructive off-screen branch indicator */}
      {offscreenBranchNodeIds.length > 0 && (
        <div
          role="status"
          className={`absolute z-10 inline-flex items-center gap-1 rounded-full border border-[#38BDF8]/40 bg-[#15181E]/95 p-0.5 pl-2.5 text-[11px] font-medium text-[#E0F2FE] shadow-lg ${
            focusMode ? 'top-14 left-3' : isFullscreen ? 'top-14 right-3' : 'top-3 right-3'
          }`}
        >
          <button
            type="button"
            onClick={handleFocusNewBranch}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full pr-1.5 hover:text-white lg:min-h-7"
          >
            <Crosshair className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
            <span>Locate new ({offscreenBranchNodeIds.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setOffscreenBranchNodeIds([])}
            aria-label="Dismiss new branch notice"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[#9CA3AF] hover:bg-white/10 hover:text-white lg:h-7 lg:w-7"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Floating Graph Controls: compact single-row on mobile (< 768 px), full toolbar on tablet/desktop */}
      <div
        ref={moreMenuRef}
        role="toolbar"
        aria-label="Graph controls"
        className={`absolute left-3 z-10 flex flex-nowrap items-center gap-0.5 rounded-xl border border-white/[0.08] bg-[#15181E]/95 p-1 shadow-lg transition-[bottom] duration-150 md:bottom-5 md:left-5 md:flex-wrap lg:gap-1 ${
          hasMobileSheetOpen ? 'bottom-48' : 'bottom-3'
        } ${
          reserveRightDrawer
            ? 'max-w-[calc(100%-1.5rem)] md:max-w-[calc(100%-21.25rem)] lg:max-w-[calc(100%-2.5rem)]'
            : 'max-w-[calc(100%-1.5rem)] sm:max-w-[calc(100%-2.5rem)]'
        }`}
      >
        <button
          type="button"
          onClick={handleZoomOut}
          aria-label="Zoom out"
          title="Zoom out"
          className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#9CA3AF] transition-colors hover:bg-[#1F242E] hover:text-[#F2EFE9] lg:h-8 lg:w-8"
        >
          <Minus className="h-4 w-4" />
        </button>
        <span className="hidden min-w-[40px] text-center text-xs font-medium tabular-nums text-[#9CA3AF] md:inline-block">
          {zoomPercent}%
        </span>
        <button
          type="button"
          onClick={handleZoomIn}
          aria-label="Zoom in"
          title="Zoom in"
          className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#9CA3AF] transition-colors hover:bg-[#1F242E] hover:text-[#F2EFE9] lg:h-8 lg:w-8"
        >
          <Plus className="h-4 w-4" />
        </button>
        <div className="mx-0.5 hidden h-5 w-px bg-white/[0.08] md:block lg:mx-1 lg:h-4" />
        <button
          type="button"
          onClick={handleFitView}
          aria-label="Fit to view"
          title="Fit graph to view"
          className="hidden h-11 w-11 items-center justify-center rounded-lg text-[#9CA3AF] transition-colors hover:bg-[#1F242E] hover:text-[#F2EFE9] md:inline-flex lg:h-8 lg:w-8"
        >
          <Maximize2 className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleCenterOnSelected}
          disabled={!selectedNodeId && !selectedEdgeId}
          aria-label="Center on selected topic"
          title="Center on selected topic"
          className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#9CA3AF] transition-colors hover:bg-[#1F242E] hover:text-[#F2EFE9] disabled:cursor-not-allowed disabled:opacity-40 lg:h-8 lg:w-8"
        >
          <Crosshair className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleReturnToRoot}
          aria-label="Return to root topic"
          title="Return to root topic"
          className="hidden h-11 w-11 items-center justify-center rounded-lg text-[#9CA3AF] transition-colors hover:bg-[#1F242E] hover:text-[#F2EFE9] md:inline-flex lg:h-8 lg:w-8"
        >
          <Home className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
        </button>
        {onToggleFocusMode && (
          <button
            type="button"
            onClick={onToggleFocusMode}
            aria-pressed={focusMode}
            aria-label={focusMode ? 'View full network' : 'Focus on selected topic'}
            title={focusMode ? 'View full network' : 'Focus on selected topic'}
            className={`hidden h-11 w-11 items-center justify-center rounded-lg transition-colors md:inline-flex lg:h-8 lg:w-8 ${
              focusMode
                ? 'bg-[#8B7CF6]/20 text-[#C4B5FD] ring-1 ring-[#8B7CF6]/45'
                : 'text-[#9CA3AF] hover:bg-[#1F242E] hover:text-[#F2EFE9]'
            }`}
          >
            <Focus className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={handleOrganizeNetwork}
          aria-pressed={layoutMode === 'organized'}
          aria-label={
            layoutMode === 'organized'
              ? 'Return to standard layout'
              : 'Organize network'
          }
          title={
            layoutMode === 'organized'
              ? 'Organized layout active — click to return to standard layout'
              : 'Organize network by topic groups'
          }
          className={`hidden h-11 w-11 items-center justify-center rounded-lg transition-colors md:inline-flex lg:h-8 lg:w-8 ${
            layoutMode === 'organized'
              ? 'bg-[#38BDF8]/20 text-[#7DD3FC]'
              : 'text-[#9CA3AF] hover:bg-[#1F242E] hover:text-[#F2EFE9]'
          }`}
        >
          <LayoutGrid className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleReorganizeGraph}
          aria-label={
            layoutMode === 'organized'
              ? 'Re-tidy organized network'
              : 'Reorganize graph'
          }
          title={
            layoutMode === 'organized'
              ? 'Re-tidy organized network layout'
              : 'Reorganize graph layout'
          }
          className="hidden h-11 w-11 items-center justify-center rounded-lg text-[#9CA3AF] transition-colors hover:bg-[#1F242E] hover:text-[#F2EFE9] md:inline-flex lg:h-8 lg:w-8"
        >
          <Network className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
        </button>

        {confirmResetOpen ? (
          <div className="ml-1 hidden items-center gap-1 rounded-lg border border-amber-400/30 bg-[#1B1F28] px-2 py-1 text-xs md:flex">
            <span className="text-[#F2EFE9]">Reset?</span>
            <button
              type="button"
              onClick={executeReset}
              className="min-h-9 rounded bg-amber-400/20 px-2.5 py-1 font-medium text-amber-200 hover:bg-amber-400/30 lg:min-h-0 lg:px-1.5 lg:py-0.5"
            >
              Yes
            </button>
            <button
              type="button"
              onClick={() => setConfirmResetOpen(false)}
              className="min-h-9 rounded px-2.5 py-1 text-[#9CA3AF] hover:text-[#F2EFE9] lg:min-h-0 lg:px-1.5 lg:py-0.5"
            >
              No
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleResetClick}
            aria-label="Reset exploration"
            title="Reset exploration"
            className="hidden h-11 w-11 items-center justify-center rounded-lg text-[#9CA3AF] transition-colors hover:bg-[#1F242E] hover:text-[#F2EFE9] md:inline-flex lg:h-8 lg:w-8"
          >
            <RotateCcw className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
          </button>
        )}

        {onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-pressed={isFullscreen}
            aria-label={isFullscreen ? 'Exit full-screen graph' : 'Enter full-screen graph'}
            title={isFullscreen ? 'Exit full-screen graph' : 'Full-screen graph'}
            className={`hidden h-11 w-11 items-center justify-center rounded-lg transition-colors md:inline-flex lg:h-8 lg:w-8 ${
              isFullscreen
                ? 'bg-[#8B7CF6]/20 text-[#C4B5FD]'
                : 'text-[#9CA3AF] hover:bg-[#1F242E] hover:text-[#F2EFE9]'
            }`}
          >
            {isFullscreen ? (
              <Shrink className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
            ) : (
              <Expand className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
            )}
          </button>
        )}

        {/* Mobile secondary graph controls menu (< 768 px) */}
        <button
          type="button"
          onClick={() => {
            setMoreMenuOpen((prev) => !prev);
            setConfirmResetOpen(false);
          }}
          aria-expanded={moreMenuOpen}
          aria-haspopup="menu"
          aria-label="More graph controls"
          title="More graph controls"
          className={`inline-flex h-11 w-11 items-center justify-center rounded-lg transition-colors md:hidden ${
            moreMenuOpen
              ? 'bg-[#21242C] text-[#F2EFE9]'
              : 'text-[#9CA3AF] hover:bg-[#1F242E] hover:text-[#F2EFE9]'
          }`}
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>

        {moreMenuOpen && (
          <div
            role="menu"
            aria-label="More graph controls"
            className="absolute bottom-full left-0 z-30 mb-2 w-52 rounded-xl border border-white/[0.1] bg-[#15181E] p-1.5 shadow-xl md:hidden"
          >
            <div className="flex items-center justify-between px-3 py-1 text-[11px] font-medium text-[#9CA3AF]">
              <span>Zoom: {zoomPercent}%</span>
              <span
                data-layout-mode={layoutMode}
                className={
                  layoutMode === 'organized'
                    ? 'rounded-full bg-[#38BDF8]/15 px-1.5 py-0.5 text-[10px] text-[#7DD3FC]'
                    : 'text-[10px] text-[#9CA3AF]'
                }
              >
                {layoutMode === 'organized' ? 'Organized' : 'Standard'}
              </span>
            </div>
            {onToggleFocusMode && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onToggleFocusMode();
                  setMoreMenuOpen(false);
                }}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-[#F2EFE9] hover:bg-[#1E232D]"
              >
                <Focus className="h-4 w-4 text-[#A78BFA]" />
                {focusMode ? 'View full network' : 'Focus Mode'}
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                handleFitView();
                setMoreMenuOpen(false);
              }}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-[#F2EFE9] hover:bg-[#1E232D]"
            >
              <Maximize2 className="h-4 w-4 text-[#38BDF8]" />
              Fit graph
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                handleReturnToRoot();
                setMoreMenuOpen(false);
              }}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-[#F2EFE9] hover:bg-[#1E232D]"
            >
              <Home className="h-4 w-4 text-[#9CA3AF]" />
              Return to root
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                handleOrganizeNetwork();
                setMoreMenuOpen(false);
              }}
              className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-xs font-medium text-[#F2EFE9] hover:bg-[#1E232D]"
            >
              <span className="flex items-center gap-2.5">
                <LayoutGrid className="h-4 w-4 text-[#38BDF8]" />
                {layoutMode === 'organized'
                  ? 'Standard layout'
                  : 'Organize network'}
              </span>
              {layoutMode === 'organized' && (
                <span className="rounded-full bg-[#38BDF8]/15 px-1.5 py-0.5 text-[10px] text-[#7DD3FC]">
                  On
                </span>
              )}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                handleReorganizeGraph();
                setMoreMenuOpen(false);
              }}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-[#F2EFE9] hover:bg-[#1E232D]"
            >
              <Network className="h-4 w-4 text-[#9CA3AF]" />
              {layoutMode === 'organized'
                ? 'Re-tidy network'
                : 'Reset layout'}
            </button>
            {onToggleFullscreen && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onToggleFullscreen();
                  setMoreMenuOpen(false);
                }}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-[#F2EFE9] hover:bg-[#1E232D]"
              >
                {isFullscreen ? (
                  <Shrink className="h-4 w-4 text-[#A78BFA]" />
                ) : (
                  <Expand className="h-4 w-4 text-[#A78BFA]" />
                )}
                {isFullscreen ? 'Exit full screen' : 'Full screen'}
              </button>
            )}
            {confirmResetOpen ? (
              <div className="mt-1 flex items-center justify-between gap-1 rounded-lg border border-amber-400/30 bg-[#1B1F28] px-3 py-1.5 text-xs">
                <span className="text-[#F2EFE9]">Reset?</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      executeReset();
                      setMoreMenuOpen(false);
                    }}
                    className="min-h-9 rounded bg-amber-400/20 px-2.5 font-medium text-amber-200"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetOpen(false)}
                    className="min-h-9 rounded px-2.5 text-[#9CA3AF]"
                  >
                    No
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  if (expandedNodeIds.length > 0) {
                    setConfirmResetOpen(true);
                  } else {
                    executeReset();
                    setMoreMenuOpen(false);
                  }
                }}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-xs font-medium text-amber-200 hover:bg-[#1E232D]"
              >
                <RotateCcw className="h-4 w-4" />
                Reset exploration
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function KnowledgeGraphCanvas(props: KnowledgeGraphCanvasProps) {
  return (
    <ReactFlowProvider>
      <KnowledgeGraphCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
