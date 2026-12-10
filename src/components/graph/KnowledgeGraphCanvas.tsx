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
  Maximize2,
  Minus,
  Network,
  Plus,
  RotateCcw,
} from 'lucide-react';
import type {
  GraphConceptNode,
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
  allowDynamicExpansion?: boolean;
  /** Show reviewed-spoiler-safe markers (fictional/mythological context only). */
  showSpoilerStatus?: boolean;
  onSelectNode: (nodeId: string) => void;
  onSelectEdge?: (edgeId: string | null) => void;
  onExpandNode: (nodeId: string) => void;
  onResetGraph: () => void;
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
  existingPositions?: Map<string, { x: number; y: number }>
): Node<TopicNodeData>[] {
  const hasSelection = selectedNodeId.length > 0;
  return conceptNodes.map((concept) => {
    const isSelected = concept.id === selectedNodeId;
    const isHighlighted = !isSelected && highlightedNodeIds.has(concept.id);
    const isDimmed = hasSelection && !isSelected && !isHighlighted;
    const hasStaticExpansion = Boolean(dataset.expansions[concept.id]);
    const canExpand = hasStaticExpansion || allowDynamicExpansion;
    const isExpanded = expandedNodeIds.has(concept.id);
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
  onSelectEdge?: (edgeId: string | null) => void
): Edge<RelationshipEdgeData>[] {
  const hasNodeSelection = selectedNodeId.length > 0;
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
    const isDimmed =
      (hasNodeSelection || Boolean(selectedEdgeId)) && !isHighlighted;

    const isSpoilerHidden =
      (hiddenSpoilerEdgeIds?.has(edge.id) ?? false) ||
      (hiddenSpoilerNodeIds?.has(edge.source) ?? false) ||
      (hiddenSpoilerNodeIds?.has(edge.target) ?? false);
    const accessible = buildEdgeAccessibleLabels({
      edge,
      sourceTitle: nodeById.get(edge.source)?.title,
      targetTitle: nodeById.get(edge.target)?.title,
      isSpoilerHidden,
    });

    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: 'relationshipEdge',
      hidden: visibleEdgeIds ? !visibleEdgeIds.has(edge.id) : false,
      ariaLabel: accessible.description,
      data: {
        label: edge.label,
        propertyId: edge.propertyId,
        isSelected,
        isHighlighted,
        isDimmed,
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
  allowDynamicExpansion = false,
  showSpoilerStatus = false,
  onSelectNode,
  onSelectEdge,
  onExpandNode,
  onResetGraph,
}: KnowledgeGraphCanvasProps) {
  const { fitView, zoomIn, zoomOut, getViewport } = useReactFlow();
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
  const [offscreenBranchNodeIds, setOffscreenBranchNodeIds] = useState<
    string[]
  >([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef<Node<TopicNodeData>[]>([]);
  const layoutVersionRef = useRef<string>('');
  const pendingFitKeyRef = useRef<string>('');
  const newlyAddedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  const expandedSet = useMemo(
    () => new Set(expandedNodeIds),
    [expandedNodeIds]
  );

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
        onExpandNode
      );
      const initialFlowEdges = toFlowEdges(
        relationshipEdges,
        conceptNodes,
        hiddenSpoilerNodeIds,
        effectiveSelectedNode,
        selectedEdgeId,
        visibleEdgeIds,
        hiddenSpoilerEdgeIds,
        onSelectEdge
      );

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

    const existingBoxes = currentFlowNodes.map((n) => ({
      id: n.id,
      position: n.position,
      width: n.measured?.width ?? CONCEPT_NODE_WIDTH,
      height: n.measured?.height ?? CONCEPT_NODE_HEIGHT,
    }));

    const incrementalPlacements = placeIncrementalNodes({
      existingNodes: existingBoxes,
      newNodeIds: newConceptIds,
      parentNodeId: parentId,
      rootNodeId: dataset.rootTopicId,
      nodeWidth: CONCEPT_NODE_WIDTH,
      nodeHeight: CONCEPT_NODE_HEIGHT,
    });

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
      combinedPositions
    );
    const updatedEdges = toFlowEdges(
      relationshipEdges,
      conceptNodes,
      hiddenSpoilerNodeIds,
      effectiveSelectedNode,
      selectedEdgeId,
      visibleEdgeIds,
      hiddenSpoilerEdgeIds,
      onSelectEdge
    );

    layoutVersionRef.current = structuralKey;
    setNodes(updatedNodes);
    setEdges(updatedEdges);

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
  ]);

  // Fit graph into safe area once React Flow has measured initial/reset/reorganized nodes
  useEffect(() => {
    if (
      nodesInitialized &&
      pendingFitKeyRef.current === structuralKey &&
      nodes.length > 0
    ) {
      pendingFitKeyRef.current = '';
      fitView(SAFE_AREA_FIT_OPTIONS);
    }
  }, [nodesInitialized, structuralKey, nodes.length, fitView]);

  // Update selection/highlight/status styling in-place without moving nodes
  useEffect(() => {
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
        positions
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
        onSelectEdge
      )
    );
  }, [
    selectedNodeId,
    selectedEdgeId,
    highlightedNodeIds,
    expandedSet,
    nodeExpansionStatusMap,
    visibleNodeIds,
    visibleEdgeIds,
    hiddenSpoilerNodeIds,
    hiddenSpoilerEdgeIds,
    showSpoilerStatus,
    allowDynamicExpansion,
    conceptNodes,
    relationshipEdges,
    dataset,
    onExpandNode,
    onSelectEdge,
    setNodes,
    setEdges,
  ]);

  const updateZoomBand = useCallback((zoom: number) => {
    const next = nextZoomBand(zoomBandRef.current, zoom);
    if (next !== zoomBandRef.current) {
      zoomBandRef.current = next;
      setZoomBand(next);
    }
  }, []);

  const handleInit = useCallback(() => {
    const initial = initialZoomBand(getViewport().zoom);
    zoomBandRef.current = initial;
    setZoomBand(initial);
  }, [getViewport]);

  const graphViewState = useMemo(
    () => ({ zoomBand, hoveredEdgeId }),
    [zoomBand, hoveredEdgeId]
  );

  const handleNodeClick = useCallback(
    (_event: React.MouseEvent, node: Node<TopicNodeData>) => {
      onSelectEdge?.(null);
      onSelectNode(node.id);
    },
    [onSelectNode, onSelectEdge]
  );

  const handleNodeDoubleClick = useCallback(
    (_event: React.MouseEvent, node: Node<TopicNodeData>) => {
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
      onSelectEdge?.(edge.id);
    },
    [onSelectEdge]
  );

  const handlePaneClick = useCallback(() => {
    onSelectEdge?.(null);
    onSelectNode('');
  }, [onSelectEdge, onSelectNode]);

  const handleFitView = useCallback(() => {
    setOffscreenBranchNodeIds([]);
    fitView(SAFE_AREA_FIT_OPTIONS);
  }, [fitView]);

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

    layoutGraphWithElk(currentNodes, currentEdges, dataset.rootTopicId).then(
      (layoutedNodes) => {
        setNodes(layoutedNodes);
        requestAnimationFrame(() => {
          fitView(SAFE_AREA_FIT_OPTIONS);
        });
      }
    );
  }, [edges, dataset.rootTopicId, setNodes, fitView]);

  const handleZoomIn = useCallback(() => {
    zoomIn({ duration: 180 });
  }, [zoomIn]);

  const handleZoomOut = useCallback(() => {
    zoomOut({ duration: 180 });
  }, [zoomOut]);

  const executeReset = useCallback(() => {
    setConfirmResetOpen(false);
    setOffscreenBranchNodeIds([]);
    layoutVersionRef.current = '';
    pendingFitKeyRef.current = '';
    onSelectEdge?.(null);
    onResetGraph();
  }, [onResetGraph, onSelectEdge]);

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
        onMove={(_evt, viewport) => updateZoomBand(viewport.zoom)}
        onMoveEnd={(_evt, viewport) => {
          updateZoomBand(viewport.zoom);
          setZoomPercent(Math.round(viewport.zoom * 100));
        }}
        onEdgeMouseEnter={(_evt, edge) => setHoveredEdgeId(edge.id)}
        onEdgeMouseLeave={() => setHoveredEdgeId(null)}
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
      </ReactFlow>
      </GraphViewContext.Provider>

      {/* Off-screen branch notice */}
      {offscreenBranchNodeIds.length > 0 && (
        <button
          type="button"
          onClick={handleFocusNewBranch}
          className="absolute bottom-20 left-5 z-10 inline-flex items-center gap-1.5 rounded-full border border-[#38BDF8]/40 bg-[#15181E]/95 px-3 py-1.5 text-xs font-medium text-[#E0F2FE] shadow-lg transition-colors hover:bg-[#1E2430]"
        >
          <Crosshair className="h-3.5 w-3.5 text-[#38BDF8]" />
          New branch added outside view — Focus
        </button>
      )}

      {/* Floating Zoom, Fit, Reorganize & Reset Controls */}
      <div className="absolute bottom-5 left-5 z-10 flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-[#15181E]/95 p-1 shadow-lg">
        <button
          type="button"
          onClick={handleZoomOut}
          aria-label="Zoom out"
          title="Zoom out"
          className="rounded-lg p-2 text-[#9CA3AF] transition-colors hover:bg-[#1F242E] hover:text-[#F2EFE9]"
        >
          <Minus className="h-4 w-4" />
        </button>
        <span className="min-w-[46px] text-center text-xs font-medium tabular-nums text-[#9CA3AF]">
          {zoomPercent}%
        </span>
        <button
          type="button"
          onClick={handleZoomIn}
          aria-label="Zoom in"
          title="Zoom in"
          className="rounded-lg p-2 text-[#9CA3AF] transition-colors hover:bg-[#1F242E] hover:text-[#F2EFE9]"
        >
          <Plus className="h-4 w-4" />
        </button>
        <div className="mx-1 h-4 w-px bg-white/[0.08]" />
        <button
          type="button"
          onClick={handleFitView}
          aria-label="Fit to view"
          title="Fit to view"
          className="rounded-lg p-2 text-[#9CA3AF] transition-colors hover:bg-[#1F242E] hover:text-[#F2EFE9]"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleReorganizeGraph}
          aria-label="Reorganize graph"
          title="Reorganize graph layout"
          className="rounded-lg p-2 text-[#9CA3AF] transition-colors hover:bg-[#1F242E] hover:text-[#F2EFE9]"
        >
          <Network className="h-3.5 w-3.5" />
        </button>

        {confirmResetOpen ? (
          <div className="ml-1 flex items-center gap-1 rounded-lg border border-amber-400/30 bg-[#1B1F28] px-2 py-1 text-xs">
            <span className="text-[#F2EFE9]">Reset?</span>
            <button
              type="button"
              onClick={executeReset}
              className="rounded bg-amber-400/20 px-1.5 py-0.5 font-medium text-amber-200 hover:bg-amber-400/30"
            >
              Yes
            </button>
            <button
              type="button"
              onClick={() => setConfirmResetOpen(false)}
              className="rounded px-1.5 py-0.5 text-[#9CA3AF] hover:text-[#F2EFE9]"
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
            className="rounded-lg p-2 text-[#9CA3AF] transition-colors hover:bg-[#1F242E] hover:text-[#F2EFE9]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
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
