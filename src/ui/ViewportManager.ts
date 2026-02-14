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

function syncCanvasSize(
  canvasEl: HTMLCanvasElement,
  cssW: number,
  cssH: number,
  canvasW: number,
  canvasH: number,
): void {
  const cssWidth = formatCssPx(cssW);
  const cssHeight = formatCssPx(cssH);

  if (canvasEl.style.width !== cssWidth) {
    canvasEl.style.width = cssWidth;
  }

  if (canvasEl.style.height !== cssHeight) {
    canvasEl.style.height = cssHeight;
  }

  // Avoid unnecessary backing-store resets because assigning width/height clears bitmap.
  if (canvasEl.width !== canvasW) {
    canvasEl.width = canvasW;
  }

  if (canvasEl.height !== canvasH) {
    canvasEl.height = canvasH;
  }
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

  private readonly handleVideoReadinessEvent = (): void => {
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
    for (const eventName of VIDEO_READINESS_EVENTS) {
      this.videoEl.addEventListener(eventName, this.handleVideoReadinessEvent);
    }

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
    for (const eventName of VIDEO_READINESS_EVENTS) {
      this.videoEl.removeEventListener(eventName, this.handleVideoReadinessEvent);
    }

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

  refresh(): void {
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

    syncCanvasSize(this.canvasEl, cssW, cssH, canvasW, canvasH);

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

const VIDEO_READINESS_EVENTS = [
  'loadedmetadata',
  'loadeddata',
  'canplay',
  'playing',
  'resize',
] as const;
