import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ViewportManager,
  computeCanvasBackingStoreSize,
} from '../src/ui/ViewportManager';

type RectLike = { width: number; height: number };

type MockVideo = HTMLVideoElement & {
  videoWidth: number;
  videoHeight: number;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  getBoundingClientRect: ReturnType<typeof vi.fn>;
};

type MockCanvas = HTMLCanvasElement & {
  width: number;
  height: number;
  style: { width: string; height: string };
};

function createMockVideo(rect: RectLike, videoWidth = 0, videoHeight = 0): MockVideo {
  return {
    videoWidth,
    videoHeight,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getBoundingClientRect: vi.fn(() => rect),
  } as unknown as MockVideo;
}

function createMockCanvas(): MockCanvas {
  return {
    width: 0,
    height: 0,
    style: { width: '', height: '' },
  } as unknown as MockCanvas;
}

describe('computeCanvasBackingStoreSize', () => {
  it('computes backing store using nearest-integer rounding', () => {
    const a = computeCanvasBackingStoreSize(640, 360, 1);
    expect(a.canvasW).toBe(640);
    expect(a.canvasH).toBe(360);

    const b = computeCanvasBackingStoreSize(300.4, 200.4, 1.5);
    expect(b.canvasW).toBe(Math.round(300.4 * 1.5));
    expect(b.canvasH).toBe(Math.round(200.4 * 1.5));
  });

  it('falls back to dpr=1 when dpr is invalid', () => {
    const m = computeCanvasBackingStoreSize(500, 250, 0);
    expect(m.dpr).toBe(1);
    expect(m.canvasW).toBe(500);
    expect(m.canvasH).toBe(250);
  });
});

describe('ViewportManager', () => {
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalWindow = globalThis.window;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'ResizeObserver', {
      value: originalResizeObserver,
      configurable: true,
      writable: true,
    });

    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  });

  it('returns null metrics until video metadata is available, then produces synced metrics', () => {
    const listeners = new Map<string, EventListener>();
    const video = createMockVideo({ width: 320, height: 180 }, 0, 0);
    video.addEventListener.mockImplementation((event: string, cb: EventListener) => {
      listeners.set(event, cb);
    });

    const canvas = createMockCanvas();

    Object.defineProperty(globalThis, 'window', {
      value: {
        devicePixelRatio: 2,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
      writable: true,
    });

    Object.defineProperty(globalThis, 'ResizeObserver', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    const manager = new ViewportManager({ videoEl: video, canvasEl: canvas });
    expect(manager.getMetrics()).toBeNull();

    manager.start();
    expect(manager.getMetrics()).toBeNull();

    video.videoWidth = 640;
    video.videoHeight = 480;
    const loadedMetadata = listeners.get('loadedmetadata');
    expect(loadedMetadata).toBeDefined();
    loadedMetadata?.(new Event('loadedmetadata'));

    const metrics = manager.getMetrics();
    expect(metrics).not.toBeNull();
    expect(metrics?.videoW).toBe(640);
    expect(metrics?.videoH).toBe(480);
    expect(metrics?.canvasCssW).toBe(320);
    expect(metrics?.canvasCssH).toBe(180);
    expect(metrics?.dpr).toBe(2);
    expect(metrics?.canvasW).toBe(640);
    expect(metrics?.canvasH).toBe(360);

    expect(canvas.style.width).toBe('320px');
    expect(canvas.style.height).toBe('180px');
    expect(canvas.width).toBe(640);
    expect(canvas.height).toBe(360);
  });

  it('start/stop are idempotent and use ResizeObserver when available', () => {
    const video = createMockVideo({ width: 200, height: 100 }, 640, 480);
    const canvas = createMockCanvas();

    const observe = vi.fn();
    const disconnect = vi.fn();
    const roCtor = vi.fn((cb: ResizeObserverCallback) => {
      void cb;
      return { observe, disconnect };
    });

    Object.defineProperty(globalThis, 'ResizeObserver', {
      value: roCtor,
      configurable: true,
      writable: true,
    });

    Object.defineProperty(globalThis, 'window', {
      value: {
        devicePixelRatio: 1,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
      writable: true,
    });

    const manager = new ViewportManager({ videoEl: video, canvasEl: canvas });

    manager.start();
    manager.start();

    expect(video.addEventListener).toHaveBeenCalledTimes(1);
    expect(roCtor).toHaveBeenCalledTimes(1);
    expect(observe).toHaveBeenCalledTimes(1);
    expect((window.addEventListener as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();

    manager.stop();
    manager.stop();

    expect(video.removeEventListener).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('falls back to window resize listener without ResizeObserver and setMirrorX triggers onChange', () => {
    const video = createMockVideo({ width: 300, height: 150 }, 640, 480);
    const canvas = createMockCanvas();

    const addWindowListener = vi.fn();
    const removeWindowListener = vi.fn();

    Object.defineProperty(globalThis, 'ResizeObserver', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    Object.defineProperty(globalThis, 'window', {
      value: {
        devicePixelRatio: 1,
        addEventListener: addWindowListener,
        removeEventListener: removeWindowListener,
      },
      configurable: true,
      writable: true,
    });

    const manager = new ViewportManager({ videoEl: video, canvasEl: canvas, mirrorX: false });
    const onChange = vi.fn();
    const unsubscribe = manager.onChange(onChange);

    manager.start();

    expect(addWindowListener).toHaveBeenCalledTimes(1);
    expect(addWindowListener).toHaveBeenCalledWith('resize', expect.any(Function));

    onChange.mockClear();
    manager.setMirrorX(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(manager.getMetrics()?.mirrorX).toBe(true);

    unsubscribe();
    manager.setMirrorX(false);
    expect(onChange).toHaveBeenCalledTimes(1);

    manager.stop();
    expect(removeWindowListener).toHaveBeenCalledTimes(1);
    expect(removeWindowListener).toHaveBeenCalledWith('resize', expect.any(Function));
  });
});
