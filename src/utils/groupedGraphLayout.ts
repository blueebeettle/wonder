/**
 * Deterministic contextual graph organization (Stage 3G.7 / 3G.7.1).
 *
 * Reuses `classifyConnectionGroup` from the Relationship Presentation Engine to arrange visible nodes into
 * meaningful spatial sectors around the root topic, preserving BFS parent-child depth and minimizing
 * avoidable edge crossings — without replacing React Flow or ELK, and without fabricating entities or edges.
 */
import type {
  GraphConceptNode,
  GraphRelationshipEdge,
} from '../types/graph.ts';
import type { EntityClassification } from '../types/knowledge.ts';
import { classifyConnectionGroup } from '../services/knowledge/relationshipPresentation.ts';

export const GROUPED_CENTRAL_WIDTH = 244;
export const GROUPED_CENTRAL_HEIGHT = 92;
export const GROUPED_CONCEPT_WIDTH = 200;
export const GROUPED_CONCEPT_HEIGHT = 76;

export interface GraphGroupRegion {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  nodeIds: string[];
}

export interface IncrementalOrganizedPlacementResult {
  placements: Map<string, { x: number; y: number }>;
  regions: GraphGroupRegion[];
  nodeGroups: Map<string, { id: string; label: string }>;
}

function aabbOverlaps(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  padding: number
): boolean {
  return !(
    a.x + a.width + padding <= b.x ||
    b.x + b.width + padding <= a.x ||
    a.y + a.height + padding <= b.y ||
    b.y + b.height + padding <= a.y
  );
}

/**
 * Computes non-entity bounding regions for all contextual groups from current node positions.
 * Pure and deterministic: preserves existing/dragged node positions and derives tight region boxes.
 */
export function computeGroupRegionsFromPositions(params: {
  nodes: readonly GraphConceptNode[];
  positions: ReadonlyMap<string, { x: number; y: number }>;
  nodeGroups: ReadonlyMap<string, { id: string; label: string }>;
  rootTopicId: string;
}): GraphGroupRegion[] {
  const { nodes, positions, nodeGroups, rootTopicId } = params;
  const grouped = new Map<
    string,
    { label: string; nodes: GraphConceptNode[] }
  >();

  for (const node of nodes) {
    if (node.id === rootTopicId || !positions.has(node.id)) continue;
    const g = nodeGroups.get(node.id);
    if (!g) continue;
    const entry = grouped.get(g.id);
    if (entry) {
      entry.nodes.push(node);
    } else {
      grouped.set(g.id, { label: g.label, nodes: [node] });
    }
  }

  const ordered = Array.from(grouped.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  );

  const regions: GraphGroupRegion[] = [];
  for (const [groupId, group] of ordered) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const node of group.nodes) {
      const pos = positions.get(node.id);
      if (!pos) continue;
      const w = node.isCentral ? GROUPED_CENTRAL_WIDTH : GROUPED_CONCEPT_WIDTH;
      const h = node.isCentral
        ? GROUPED_CENTRAL_HEIGHT
        : GROUPED_CONCEPT_HEIGHT;
      minX = Math.min(minX, pos.x);
      minY = Math.min(minY, pos.y);
      maxX = Math.max(maxX, pos.x + w);
      maxY = Math.max(maxY, pos.y + h);
    }

    if (Number.isFinite(minX)) {
      const padX = 24;
      const padTop = 38;
      const padBottom = 22;
      regions.push({
        id: groupId,
        label: group.label,
        x: Math.round(minX - padX),
        y: Math.round(minY - padTop),
        width: Math.round(maxX - minX + padX * 2),
        height: Math.round(maxY - minY + padTop + padBottom),
        nodeIds: group.nodes.map((n) => n.id),
      });
    }
  }

  return regions;
}

export interface GroupedNetworkLayoutResult {
  positions: Map<string, { x: number; y: number }>;
  regions: GraphGroupRegion[];
  nodeGroups: Map<string, { id: string; label: string }>;
}

/**
 * Assigns each visible non-root node to a deterministic contextual group based only on visible relationships,
 * verified classifications, and active spoiler state. Spoiler-hidden nodes always land in "Protected topics".
 */
export function assignGraphNodeGroups(params: {
  nodes: readonly GraphConceptNode[];
  edges: readonly GraphRelationshipEdge[];
  rootTopicId: string;
  rootClassification?: EntityClassification;
  isFictionalContext: boolean;
  hiddenSpoilerNodeIds?: ReadonlySet<string>;
  hiddenSpoilerEdgeIds?: ReadonlySet<string>;
}): Map<string, { id: string; label: string }> {
  const {
    nodes,
    edges,
    rootTopicId,
    rootClassification,
    isFictionalContext,
    hiddenSpoilerNodeIds,
    hiddenSpoilerEdgeIds,
  } = params;

  const rootNode = nodes.find((n) => n.id === rootTopicId) ?? nodes[0];
  const nodeGroups = new Map<string, { id: string; label: string }>();

  for (const node of nodes) {
    if (node.id === rootTopicId) {
      nodeGroups.set(node.id, { id: 'root', label: 'Starting topic' });
      continue;
    }

    const topicHidden = hiddenSpoilerNodeIds?.has(node.id) ?? false;
    if (topicHidden) {
      nodeGroups.set(node.id, { id: 'protected', label: 'Protected topics' });
      continue;
    }

    const incidentRelations = edges
      .filter((e) => e.source === node.id || e.target === node.id)
      .map((e) => {
        const edgeHidden =
          (hiddenSpoilerEdgeIds?.has(e.id) ?? false) ||
          (hiddenSpoilerNodeIds?.has(e.source) ?? false) ||
          (hiddenSpoilerNodeIds?.has(e.target) ?? false);
        return {
          propertyId: edgeHidden ? undefined : e.propertyId,
          perspective: edgeHidden ? undefined : e.perspective,
          hidden: edgeHidden,
        };
      });

    // Prefer direct root edges when deciding the node's primary contextual group
    const rootEdges = edges.filter(
      (e) =>
        (e.source === rootTopicId && e.target === node.id) ||
        (e.target === rootTopicId && e.source === node.id)
    );
    const primarySource =
      rootEdges.length > 0
        ? rootEdges.map((e) => {
            const edgeHidden =
              (hiddenSpoilerEdgeIds?.has(e.id) ?? false) ||
              (hiddenSpoilerNodeIds?.has(e.source) ?? false) ||
              (hiddenSpoilerNodeIds?.has(e.target) ?? false);
            return {
              propertyId: edgeHidden ? undefined : e.propertyId,
              perspective: edgeHidden ? undefined : e.perspective,
              hidden: edgeHidden,
            };
          })
        : incidentRelations;

    const group = classifyConnectionGroup({
      card: {
        topicHidden: false,
        category: node.category,
        targetClassification: node.classification,
        relations: primarySource as never,
      },
      sourceClassification: rootClassification ?? rootNode?.classification,
      sourceCategory: rootNode?.category,
      isFictionalContext,
    });
    nodeGroups.set(node.id, group);
  }

  return nodeGroups;
}

/**
 * Deterministic grouped radial-sector layout:
 * - Root stays at (0, 0).
 * - Each contextual group occupies a dedicated angular sector with inter-sector gaps so group regions
 *   remain visually distinct and cross-sector edge crossings are reduced.
 * - Multi-level nodes are ordered by BFS depth from root.
 */
export function computeGroupedNetworkLayout(params: {
  nodes: readonly GraphConceptNode[];
  edges: readonly GraphRelationshipEdge[];
  rootTopicId: string;
  rootClassification?: EntityClassification;
  isFictionalContext: boolean;
  hiddenSpoilerNodeIds?: ReadonlySet<string>;
  hiddenSpoilerEdgeIds?: ReadonlySet<string>;
}): GroupedNetworkLayoutResult {
  const {
    nodes,
    edges,
    rootTopicId,
    rootClassification,
    isFictionalContext,
    hiddenSpoilerNodeIds,
    hiddenSpoilerEdgeIds,
  } = params;

  const positions = new Map<string, { x: number; y: number }>();
  const nodeGroups = assignGraphNodeGroups({
    nodes,
    edges,
    rootTopicId,
    rootClassification,
    isFictionalContext,
    hiddenSpoilerNodeIds,
    hiddenSpoilerEdgeIds,
  });

  if (nodes.length === 0) {
    return { positions, regions: [], nodeGroups };
  }

  // BFS depth from root for parent-child ring ordering
  const depthMap = new Map<string, number>([[rootTopicId, 0]]);
  const queue: string[] = [rootTopicId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    const currDepth = depthMap.get(curr) ?? 0;
    for (const e of edges) {
      const next =
        e.source === curr ? e.target : e.target === curr ? e.source : null;
      if (next && !depthMap.has(next)) {
        depthMap.set(next, currDepth + 1);
        queue.push(next);
      }
    }
  }

  // Center root at (0, 0)
  positions.set(rootTopicId, { x: 0, y: 0 });

  // Group non-root nodes deterministically
  const groupedNodes = new Map<
    string,
    { label: string; nodes: GraphConceptNode[] }
  >();
  for (const node of nodes) {
    if (node.id === rootTopicId) continue;
    const g = nodeGroups.get(node.id) ?? {
      id: 'related',
      label: 'Related topics',
    };
    let entry = groupedNodes.get(g.id);
    if (!entry) {
      entry = { label: g.label, nodes: [] };
      groupedNodes.set(g.id, entry);
    }
    entry.nodes.push(node);
  }

  const orderedGroups = [...groupedNodes.entries()].sort(([a], [b]) =>
    a.localeCompare(b)
  );
  const totalNonRoot =
    nodes.length - (nodes.some((n) => n.id === rootTopicId) ? 1 : 0);
  if (orderedGroups.length === 0 || totalNonRoot === 0) {
    return { positions, regions: [], nodeGroups };
  }

  // Reserve a clean angular gap between sectors so adjacent group boundaries do not collide.
  const TWO_PI = Math.PI * 2;
  const sectorGap = orderedGroups.length > 1 ? 0.16 : 0;
  const usableAngle = Math.max(
    Math.PI,
    TWO_PI - sectorGap * orderedGroups.length
  );
  const minSlice = (usableAngle / Math.max(orderedGroups.length, 1)) * 0.42;
  const remainingAngle = Math.max(
    0,
    usableAngle - minSlice * orderedGroups.length
  );

  let currentAngle = -Math.PI / 2;

  for (const [_groupId, group] of orderedGroups) {
    const share = group.nodes.length / totalNonRoot;
    const sectorAngle = minSlice + remainingAngle * share;
    const sortedMembers = [...group.nodes].sort((a, b) => {
      const da = depthMap.get(a.id) ?? 99;
      const db = depthMap.get(b.id) ?? 99;
      if (da !== db) return da - db;
      return a.id.localeCompare(b.id);
    });

    // Place members in concentric arcs clear of the root node and neighboring sectors
    const baseRadius = orderedGroups.length <= 2 ? 320 : 370;
    const ringGap = 165;
    const perRing = Math.max(
      1,
      Math.min(3, Math.floor((sectorAngle * baseRadius) / 260) || 1)
    );

    sortedMembers.forEach((node, idx) => {
      const ringIndex = Math.floor(idx / perRing);
      const indexInRing = idx % perRing;
      const countInThisRing = Math.min(
        perRing,
        sortedMembers.length - ringIndex * perRing
      );
      const radius = baseRadius + ringIndex * ringGap;
      const frac =
        countInThisRing === 1
          ? 0.5
          : (indexInRing + 0.5) / countInThisRing;
      const angle = currentAngle + sectorAngle * frac;

      const w = node.isCentral ? GROUPED_CENTRAL_WIDTH : GROUPED_CONCEPT_WIDTH;
      const h = node.isCentral
        ? GROUPED_CENTRAL_HEIGHT
        : GROUPED_CONCEPT_HEIGHT;
      const cx = Math.cos(angle) * radius;
      const cy = Math.sin(angle) * radius;
      const x = Math.round(cx - w / 2 + GROUPED_CENTRAL_WIDTH / 2);
      const y = Math.round(cy - h / 2 + GROUPED_CENTRAL_HEIGHT / 2);

      positions.set(node.id, { x, y });
    });

    currentAngle += sectorAngle + sectorGap;
  }

  // Deterministic AABB overlap resolution so no two nodes ever overlap
  const minGapX = 24;
  const minGapY = 24;
  const orderedIds = Array.from(positions.keys()).sort((a, b) =>
    a === rootTopicId ? -1 : b === rootTopicId ? 1 : a.localeCompare(b)
  );
  const sizeById = new Map<string, { w: number; h: number }>();
  for (const n of nodes) {
    sizeById.set(n.id, {
      w: n.isCentral ? GROUPED_CENTRAL_WIDTH : GROUPED_CONCEPT_WIDTH,
      h: n.isCentral ? GROUPED_CENTRAL_HEIGHT : GROUPED_CONCEPT_HEIGHT,
    });
  }

  for (let iter = 0; iter < 18; iter++) {
    let moved = false;
    for (let i = 0; i < orderedIds.length; i++) {
      const idA = orderedIds[i];
      const posA = positions.get(idA)!;
      const sizeA = sizeById.get(idA)!;
      for (let j = i + 1; j < orderedIds.length; j++) {
        const idB = orderedIds[j];
        const posB = positions.get(idB)!;
        const sizeB = sizeById.get(idB)!;

        const cxA = posA.x + sizeA.w / 2;
        const cyA = posA.y + sizeA.h / 2;
        const cxB = posB.x + sizeB.w / 2;
        const cyB = posB.y + sizeB.h / 2;

        const reqX = (sizeA.w + sizeB.w) / 2 + minGapX;
        const reqY = (sizeA.h + sizeB.h) / 2 + minGapY;
        const dx = cxB - cxA;
        const dy = cyB - cyA;
        const overlapX = reqX - Math.abs(dx);
        const overlapY = reqY - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          const pushAlongX = overlapX <= overlapY;
          if (idA === rootTopicId) {
            if (pushAlongX) {
              posB.x += Math.round((dx >= 0 ? 1 : -1) * overlapX);
            } else {
              posB.y += Math.round((dy >= 0 ? 1 : -1) * overlapY);
            }
          } else if (pushAlongX) {
            const half = Math.ceil(overlapX / 2);
            const sign = dx >= 0 ? 1 : -1;
            posA.x -= sign * half;
            posB.x += sign * half;
          } else {
            const half = Math.ceil(overlapY / 2);
            const sign = dy >= 0 ? 1 : -1;
            posA.y -= sign * half;
            posB.y += sign * half;
          }
        }
      }
    }
    if (!moved) break;
  }

  const regions = computeGroupRegionsFromPositions({
    nodes,
    positions,
    nodeGroups,
    rootTopicId,
  });

  return { positions, regions, nodeGroups };
}

/**
 * Incrementally places newly discovered nodes in Organized Layout mode without moving existing
 * or manually positioned nodes. New nodes join their existing contextual group or form a new
 * non-overlapping group sector in open space.
 */
export function placeIncrementalOrganizedNodes(params: {
  nodes: readonly GraphConceptNode[];
  edges: readonly GraphRelationshipEdge[];
  existingPositions: ReadonlyMap<string, { x: number; y: number }>;
  newNodeIds: readonly string[];
  parentNodeId: string;
  rootTopicId: string;
  rootClassification?: EntityClassification;
  isFictionalContext: boolean;
  hiddenSpoilerNodeIds?: ReadonlySet<string>;
  hiddenSpoilerEdgeIds?: ReadonlySet<string>;
}): IncrementalOrganizedPlacementResult {
  const {
    nodes,
    edges,
    existingPositions,
    newNodeIds,
    parentNodeId,
    rootTopicId,
    rootClassification,
    isFictionalContext,
    hiddenSpoilerNodeIds,
    hiddenSpoilerEdgeIds,
  } = params;

  const nodeGroups = assignGraphNodeGroups({
    nodes,
    edges,
    rootTopicId,
    rootClassification,
    isFictionalContext,
    hiddenSpoilerNodeIds,
    hiddenSpoilerEdgeIds,
  });

  const placements = new Map<string, { x: number; y: number }>();
  if (newNodeIds.length === 0) {
    const regions = computeGroupRegionsFromPositions({
      nodes,
      positions: existingPositions,
      nodeGroups,
      rootTopicId,
    });
    return { placements, regions, nodeGroups };
  }

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const occupiedBoxes: Array<{
    x: number;
    y: number;
    width: number;
    height: number;
  }> = [];

  for (const [id, pos] of existingPositions.entries()) {
    const n = nodeById.get(id);
    const isCentral = n?.isCentral || id === rootTopicId;
    occupiedBoxes.push({
      x: pos.x,
      y: pos.y,
      width: isCentral ? GROUPED_CENTRAL_WIDTH : GROUPED_CONCEPT_WIDTH,
      height: isCentral ? GROUPED_CENTRAL_HEIGHT : GROUPED_CONCEPT_HEIGHT,
    });
  }

  const rootPos = existingPositions.get(rootTopicId) ?? { x: 0, y: 0 };
  const rootCenter = {
    x: rootPos.x + GROUPED_CENTRAL_WIDTH / 2,
    y: rootPos.y + GROUPED_CENTRAL_HEIGHT / 2,
  };

  const parentPos = existingPositions.get(parentNodeId) ?? rootPos;
  const parentIsRoot = parentNodeId === rootTopicId;
  const parentCenter = {
    x:
      parentPos.x +
      (parentIsRoot ? GROUPED_CENTRAL_WIDTH : GROUPED_CONCEPT_WIDTH) / 2,
    y:
      parentPos.y +
      (parentIsRoot ? GROUPED_CENTRAL_HEIGHT : GROUPED_CONCEPT_HEIGHT) / 2,
  };

  // Compute centroids & region boxes for existing groups
  const existingRegions = computeGroupRegionsFromPositions({
    nodes,
    positions: existingPositions,
    nodeGroups,
    rootTopicId,
  });
  const existingRegionByGroup = new Map<string, GraphGroupRegion>();
  const existingCentroidsByGroup = new Map<string, { x: number; y: number }>();
  for (const region of existingRegions) {
    existingRegionByGroup.set(region.id, region);
    existingCentroidsByGroup.set(region.id, {
      x: region.x + region.width / 2,
      y: region.y + region.height / 2,
    });
  }

  // Group new nodes by their assigned contextual group
  const newByGroup = new Map<string, string[]>();
  const newNodeIdSet = new Set(newNodeIds);
  for (const id of newNodeIds) {
    if (existingPositions.has(id) || !newNodeIdSet.has(id)) continue;
    const g = nodeGroups.get(id) ?? { id: 'related', label: 'Related topics' };
    const list = newByGroup.get(g.id);
    if (list) {
      list.push(id);
    } else {
      newByGroup.set(g.id, [id]);
    }
  }

  const orderedNewGroups = Array.from(newByGroup.keys()).sort((a, b) =>
    a.localeCompare(b)
  );
  const padding = 24;
  const angleOffsets = [
    0, 0.28, -0.28, 0.56, -0.56, 0.88, -0.88, 1.22, -1.22, 1.6, -1.6, 2.05,
    -2.05,
  ];
  const TWO_PI = Math.PI * 2;

  // Track occupied bearings of existing groups for placing brand-new groups
  const usedAngles: number[] = Array.from(existingCentroidsByGroup.values()).map(
    (c) => {
      const a = Math.atan2(c.y - rootCenter.y, c.x - rootCenter.x);
      return a < 0 ? a + TWO_PI : a;
    }
  );

  const pickOpenSectorAngle = (): number => {
    if (usedAngles.length === 0) {
      const fallback = Math.atan2(
        parentCenter.y - rootCenter.y,
        parentCenter.x - rootCenter.x
      );
      const normalized =
        Math.hypot(parentCenter.x - rootCenter.x, parentCenter.y - rootCenter.y) <
        1
          ? -Math.PI / 2
          : fallback;
      const positive = normalized < 0 ? normalized + TWO_PI : normalized;
      usedAngles.push(positive);
      return positive;
    }
    const sorted = [...usedAngles].sort((a, b) => a - b);
    let bestMid = sorted[0] + Math.PI;
    let bestGap = -1;
    for (let i = 0; i < sorted.length; i++) {
      const curr = sorted[i];
      const next = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + TWO_PI;
      const gap = next - curr;
      if (gap > bestGap) {
        bestGap = gap;
        bestMid = curr + gap / 2;
      }
    }
    const normalized = ((bestMid % TWO_PI) + TWO_PI) % TWO_PI;
    usedAngles.push(normalized);
    return normalized;
  };

  for (const groupId of orderedNewGroups) {
    const memberIds = newByGroup.get(groupId)!;
    const existingRegion = existingRegionByGroup.get(groupId);
    const existingCentroid = existingCentroidsByGroup.get(groupId);
    const parentGroup = nodeGroups.get(parentNodeId)?.id;

    let anchor: { x: number; y: number };
    let baseAngle: number;
    let radii: number[];

    if (existingCentroid && existingRegion) {
      // Join an existing contextual group: expand outward from group centroid (or parent if inside same group)
      anchor =
        parentGroup === groupId ? parentCenter : existingCentroid;
      const dx = anchor.x - rootCenter.x;
      const dy = anchor.y - rootCenter.y;
      baseAngle =
        Math.hypot(dx, dy) < 1 ? -Math.PI / 2 : Math.atan2(dy, dx);
      radii = [140, 225, 310, 400, 495, 595];
    } else {
      // Brand-new contextual group: claim an open angular sector around the root
      anchor = rootCenter;
      baseAngle = pickOpenSectorAngle();
      const maxExistingDist = existingRegions.reduce((maxD, r) => {
        const cx = r.x + r.width / 2;
        const cy = r.y + r.height / 2;
        return Math.max(maxD, Math.hypot(cx - rootCenter.x, cy - rootCenter.y));
      }, 320);
      const startR = Math.max(370, Math.min(540, Math.round(maxExistingDist + 80)));
      radii = [startR, startR + 145, startR + 290, startR + 435];
    }

    const otherRegions = existingRegions.filter((r) => r.id !== groupId);
    const count = memberIds.length;
    const span = count > 1 ? Math.min(1.1, 0.32 * (count - 1)) : 0;
    const step = count > 1 ? span / (count - 1) : 0;

    memberIds.forEach((nodeId, idx) => {
      const idealAngle =
        count === 1 ? baseAngle : baseAngle - span / 2 + idx * step;

      let chosen: { x: number; y: number } | null = null;
      let fallback: { x: number; y: number } | null = null;

      for (const r of radii) {
        for (const offset of angleOffsets) {
          const angle = idealAngle + offset;
          const cand = {
            x: Math.round(anchor.x + Math.cos(angle) * r - GROUPED_CONCEPT_WIDTH / 2),
            y: Math.round(anchor.y + Math.sin(angle) * r - GROUPED_CONCEPT_HEIGHT / 2),
            width: GROUPED_CONCEPT_WIDTH,
            height: GROUPED_CONCEPT_HEIGHT,
          };
          const hitsNode = occupiedBoxes.some((b) =>
            aabbOverlaps(cand, b, padding)
          );
          if (hitsNode) continue;

          const hitsOtherGroup = otherRegions.some((reg) =>
            aabbOverlaps(cand, reg, 12)
          );
          if (!hitsOtherGroup) {
            chosen = { x: cand.x, y: cand.y };
            break;
          }
          if (!fallback) {
            fallback = { x: cand.x, y: cand.y };
          }
        }
        if (chosen) break;
      }

      const finalPos = chosen ??
        fallback ?? {
          x: Math.round(
            anchor.x +
              Math.cos(idealAngle) * (radii[radii.length - 1] + idx * 110) -
              GROUPED_CONCEPT_WIDTH / 2
          ),
          y: Math.round(
            anchor.y +
              Math.sin(idealAngle) * (radii[radii.length - 1] + idx * 110) -
              GROUPED_CONCEPT_HEIGHT / 2
          ),
        };

      placements.set(nodeId, finalPos);
      occupiedBoxes.push({
        x: finalPos.x,
        y: finalPos.y,
        width: GROUPED_CONCEPT_WIDTH,
        height: GROUPED_CONCEPT_HEIGHT,
      });
    });
  }

  const combinedPositions = new Map(existingPositions);
  for (const [id, pos] of placements.entries()) {
    combinedPositions.set(id, pos);
  }

  const regions = computeGroupRegionsFromPositions({
    nodes,
    positions: combinedPositions,
    nodeGroups,
    rootTopicId,
  });

  return { placements, regions, nodeGroups };
}
