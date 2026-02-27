import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InferenceSnapshot } from '../../src/contracts';
import type { EngineCallbacks, EngineConfig } from '../../src/engine/types';
import type { PreWarmHandle, PreWarmResult } from '../../src/engine/preWarm';

const mocks = vi.hoisted(() => {
  const faceLoadMock = vi.fn();
  const faceDetectMock = vi.fn();
  const faceDisposeMock = vi.fn();
  const handLoadMock = vi.fn();
  const handDetectMock = vi.fn();
  const handDisposeMock = vi.fn();

  const cameraStartMock = vi.fn();
  const cameraStopMock = vi.fn();

  const binderAttachMock = vi.fn();
  const binderClearMock = vi.fn();
  const binderDetachMock = vi.fn();

  const viewportStartMock = vi.fn();
  const viewportDisposeMock = vi.fn();
  const viewportStopMock = vi.fn();
  const viewportGetMetricsMock = vi.fn();

  const ensureVideoReadyMock = vi.fn();
  const createInferenceControllerMock = vi.fn();

  const faceInstances: Array<{ load: ReturnType<typeof vi.fn>; detect: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }> = [];
  const handInstances: Array<{ load: ReturnType<typeof vi.fn>; detect: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }> = [];
  const cameraInstances: Array<{
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    getState: ReturnType<typeof vi.fn>;
    getStream: ReturnType<typeof vi.fn>;
    onStateChange: ReturnType<typeof vi.fn>;
  }> = [];
  const binderInstances: Array<{ attach: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn>; detach: ReturnType<typeof vi.fn> }> = [];
  const viewportInstances: Array<{
    start: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    getMetrics: ReturnType<typeof vi.fn>;
  }> = [];

  return {
    faceLoadMock,
    faceDetectMock,
    faceDisposeMock,
    handLoadMock,
    handDetectMock,
    handDisposeMock,
    cameraStartMock,
    cameraStopMock,
    binderAttachMock,
    binderClearMock,
    binderDetachMock,
    viewportStartMock,
    viewportDisposeMock,
    viewportStopMock,
    viewportGetMetricsMock,
    ensureVideoReadyMock,
    createInferenceControllerMock,
    faceInstances,
    handInstances,
    cameraInstances,
    binderInstances,
    viewportInstances,
  };
});

vi.mock('../../src/ml/TfjsFaceDetector', () => ({
  TfjsFaceDetector: vi.fn().mockImplementation(() => {
    const instance = {
      load: mocks.faceLoadMock,
      detect: mocks.faceDetectMock,
      dispose: mocks.faceDisposeMock,
    };
    mocks.faceInstances.push(instance);
    return instance;
  }),
}));

vi.mock('../../src/ml/TfjsHandDetector', () => ({
  TfjsHandDetector: vi.fn().mockImplementation(() => {
    const instance = {
      load: mocks.handLoadMock,
      detect: mocks.handDetectMock,
      dispose: mocks.handDisposeMock,
    };
    mocks.handInstances.push(instance);
    return instance;
  }),
}));

vi.mock('../../src/services/cameraService', () => ({
  CameraService: vi.fn().mockImplementation(() => {
    const instance = {
      start: mocks.cameraStartMock,
      stop: mocks.cameraStopMock,
      getState: vi.fn(() => 'streaming'),
      getStream: vi.fn(() => ({ id: 'stream' })),
      onStateChange: vi.fn(() => () => undefined),
    };
    mocks.cameraInstances.push(instance);
    return instance;
  }),
}));

vi.mock('../../src/services/videoPreviewBinder', () => ({
  VideoPreviewBinder: vi.fn().mockImplementation(() => {
    const instance = {
      attach: mocks.binderAttachMock,
      clear: mocks.binderClearMock,
      detach: mocks.binderDetachMock,
    };
    mocks.binderInstances.push(instance);
    return instance;
  }),
}));

vi.mock('../../src/ui/ViewportManager', () => ({
  ViewportManager: vi.fn().mockImplementation(() => {
    const instance = {
      start: mocks.viewportStartMock,
      dispose: mocks.viewportDisposeMock,
      stop: mocks.viewportStopMock,
      getMetrics: mocks.viewportGetMetricsMock,
    };
    mocks.viewportInstances.push(instance);
    return instance;
  }),
}));

vi.mock('../../src/engine/ensureVideoReady', () => ({
  ensureVideoReady: mocks.ensureVideoReadyMock,
}));

vi.mock('../../src/runtime/InferenceController', () => ({
  createInferenceController: mocks.createInferenceControllerMock,
}));

import { createDetectionEngine } from '../../src/engine/createDetectionEngine';

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolveFn: (value: T | PromiseLike<T>) => void = () => undefined;
  let rejectFn: (reason?: unknown) => void = () => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });

  return {
    promise,
    resolve: resolveFn,
    reject: rejectFn,
  };
}

type RafCallback = (time: number) => void;

function createConfig(overrides?: Partial<EngineConfig>): EngineConfig {
  return {
    camera: {
      facingMode: 'user',
      width: 640,
      height: 480,
      frameRate: 24,
      audio: false,
    },
    warmUp: false,
    hand: true,
    ...overrides,
  };
}

function createVideo(): HTMLVideoElement {
  return {
    videoWidth: 640,
    videoHeight: 480,
    play: vi.fn(async () => undefined),
  } as unknown as HTMLVideoElement;
}

function createCallbacks(): EngineCallbacks & {
  onFrame: ReturnType<typeof vi.fn>;
  onModelStatusChange: ReturnType<typeof vi.fn>;
  onVideoReady: ReturnType<typeof vi.fn>;
  onError: ReturnType<typeof vi.fn>;
} {
  return {
    onFrame: vi.fn(),
    onModelStatusChange: vi.fn(),
    onVideoReady: vi.fn(),
    onError: vi.fn(),
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('createDetectionEngine', () => {
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancelRaf = globalThis.cancelAnimationFrame;
  const originalDocument = globalThis.document;
  const originalPerformance = globalThis.performance;

  let rafQueue: RafCallback[] = [];

  const runNextFrame = async (): Promise<void> => {
    const cb = rafQueue.shift();
    if (!cb) {
      return;
    }

    cb(0);
    await flushMicrotasks();
  };

  beforeEach(() => {
    rafQueue = [];

    mocks.faceLoadMock.mockReset().mockResolvedValue(undefined);
    mocks.faceDetectMock.mockReset().mockResolvedValue({
      present: true,
      faces: [{ bbox: { x: 1, y: 2, w: 3, h: 4 }, score: 0.9 }],
    });
    mocks.faceDisposeMock.mockReset();

    mocks.handLoadMock.mockReset().mockResolvedValue(undefined);
    mocks.handDetectMock.mockReset().mockResolvedValue({
      hands: [{ keypoints: [{ x: 8, y: 9 }] }],
    });
    mocks.handDisposeMock.mockReset();

    mocks.cameraStartMock.mockReset().mockResolvedValue({ id: 'stream' });
    mocks.cameraStopMock.mockReset();

    mocks.binderAttachMock.mockReset();
    mocks.binderClearMock.mockReset();
    mocks.binderDetachMock.mockReset();

    mocks.viewportStartMock.mockReset();
    mocks.viewportDisposeMock.mockReset();
    mocks.viewportStopMock.mockReset();
    mocks.viewportGetMetricsMock.mockReset().mockReturnValue({
      videoW: 640,
      videoH: 480,
      canvasCssW: 640,
      canvasCssH: 480,
      canvasW: 640,
      canvasH: 480,
      dpr: 1,
      mirrorX: false,
    });

    mocks.ensureVideoReadyMock.mockReset().mockResolvedValue(undefined);

    mocks.faceInstances.length = 0;
    mocks.handInstances.length = 0;
    mocks.cameraInstances.length = 0;
    mocks.binderInstances.length = 0;
    mocks.viewportInstances.length = 0;

    const latest: InferenceSnapshot = { errors: [] };
    mocks.createInferenceControllerMock.mockReset().mockImplementation((deps) => {
      return {
        tick: vi.fn(async (nowMs: number, frame: HTMLVideoElement) => {
          const face = await deps.faceDetector.detect(frame);
          const hand = await deps.handDetector.detect(frame);
          latest.face = {
            present: face.present,
            faces: face.faces,
            ranAtMs: nowMs,
            latencyMs: 0,
          };
          latest.hand = {
            hands: hand.hands,
            ranAtMs: nowMs,
            latencyMs: 0,
          };
        }),
        getLatest: vi.fn(() => latest),
        dispose: vi.fn(),
      };
    });

    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      value: vi.fn((cb: RafCallback) => {
        rafQueue.push(cb);
        return rafQueue.length;
      }),
      configurable: true,
      writable: true,
    });

    Object.defineProperty(globalThis, 'cancelAnimationFrame', {
      value: vi.fn(),
      configurable: true,
      writable: true,
    });

    Object.defineProperty(globalThis, 'document', {
      value: {
        createElement: vi.fn(() => ({ width: 0, height: 0, style: { width: '', height: '' } })),
      },
      configurable: true,
      writable: true,
    });

    Object.defineProperty(globalThis, 'performance', {
      value: { now: vi.fn(() => 1000) },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      value: originalRaf,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'cancelAnimationFrame', {
      value: originalCancelRaf,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: originalDocument,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'performance', {
      value: originalPerformance,
      configurable: true,
      writable: true,
    });
  });

  it('start loads face model before starting loop', async () => {
    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig(), callbacks);

    await engine.start(createVideo());

    expect(mocks.faceLoadMock).toHaveBeenCalledTimes(1);
    expect(callbacks.onModelStatusChange).toHaveBeenCalledWith(expect.objectContaining({ face: 'ready' }));
    expect(globalThis.requestAnimationFrame).toHaveBeenCalled();
  });

  it('start calls ensureVideoReady before loading models', async () => {
    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig(), callbacks);

    await engine.start(createVideo());

    const ensureOrder = mocks.ensureVideoReadyMock.mock.invocationCallOrder[0];
    const loadOrder = mocks.faceLoadMock.mock.invocationCallOrder[0];
    expect(ensureOrder).toBeLessThan(loadOrder);
  });

  it('warm-up runs throwaway detect when config.warmUp is true', async () => {
    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig({ warmUp: true }), callbacks);

    await engine.start(createVideo());

    expect(mocks.faceDetectMock).toHaveBeenCalledTimes(1);
  });

  it('warm-up skipped when config.warmUp is false', async () => {
    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig({ warmUp: false }), callbacks);

    await engine.start(createVideo());

    expect(mocks.faceDetectMock).not.toHaveBeenCalled();
  });

  it('hand model loads in background, does not block first frame', async () => {
    const handLoad = deferred<void>();
    mocks.handLoadMock.mockReturnValue(handLoad.promise);

    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig({ hand: true }), callbacks);

    await engine.start(createVideo());
    await runNextFrame();

    expect(callbacks.onFrame).toHaveBeenCalledTimes(1);
    const firstFrame = callbacks.onFrame.mock.calls[0][0];
    expect(firstFrame.hands).toBeNull();
  });

  it('hand model hot-swapped after background load', async () => {
    const handLoad = deferred<void>();
    mocks.handLoadMock.mockReturnValue(handLoad.promise);

    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig({ hand: true }), callbacks);

    await engine.start(createVideo());
    await runNextFrame();
    handLoad.resolve(undefined);
    await flushMicrotasks();
    await runNextFrame();

    expect(callbacks.onModelStatusChange).toHaveBeenCalledWith(expect.objectContaining({ hand: 'ready' }));
    const secondFrame = callbacks.onFrame.mock.calls[1][0];
    expect(secondFrame.hands).toEqual([{ keypoints: [{ x: 8, y: 9 }] }]);
  });

  it('hand model failure degrades gracefully', async () => {
    const handLoad = deferred<void>();
    mocks.handLoadMock.mockReturnValue(handLoad.promise);

    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig({ hand: true }), callbacks);

    await engine.start(createVideo());
    await runNextFrame();
    handLoad.reject(new Error('hand load failed'));
    await flushMicrotasks();
    await runNextFrame();

    expect(callbacks.onModelStatusChange).toHaveBeenCalledWith(expect.objectContaining({ hand: 'error' }));
    const laterFrame = callbacks.onFrame.mock.calls[1][0];
    expect(laterFrame.hands).toBeNull();
  });

  it('stop() halts the RAF loop', async () => {
    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig(), callbacks);

    await engine.start(createVideo());
    await runNextFrame();
    engine.stop();
    await runNextFrame();

    expect(callbacks.onFrame).toHaveBeenCalledTimes(1);
  });

  it('dispose() cleans up all resources', async () => {
    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig(), callbacks);

    await engine.start(createVideo());
    engine.dispose();

    expect(mocks.cameraStopMock).toHaveBeenCalledTimes(1);
    expect(mocks.binderClearMock).toHaveBeenCalledTimes(1);
    expect(mocks.viewportDisposeMock).toHaveBeenCalledTimes(1);
  });

  it('face model load failure calls onError and does not start loop', async () => {
    mocks.faceLoadMock.mockRejectedValue(new Error('face load failed'));

    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig(), callbacks);

    await engine.start(createVideo());

    expect(callbacks.onError).toHaveBeenCalledTimes(1);
    expect(callbacks.onFrame).not.toHaveBeenCalled();
    expect(globalThis.requestAnimationFrame).not.toHaveBeenCalled();
  });

  it('onFrame receives valid FrameResult with metrics when available', async () => {
    mocks.viewportGetMetricsMock.mockReturnValue({
      videoW: 640,
      videoH: 480,
      canvasCssW: 640,
      canvasCssH: 480,
      canvasW: 640,
      canvasH: 480,
      dpr: 1,
      mirrorX: false,
    });

    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig(), callbacks);

    await engine.start(createVideo());
    await runNextFrame();

    const result = callbacks.onFrame.mock.calls[0][0];
    expect(result.metrics).toEqual(expect.objectContaining({ videoW: 640, videoH: 480 }));
    expect(Array.isArray(result.faces)).toBe(true);
    expect(typeof result.tickIndex).toBe('number');
    expect(typeof result.timestamp).toBe('number');
  });

  it('onFrame receives null metrics when ViewportManager not ready', async () => {
    mocks.viewportGetMetricsMock.mockReturnValue(null);

    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig(), callbacks);

    await engine.start(createVideo());
    await runNextFrame();

    const result = callbacks.onFrame.mock.calls[0][0];
    expect(result.metrics).toBeNull();
    expect(callbacks.onFrame).toHaveBeenCalledTimes(1);
  });

  it('accepts pre-warmed face detector and skips load', async () => {
    const faceCtorCountBefore = mocks.faceInstances.length;
    const preWarmDetectMock = vi.fn().mockResolvedValue({
      present: true,
      faces: [{ bbox: { x: 10, y: 20, w: 30, h: 40 }, score: 0.95 }],
    });
    const preWarmHandle: PreWarmHandle = {
      result: Promise.resolve({
        faceDetector: { detect: preWarmDetectMock },
        shadersCompiled: true,
      } as PreWarmResult),
      status: () => ({ phase: 'ready', error: null }),
    };

    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig({ preWarm: preWarmHandle }), callbacks);

    await engine.start(createVideo());
    await runNextFrame();

    expect(mocks.faceInstances.length).toBe(faceCtorCountBefore);
    expect(mocks.faceLoadMock).not.toHaveBeenCalled();
    expect(preWarmDetectMock).toHaveBeenCalledTimes(1);
  });

  it('awaits pre-warm result in parallel with ensureVideoReady', async () => {
    const ensureReadyDeferred = deferred<void>();
    const preWarmDeferred = deferred<PreWarmResult>();
    mocks.ensureVideoReadyMock.mockReturnValue(ensureReadyDeferred.promise);

    let preWarmResultAccessed = false;
    const preWarmHandle = {
      get result() {
        preWarmResultAccessed = true;
        return preWarmDeferred.promise;
      },
      status: () => ({ phase: 'loading-model' as const, error: null }),
    } as unknown as PreWarmHandle;

    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig({ preWarm: preWarmHandle }), callbacks);
    const startPromise = engine.start(createVideo());

    await flushMicrotasks();
    expect(mocks.ensureVideoReadyMock).toHaveBeenCalledTimes(1);
    expect(preWarmResultAccessed).toBe(true);

    let settled = false;
    void startPromise.then(() => {
      settled = true;
    });

    ensureReadyDeferred.resolve(undefined);
    await flushMicrotasks();
    expect(settled).toBe(false);

    preWarmDeferred.resolve({
      faceDetector: { detect: vi.fn().mockResolvedValue({ present: false, faces: [] }) },
      shadersCompiled: true,
    });
    await startPromise;
    expect(settled).toBe(true);
  });

  it('falls back to normal load when preWarm not provided', async () => {
    const callbacks = createCallbacks();
    const engine = createDetectionEngine(createConfig({ preWarm: undefined }), callbacks);

    await engine.start(createVideo());

    expect(mocks.faceInstances).toHaveLength(1);
    expect(mocks.faceLoadMock).toHaveBeenCalledTimes(1);
  });
});
