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
import { Maximize2, Minus, Plus, RotateCcw } from 'lucide-react';
import type {
  GraphConceptNode,
  GraphRelationshipEdge,
  KnowledgeGraphDataset,
  NodeExpansionStatus,
  RelationshipEdgeData,
  TopicNodeData,
} from '../../types/graph';
import { layoutGraphWithElk } from '../../utils/elkLayout';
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

const AUTO_FIT_NODE_THRESHOLD = 18;

interface KnowledgeGraphCanvasProps {
  dataset: KnowledgeGraphDataset;
  conceptNodes: GraphConceptNode[];
  relationshipEdges: GraphRelationshipEdge[];
  selectedNodeId: string;
  selectedEdgeId?: string | null;
  expandedNodeIds: string[];
  nodeExpansionStatusMap?: Record<string, NodeExpansionStatus>;
  allowDynamicExpansion?: boolean;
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
  onExpandNode: (nodeId: string) => void,
  existingPositions?: Map<string, { x: number; y: number }>
): Node<TopicNodeData>[] {
  const hasSelection = selectedNodeId.length > 0;
  return conceptNodes.map((concept) => {
    const isSelected = concept.id === selectedNodeId;
    const isHighlighted = !isSelected && highlightedNodeIds.has(concept.id);
    const isDimmed = hasSelection && !isSelected && !isHighlighted;
    const hasStaticExpansion = Boolean(dataset.expansions[concept.id]);
    const canExpand =
      !concept.isCentral &&
      (hasStaticExpansion ||
        (allowDynamicExpansion && Boolean(concept.wikidataId)));
    const isExpanded = expandedNodeIds.has(concept.id);
    const expansionStatus: NodeExpansionStatus =
      nodeExpansionStatusMap?.[concept.id] ??
      (isExpanded ? 'expanded' : 'unexpanded');

    return {
      id: concept.id,
      type: 'topicNode',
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
        onExpand: onExpandNode,
      },
    };
  });
}

function toFlowEdges(
  relationshipEdges: GraphRelationshipEdge[],
  selectedNodeId: string,
  selectedEdgeId: string | null,
  onSelectEdge?: (edgeId: string | null) => void
): Edge<RelationshipEdgeData>[] {
  const hasNodeSelection = selectedNodeId.length > 0;
  return relationshipEdges.map((edge) => {
    const isSelected = selectedEdgeId === edge.id;
    const isHighlighted =
      isSelected ||
      (hasNodeSelection &&
        (edge.source === selectedNodeId || edge.target === selectedNodeId));
    const isDimmed =
      (hasNodeSelection || Boolean(selectedEdgeId)) && !isHighlighted;

    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: 'relationshipEdge',
      data: {
        label: edge.label,
        propertyId: edge.propertyId,
        isSelected,
        isHighlighted,
        isDimmed,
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
  nodeExpansionStatusMap,
  allowDynamicExpansion = false,
  onSelectNode,
  onSelectEdge,
  onExpandNode,
  onResetGraph,
}: KnowledgeGraphCanvasProps) {
  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const nodesInitialized = useNodesInitialized();
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<TopicNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<
    Edge<RelationshipEdgeData>
  >([]);
  const [zoomPercent, setZoomPercent] = useState(100);
  const layoutVersionRef = useRef<string>('');
  const pendingFitKeyRef = useRef<string>('');
  const prevNodeCountRef = useRef<number>(0);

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

  // Recalculate ELK layout whenever the graph structure changes (topic switch, expand, or reset)
  useEffect(() => {
    let cancelled = false;
    if (layoutVersionRef.current === structuralKey) return;

    const effectiveSelectedNode = selectedEdgeId ? '' : selectedNodeId;
    const initialFlowNodes = toFlowNodes(
      conceptNodes,
      dataset,
      effectiveSelectedNode,
      highlightedNodeIds,
      expandedSet,
      nodeExpansionStatusMap,
      allowDynamicExpansion,
      onExpandNode
    );
    const initialFlowEdges = toFlowEdges(
      relationshipEdges,
      effectiveSelectedNode,
      selectedEdgeId,
      onSelectEdge
    );

    const prevCount = prevNodeCountRef.current;
    const isInitialOrReset =
      prevCount === 0 || conceptNodes.length <= dataset.initialNodes.length;

    layoutGraphWithElk(
      initialFlowNodes,
      initialFlowEdges,
      dataset.rootTopicId
    ).then((layoutedNodes) => {
      if (cancelled) return;
      layoutVersionRef.current = structuralKey;
      prevNodeCountRef.current = conceptNodes.length;

      // Preserve user's current zoom/focus on large expansions (> 18 nodes)
      if (isInitialOrReset || conceptNodes.length <= AUTO_FIT_NODE_THRESHOLD) {
        pendingFitKeyRef.current = structuralKey;
      }

      setNodes(layoutedNodes);
      setEdges(initialFlowEdges);
    });

    return () => {
      cancelled = true;
    };
  }, [
    structuralKey,
    conceptNodes,
    relationshipEdges,
    dataset,
    selectedNodeId,
    selectedEdgeId,
    highlightedNodeIds,
    expandedSet,
    nodeExpansionStatusMap,
    allowDynamicExpansion,
    onExpandNode,
    onSelectEdge,
    setNodes,
    setEdges,
  ]);

  // Fit graph into safe area once React Flow has measured the newly positioned nodes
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

  // Update selection/highlight/status styling in-place without re-running ELK layout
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
        onExpandNode,
        positions
      );
    });
    setEdges(
      toFlowEdges(
        relationshipEdges,
        effectiveSelectedNode,
        selectedEdgeId,
        onSelectEdge
      )
    );
  }, [
    selectedNodeId,
    selectedEdgeId,
    highlightedNodeIds,
    expandedSet,
    nodeExpansionStatusMap,
    allowDynamicExpansion,
    conceptNodes,
    relationshipEdges,
    dataset,
    onExpandNode,
    onSelectEdge,
    setNodes,
    setEdges,
  ]);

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

  const handleFitView = useCallback(() => {
    fitView(SAFE_AREA_FIT_OPTIONS);
  }, [fitView]);

  const handleZoomIn = useCallback(() => {
    zoomIn({ duration: 180 });
  }, [zoomIn]);

  const handleZoomOut = useCallback(() => {
    zoomOut({ duration: 180 });
  }, [zoomOut]);

  const handleReset = useCallback(() => {
    layoutVersionRef.current = '';
    pendingFitKeyRef.current = '';
    prevNodeCountRef.current = 0;
    onSelectEdge?.(null);
    onResetGraph();
  }, [onResetGraph, onSelectEdge]);

  return (
    <div className="relative h-full w-full bg-[#0F1115]">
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
        onMoveEnd={(_evt, viewport) =>
          setZoomPercent(Math.round(viewport.zoom * 100))
        }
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

      {/* Floating Zoom & Layout Controls */}
      <div className="absolute bottom-5 left-5 z-10 flex items-center gap-1 rounded-xl border border-white/[0.08] bg-[#15181E]/95 p-1 shadow-lg">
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
          onClick={handleReset}
          aria-label="Reset graph layout"
          title="Reset graph"
          className="rounded-lg p-2 text-[#9CA3AF] transition-colors hover:bg-[#1F242E] hover:text-[#F2EFE9]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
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
