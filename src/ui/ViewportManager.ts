import { getVideoCssSize, syncCanvasSize } from './viewportDom';
import {
  areMetricsEqual,
  computeCanvasBackingStoreSize,
  computeViewportMetrics,
  type ViewportMetrics,
} from './viewportMetrics';

export type ViewportManagerArgs = {
  videoEl: HTMLVideoElement;
  canvasEl: HTMLCanvasElement;
  mirrorX?: boolean;
};

export type { CanvasBackingStoreSize, ViewportMetrics } from './viewportMetrics';
export { computeCanvasBackingStoreSize } from './viewportMetrics';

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
    const computed = computeViewportMetrics({
      videoW: this.videoEl.videoWidth,
      videoH: this.videoEl.videoHeight,
      canvasCssW: cssW,
      canvasCssH: cssH,
      dpr,
      mirrorX: this.mirrorX,
    });

    const { canvasW, canvasH } = computeCanvasBackingStoreSize(cssW, cssH, dpr);

    syncCanvasSize(this.canvasEl, cssW, cssH, canvasW, canvasH);

    const nextMetrics = computed;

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
