import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureVideoReady } from '../../src/engine/ensureVideoReady';

type MockVideo = HTMLVideoElement & {
  readyState: number;
  videoWidth: number;
  videoHeight: number;
  play: () => Promise<void>;
};

function createVideo(overrides?: Partial<MockVideo>): MockVideo {
  const base: MockVideo = {
    readyState: 0,
    videoWidth: 0,
    videoHeight: 0,
    play: vi.fn(async () => undefined),
  } as unknown as MockVideo;

  return { ...base, ...overrides };
}

describe('ensureVideoReady', () => {
  const originalRaf = globalThis.requestAnimationFrame;
  const originalPerformance = globalThis.performance;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'performance', {
      value: { now: vi.fn(() => 0) },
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
    Object.defineProperty(globalThis, 'performance', {
      value: originalPerformance,
      configurable: true,
      writable: true,
    });
  });

  it('resolves immediately when frame data is already ready', async () => {
    const rafSpy = vi.fn();
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      value: rafSpy,
      configurable: true,
      writable: true,
    });

    const video = createVideo({ readyState: 2, videoWidth: 640, videoHeight: 480 });

    await expect(ensureVideoReady(video)).resolves.toBeUndefined();
    expect(rafSpy).not.toHaveBeenCalled();
  });

  it('resolves after polling when video becomes ready on a later RAF tick', async () => {
    let tick = 0;
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      value: vi.fn((cb: FrameRequestCallback) => {
        tick += 1;
        if (tick === 2) {
          video.readyState = 2;
          video.videoWidth = 640;
          video.videoHeight = 480;
        }
        cb(0);
        return tick;
      }),
      configurable: true,
      writable: true,
    });

    const video = createVideo({ readyState: 1, videoWidth: 0, videoHeight: 0 });

    await expect(ensureVideoReady(video)).resolves.toBeUndefined();
    expect(tick).toBeGreaterThanOrEqual(2);
  });

  it('rejects after timeout when video never becomes ready', async () => {
    let nowMs = 0;
    Object.defineProperty(globalThis, 'performance', {
      value: { now: vi.fn(() => nowMs) },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      value: vi.fn((cb: FrameRequestCallback) => {
        nowMs += 20;
        cb(0);
        return nowMs;
      }),
      configurable: true,
      writable: true,
    });

    const video = createVideo({ readyState: 1, videoWidth: 0, videoHeight: 0 });

    await expect(ensureVideoReady(video, 50)).rejects.toThrow('Timed out waiting for video to become ready');
  });

  it('resolves when width becomes nonzero after readyState is already sufficient', async () => {
    let tick = 0;
    const video = createVideo({ readyState: 2, videoWidth: 0, videoHeight: 0 });

    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      value: vi.fn((cb: FrameRequestCallback) => {
        tick += 1;
        if (tick === 1) {
          video.videoWidth = 640;
          video.videoHeight = 480;
        }
        cb(0);
        return tick;
      }),
      configurable: true,
      writable: true,
    });

    await expect(ensureVideoReady(video)).resolves.toBeUndefined();
    expect(tick).toBe(1);
  });
});
