export interface LayoutNodeBox {
  id: string;
  position: { x: number; y: number };
  width: number;
  height: number;
}

const DEFAULT_PADDING = 32;
const RADIUS_RINGS = [255, 345, 435, 525, 615];
const ANGLE_OFFSETS = [0, 0.28, -0.28, 0.56, -0.56, 0.88, -0.88, 1.25, -1.25, 1.65, -1.65];

export function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  padding: number = DEFAULT_PADDING
): boolean {
  return !(
    a.x + a.width + padding <= b.x ||
    b.x + b.width + padding <= a.x ||
    a.y + a.height + padding <= b.y ||
    b.y + b.height + padding <= a.y
  );
}

export function placeIncrementalNodes(params: {
  existingNodes: LayoutNodeBox[];
  newNodeIds: string[];
  parentNodeId: string;
  rootNodeId: string;
  nodeWidth?: number;
  nodeHeight?: number;
  padding?: number;
}): Map<string, { x: number; y: number }> {
  const {
    existingNodes,
    newNodeIds,
    parentNodeId,
    rootNodeId,
    nodeWidth = 200,
    nodeHeight = 76,
    padding = DEFAULT_PADDING,
  } = params;

  const placements = new Map<string, { x: number; y: number }>();
  if (newNodeIds.length === 0) return placements;

  const occupiedBoxes = existingNodes.map((n) => ({
    x: n.position.x,
    y: n.position.y,
    width: n.width,
    height: n.height,
  }));

  const parent = existingNodes.find((n) => n.id === parentNodeId) ?? existingNodes[0];
  const root = existingNodes.find((n) => n.id === rootNodeId) ?? existingNodes[0];

  if (!parent) {
    newNodeIds.forEach((id, idx) => {
      placements.set(id, { x: idx * (nodeWidth + padding), y: 0 });
    });
    return placements;
  }

  const parentCenter = {
    x: parent.position.x + parent.width / 2,
    y: parent.position.y + parent.height / 2,
  };

  const rootCenter = root
    ? {
        x: root.position.x + root.width / 2,
        y: root.position.y + root.height / 2,
      }
    : parentCenter;

  const dx = parentCenter.x - rootCenter.x;
  const dy = parentCenter.y - rootCenter.y;
  const distanceFromRoot = Math.hypot(dx, dy);

  const isRootParent = parent.id === root?.id || distanceFromRoot < 1;
  const baseAngle = isRootParent ? -Math.PI / 2 : Math.atan2(dy, dx);
  const sectorSpan = isRootParent ? Math.PI * 1.8 : 2.35; // ~135 degrees outward fan

  const count = newNodeIds.length;
  const angleStep = count > 1 ? sectorSpan / (count - 1) : 0;

  newNodeIds.forEach((nodeId, index) => {
    const idealAngle =
      count === 1
        ? baseAngle
        : baseAngle - sectorSpan / 2 + index * angleStep;

    let chosenPosition: { x: number; y: number } | null = null;

    for (const radius of RADIUS_RINGS) {
      for (const offset of ANGLE_OFFSETS) {
        const angle = idealAngle + offset;
        const candidate = {
          x: Math.round(parentCenter.x + radius * Math.cos(angle) - nodeWidth / 2),
          y: Math.round(parentCenter.y + radius * Math.sin(angle) - nodeHeight / 2),
          width: nodeWidth,
          height: nodeHeight,
        };

        const hasCollision = occupiedBoxes.some((box) =>
          boxesOverlap(candidate, box, padding)
        );

        if (!hasCollision) {
          chosenPosition = { x: candidate.x, y: candidate.y };
          occupiedBoxes.push(candidate);
          break;
        }
      }
      if (chosenPosition) break;
    }

    // Deterministic outer fallback if all bounded rings are occupied
    if (!chosenPosition) {
      const fallbackRadius = RADIUS_RINGS[RADIUS_RINGS.length - 1] + 110 + index * 40;
      const fallbackPos = {
        x: Math.round(
          parentCenter.x + fallbackRadius * Math.cos(idealAngle) - nodeWidth / 2
        ),
        y: Math.round(
          parentCenter.y + fallbackRadius * Math.sin(idealAngle) - nodeHeight / 2
        ),
      };
      chosenPosition = fallbackPos;
      occupiedBoxes.push({
        ...fallbackPos,
        width: nodeWidth,
        height: nodeHeight,
      });
    }

    placements.set(nodeId, chosenPosition);
  });

  return placements;
}
