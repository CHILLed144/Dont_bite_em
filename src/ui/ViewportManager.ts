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

export type ViewportManagerArgs = {
  videoEl: HTMLVideoElement;
  canvasEl: HTMLCanvasElement;
  mirrorX?: boolean;
};

export type CanvasBackingStoreSize = {
  canvasW: number;
  canvasH: number;
  dpr: number;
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

function formatCssPx(value: number): string {
  return `${value}px`;
}

function getVideoCssSize(videoEl: HTMLVideoElement): { cssW: number; cssH: number } {
  const rect = videoEl.getBoundingClientRect();
  return {
    cssW: Math.max(0, rect.width),
    cssH: Math.max(0, rect.height),
  };
}

function areMetricsEqual(a: ViewportMetrics | null, b: ViewportMetrics | null): boolean {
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

export class ViewportManager {
  private readonly videoEl: HTMLVideoElement;
  private readonly canvasEl: HTMLCanvasElement;

  private mirrorX: boolean;
  private started = false;
  private metrics: ViewportMetrics | null = null;

  private resizeObserver: ResizeObserver | null = null;
  private usingWindowResizeFallback = false;

  private readonly listeners = new Set<(metrics: ViewportMetrics | null) => void>();

  private readonly handleLoadedMetadata = (): void => {
    this.refreshMetrics();
  };

  private readonly handleWindowResize = (): void => {
    this.refreshMetrics();
  };

  constructor(args: ViewportManagerArgs) {
    this.videoEl = args.videoEl;
    this.canvasEl = args.canvasEl;
    this.mirrorX = args.mirrorX ?? false;
  }

  start(): void {
    if (this.started) {
      return;
    }

    this.started = true;
    this.videoEl.addEventListener('loadedmetadata', this.handleLoadedMetadata);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.refreshMetrics();
      });
      this.resizeObserver.observe(this.videoEl);
      this.usingWindowResizeFallback = false;
    } else {
      window.addEventListener('resize', this.handleWindowResize);
      this.usingWindowResizeFallback = true;
    }

    this.refreshMetrics();
  }

  stop(): void {
    if (!this.started) {
      return;
    }

    this.started = false;
    this.videoEl.removeEventListener('loadedmetadata', this.handleLoadedMetadata);

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    if (this.usingWindowResizeFallback) {
      window.removeEventListener('resize', this.handleWindowResize);
      this.usingWindowResizeFallback = false;
    }
  }

  setMirrorX(mirrorX: boolean): void {
    if (this.mirrorX === mirrorX) {
      return;
    }

    this.mirrorX = mirrorX;
    this.refreshMetrics();
  }

  getMetrics(): ViewportMetrics | null {
    return this.metrics;
  }

  onChange(cb: (metrics: ViewportMetrics | null) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private refreshMetrics(): void {
    const { cssW, cssH } = getVideoCssSize(this.videoEl);
    const dpr = window.devicePixelRatio;
    const { canvasW, canvasH, dpr: safeDpr } = computeCanvasBackingStoreSize(cssW, cssH, dpr);

    this.canvasEl.style.width = formatCssPx(cssW);
    this.canvasEl.style.height = formatCssPx(cssH);
    this.canvasEl.width = canvasW;
    this.canvasEl.height = canvasH;

    const nextMetrics =
      this.videoEl.videoWidth > 0 && this.videoEl.videoHeight > 0
        ? {
            videoW: this.videoEl.videoWidth,
            videoH: this.videoEl.videoHeight,
            canvasCssW: cssW,
            canvasCssH: cssH,
            canvasW,
            canvasH,
            dpr: safeDpr,
            mirrorX: this.mirrorX,
          }
        : null;

    if (areMetricsEqual(this.metrics, nextMetrics)) {
      return;
    }

    this.metrics = nextMetrics;
    for (const cb of this.listeners) {
      cb(this.metrics);
    }
  }
}
