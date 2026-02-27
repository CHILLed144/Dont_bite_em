import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FaceDetectionResult } from '../../src/contracts';
import { startPreWarm } from '../../src/engine/preWarm';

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

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

const mocks = vi.hoisted(() => {
  const faceLoadMock = vi.fn();
  const faceDetectMock = vi.fn();
  const faceDisposeMock = vi.fn();
  const faceCtorMock = vi.fn();
  const instances: Array<{
    load: ReturnType<typeof vi.fn>;
    detect: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }> = [];

  return {
    faceLoadMock,
    faceDetectMock,
    faceDisposeMock,
    faceCtorMock,
    instances,
  };
});

vi.mock('../../src/ml/TfjsFaceDetector', () => ({
  TfjsFaceDetector: vi.fn().mockImplementation((...args: unknown[]) => {
    mocks.faceCtorMock(...args);
    const instance = {
      load: mocks.faceLoadMock,
      detect: mocks.faceDetectMock,
      dispose: mocks.faceDisposeMock,
    };
    mocks.instances.push(instance);
    return instance;
  }),
}));

describe('startPreWarm', () => {
  const originalDocument = globalThis.document;

  beforeEach(() => {
    mocks.faceLoadMock.mockReset().mockResolvedValue(undefined);
    mocks.faceDetectMock.mockReset().mockResolvedValue({ present: false, faces: [] } as FaceDetectionResult);
    mocks.faceDisposeMock.mockReset();
    mocks.faceCtorMock.mockReset();
    mocks.instances.length = 0;

    Object.defineProperty(globalThis, 'document', {
      value: {
        createElement: vi.fn(() => {
          return {
            width: 0,
            height: 0,
            getContext: vi.fn(() => {
              return {
                fillStyle: '',
                fillRect: vi.fn(),
              };
            }),
          };
        }),
      },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'document', {
      value: originalDocument,
      configurable: true,
      writable: true,
    });
  });

  it('status starts as loading-model', () => {
    const handle = startPreWarm();
    expect(handle.status().phase).toBe('loading-model');
  });

  it('result resolves with faceDetector and shadersCompiled', async () => {
    const handle = startPreWarm();
    const result = await handle.result;

    expect(result.faceDetector).toBeDefined();
    expect(result.shadersCompiled).toBe(true);
  });

  it('status is ready after result resolves', async () => {
    const handle = startPreWarm();
    await handle.result;

    expect(handle.status().phase).toBe('ready');
  });

  it('status transitions through loading-model → compiling-shaders → ready', async () => {
    const loadDeferred = deferred<void>();
    const detectDeferred = deferred<FaceDetectionResult>();
    mocks.faceLoadMock.mockReturnValue(loadDeferred.promise);
    mocks.faceDetectMock.mockReturnValue(detectDeferred.promise);

    const handle = startPreWarm();
    expect(handle.status().phase).toBe('loading-model');

    loadDeferred.resolve(undefined);
    await flushMicrotasks();
    expect(handle.status().phase).toBe('compiling-shaders');

    detectDeferred.resolve({ present: false, faces: [] });
    await flushMicrotasks();
    expect(handle.status().phase).toBe('ready');
  });

  it('model load failure sets phase to error', async () => {
    mocks.faceLoadMock.mockRejectedValue(new Error('network'));
    const handle = startPreWarm();

    await expect(handle.result).rejects.toThrow('network');
    expect(handle.status().phase).toBe('error');
    expect(handle.status().error?.message).toBe('network');
  });

  it('dummy detect failure still results in ready with shadersCompiled false', async () => {
    mocks.faceLoadMock.mockResolvedValue(undefined);
    mocks.faceDetectMock.mockRejectedValue(new Error('detect failed'));

    const handle = startPreWarm();
    const result = await handle.result;

    expect(result.shadersCompiled).toBe(false);
    expect(handle.status().phase).toBe('ready');
    expect(result.faceDetector).toBeDefined();
  });

  it('dummy canvas uses 640x480 dimensions', async () => {
    let createdCanvas: { width: number; height: number; getContext: ReturnType<typeof vi.fn> } | null = null;
    const createElementSpy = vi.spyOn(document, 'createElement').mockImplementation(() => {
      createdCanvas = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => {
          return {
            fillStyle: '',
            fillRect: vi.fn(),
          };
        }),
      };
      return createdCanvas as unknown as HTMLCanvasElement;
    });

    const handle = startPreWarm();
    await handle.result;

    expect(createElementSpy).toHaveBeenCalledWith('canvas');
    expect(createdCanvas?.width).toBe(640);
    expect(createdCanvas?.height).toBe(480);
  });

  it('detect is called with the dummy canvas', async () => {
    let createdCanvas: object | null = null;
    vi.spyOn(document, 'createElement').mockImplementation(() => {
      createdCanvas = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => {
          return {
            fillStyle: '',
            fillRect: vi.fn(),
          };
        }),
      };
      return createdCanvas as HTMLCanvasElement;
    });

    const handle = startPreWarm();
    await handle.result;

    expect(mocks.faceDetectMock).toHaveBeenCalledTimes(1);
    expect(mocks.faceDetectMock).toHaveBeenCalledWith(createdCanvas);
  });

  it('multiple calls create independent handles', async () => {
    const h1 = startPreWarm();
    const h2 = startPreWarm();

    const [r1, r2] = await Promise.all([h1.result, h2.result]);

    expect(mocks.faceLoadMock).toHaveBeenCalledTimes(2);
    expect(r1.faceDetector).not.toBe(r2.faceDetector);
    expect(h1.status()).not.toBe(h2.status());
  });
});
