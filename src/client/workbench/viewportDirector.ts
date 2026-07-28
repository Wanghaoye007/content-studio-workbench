import type { PanelPlacement } from './interactionMachine';

export type Rect = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

export type Size = {
  width: number;
  height: number;
};

export type Point = {
  x: number;
  y: number;
};

export type NodePickerPlacement = {
  position: Point;
  panelPlacement: PanelPlacement;
};

export function isUsableCanvasSize(size: Size): boolean {
  return Number.isFinite(size.width)
    && Number.isFinite(size.height)
    && size.width > 0
    && size.height > 0;
}

export function getCanvasFitPadding() {
  return {
    top: '72px',
    right: '64px',
    bottom: '72px',
    left: '104px',
  } as const;
}

export type FlowTransform = Point & {
  zoom: number;
};

export type ViewportEdge = 'top' | 'right' | 'bottom' | 'left';

export type ViewportPadding = Record<ViewportEdge, number>;

export type ViewportObstacle = {
  edge: ViewportEdge;
  rect: Rect;
};

export function choosePanelPlacement(
  anchor: Rect,
  viewport: Rect,
  panel: Size,
  gap = 16,
): PanelPlacement {
  const leftSpace = anchor.left - viewport.left - gap;
  const rightSpace = viewport.right - anchor.right - gap;
  const rightFits = rightSpace >= panel.width;
  const leftFits = leftSpace >= panel.width;

  if (rightFits) return 'right';
  if (leftFits) return 'left';
  return rightSpace >= leftSpace ? 'right' : 'left';
}

export function placeNodePicker(
  releasePoint: Point,
  viewport: Rect,
  picker: Size,
  margin = 16,
): NodePickerPlacement {
  const viewportWidth = viewport.right - viewport.left;
  const viewportHeight = viewport.bottom - viewport.top;
  const maxX = Math.max(margin, viewportWidth - picker.width - margin);
  const maxY = Math.max(margin, viewportHeight - picker.height - margin);

  return {
    position: {
      x: clamp(releasePoint.x - viewport.left, margin, maxX),
      y: clamp(releasePoint.y - viewport.top, margin, maxY),
    },
    panelPlacement: releasePoint.x > viewport.left + viewportWidth / 2 ? 'left' : 'right',
  };
}

export function constrainNodePositionToViewport(
  position: Point,
  node: Rect,
  viewport: Rect,
  zoom: number,
  margin = 24,
  obstacles: Rect[] = [],
): Point {
  const safeZoom = zoom > 0 ? zoom : 1;
  const availableWidth = Math.max(0, viewport.right - viewport.left - margin * 2);
  const availableHeight = Math.max(0, viewport.bottom - viewport.top - margin * 2);
  const nodeWidth = node.right - node.left;
  const nodeHeight = node.bottom - node.top;

  let horizontalDelta = nodeWidth > availableWidth
    ? (viewport.left + viewport.right - node.left - node.right) / 2
    : node.left < viewport.left + margin
      ? viewport.left + margin - node.left
      : node.right > viewport.right - margin
        ? viewport.right - margin - node.right
        : 0;
  let verticalDelta = nodeHeight > availableHeight
    ? (viewport.top + viewport.bottom - node.top - node.bottom) / 2
    : node.top < viewport.top + margin
      ? viewport.top + margin - node.top
      : node.bottom > viewport.bottom - margin
        ? viewport.bottom - margin - node.bottom
        : 0;

  let adjustedNode = translateRect(node, horizontalDelta, verticalDelta);
  for (const obstacle of obstacles) {
    if (!rectsOverlap(adjustedNode, obstacle, margin)) continue;
    const candidates = [
      { x: obstacle.left - margin - adjustedNode.right, y: 0 },
      { x: obstacle.right + margin - adjustedNode.left, y: 0 },
      { x: 0, y: obstacle.top - margin - adjustedNode.bottom },
      { x: 0, y: obstacle.bottom + margin - adjustedNode.top },
    ];
    const safeCandidates = candidates.filter((candidate) => {
      const translated = translateRect(adjustedNode, candidate.x, candidate.y);
      return translated.left >= viewport.left + margin
        && translated.right <= viewport.right - margin
        && translated.top >= viewport.top + margin
        && translated.bottom <= viewport.bottom - margin;
    });
    const candidate = (safeCandidates.length > 0 ? safeCandidates : candidates)
      .sort((left, right) => (
        Math.abs(left.x) + Math.abs(left.y) - Math.abs(right.x) - Math.abs(right.y)
      ))[0];
    horizontalDelta += candidate.x;
    verticalDelta += candidate.y;
    adjustedNode = translateRect(adjustedNode, candidate.x, candidate.y);
  }

  return {
    x: position.x + horizontalDelta / safeZoom,
    y: position.y + verticalDelta / safeZoom,
  };
}

export function flowNodeRectToViewport(
  position: Point,
  size: Size,
  transform: FlowTransform,
  stageOrigin: Point,
): Rect {
  const left = stageOrigin.x + transform.x + position.x * transform.zoom;
  const top = stageOrigin.y + transform.y + position.y * transform.zoom;
  return {
    left,
    right: left + size.width * transform.zoom,
    top,
    bottom: top + size.height * transform.zoom,
  };
}

export function hasViewportClipping(
  nodes: Rect[],
  viewport: Rect,
  margin = 24,
): boolean {
  return nodes.some((node) => (
    node.left < viewport.left + margin
    || node.right > viewport.right - margin
    || node.top < viewport.top + margin
    || node.bottom > viewport.bottom - margin
  ));
}

export function hasViewportObstruction(
  nodes: Rect[],
  obstacles: Rect[],
  margin = 12,
): boolean {
  return nodes.some((node) => obstacles.some((obstacle) => rectsOverlap(node, obstacle, margin)));
}

export function buildViewportPadding(
  viewport: Rect,
  obstacles: ViewportObstacle[],
  base: ViewportPadding,
  gap = 12,
): ViewportPadding {
  return obstacles.reduce<ViewportPadding>((padding, obstacle) => {
    const occupied = obstacle.edge === 'left'
      ? obstacle.rect.right - viewport.left + gap
      : obstacle.edge === 'right'
        ? viewport.right - obstacle.rect.left + gap
        : obstacle.edge === 'top'
          ? obstacle.rect.bottom - viewport.top + gap
          : viewport.bottom - obstacle.rect.top + gap;
    return {
      ...padding,
      [obstacle.edge]: Math.max(padding[obstacle.edge], occupied),
    };
  }, { ...base });
}

export function getViewportPanToAvoidObstacles(
  nodes: Rect[],
  viewport: Rect,
  obstacles: Rect[],
  margin = 24,
): Point | null {
  let offset = { x: 0, y: 0 };
  let adjustedNodes = nodes;

  for (const obstacle of obstacles) {
    const overlappingNodes = adjustedNodes.filter((node) => rectsOverlap(node, obstacle, margin));
    if (overlappingNodes.length === 0) continue;
    const minLeft = Math.min(...overlappingNodes.map((node) => node.left));
    const maxRight = Math.max(...overlappingNodes.map((node) => node.right));
    const minTop = Math.min(...overlappingNodes.map((node) => node.top));
    const maxBottom = Math.max(...overlappingNodes.map((node) => node.bottom));
    const candidates = [
      { x: obstacle.left - margin - maxRight, y: 0 },
      { x: obstacle.right + margin - minLeft, y: 0 },
      { x: 0, y: obstacle.top - margin - maxBottom },
      { x: 0, y: obstacle.bottom + margin - minTop },
    ].sort((left, right) => (
      Math.abs(left.x) + Math.abs(left.y) - Math.abs(right.x) - Math.abs(right.y)
    ));
    const candidate = candidates.find((translation) => adjustedNodes.every((node) => {
      const translated = translateRect(node, translation.x, translation.y);
      return translated.left >= viewport.left + margin
        && translated.right <= viewport.right - margin
        && translated.top >= viewport.top + margin
        && translated.bottom <= viewport.bottom - margin;
    }));
    if (!candidate) return null;
    offset = { x: offset.x + candidate.x, y: offset.y + candidate.y };
    adjustedNodes = adjustedNodes.map((node) => translateRect(node, candidate.x, candidate.y));
  }

  return offset;
}

export function buildFocusNodeIds(anchorNodeId: string, targetNodeIds: string[]): string[] {
  const targets = [...new Set(targetNodeIds)]
    .filter((nodeId) => nodeId !== anchorNodeId)
    .sort((left, right) => left.localeCompare(right));
  return [anchorNodeId, ...targets];
}

export function shouldApplyAutoFocus(requestRevision: number, userRevision: number): boolean {
  return requestRevision >= userRevision;
}

export function shouldApplyResponsiveFit(requestRevision: number, userRevision: number): boolean {
  return requestRevision === 0
    && userRevision === 0
    && shouldApplyAutoFocus(requestRevision, userRevision);
}

export function isUserViewportGesture(event: unknown): boolean {
  return event !== null && event !== undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function translateRect(rect: Rect, x: number, y: number): Rect {
  return {
    left: rect.left + x,
    right: rect.right + x,
    top: rect.top + y,
    bottom: rect.bottom + y,
  };
}

function rectsOverlap(node: Rect, obstacle: Rect, margin: number): boolean {
  return node.right > obstacle.left - margin
    && node.left < obstacle.right + margin
    && node.bottom > obstacle.top - margin
    && node.top < obstacle.bottom + margin;
}
