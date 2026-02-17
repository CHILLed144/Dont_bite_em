export type ViewportMetrics = {
  videoW: number;
  videoH: number;
  canvasCssW: number;
  canvasCssH: number;
  canvasW: number;
  canvasH: number;
  dpr: number;
  mirrorX: boolean;
};

export type CanvasBackingStoreSize = {
  canvasW: number;
  canvasH: number;
  dpr: number;
};

type ComputeViewportMetricsArgs = {
  videoW: number;
  videoH: number;
  canvasCssW: number;
  canvasCssH: number;
  dpr: number;
  mirrorX: boolean;
};

export function computeCanvasBackingStoreSize(
  cssW: number,
  cssH: number,
  dpr: number,
): CanvasBackingStoreSize {
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;

  // Use nearest-integer rounding to avoid systematic undersizing/oversizing.
  return {
    canvasW: Math.round(cssW * safeDpr),
    canvasH: Math.round(cssH * safeDpr),
    dpr: safeDpr,
  };
}

export function computeViewportMetrics(
  args: ComputeViewportMetricsArgs,
): ViewportMetrics | null {
  const {
    videoW,
    videoH,
    canvasCssW,
    canvasCssH,
    dpr,
    mirrorX,
  } = args;

  const { canvasW, canvasH, dpr: safeDpr } = computeCanvasBackingStoreSize(
    canvasCssW,
    canvasCssH,
    dpr,
  );

  if (videoW <= 0 || videoH <= 0) {
    return null;
  }

  return {
    videoW,
    videoH,
    canvasCssW,
    canvasCssH,
    canvasW,
    canvasH,
    dpr: safeDpr,
    mirrorX,
  };
}

export function areMetricsEqual(
  a: ViewportMetrics | null,
  b: ViewportMetrics | null,
): boolean {
  if (a === b) {
    return true;
  }

  if (!a || !b) {
    return false;
  }

  return (
    a.videoW === b.videoW &&
    a.videoH === b.videoH &&
    a.canvasCssW === b.canvasCssW &&
    a.canvasCssH === b.canvasCssH &&
    a.canvasW === b.canvasW &&
    a.canvasH === b.canvasH &&
    a.dpr === b.dpr &&
    a.mirrorX === b.mirrorX
  );
}
