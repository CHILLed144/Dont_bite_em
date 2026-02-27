import { describe, expect, it, vi } from 'vitest';
import type { HandDetectionResult } from '../../src/contracts';
import type { HandDetector, VideoFrameSource } from '../../src/runtime/InferenceController';
import { FallbackHandDetector, NoopHandDetector, SwitchableHandDetector } from '../../src/engine/SwitchableDetector';

function createFrame(): VideoFrameSource {
  return {
    nodeName: 'VIDEO',
    videoWidth: 640,
    videoHeight: 480,
  } as unknown as VideoFrameSource;
}

function detectorWith(result: HandDetectionResult, onDetect?: () => void): HandDetector {
  return {
    async detect(_frame: VideoFrameSource): Promise<HandDetectionResult> {
      onDetect?.();
      return result;
    },
  };
}

describe('Switchable detectors', () => {
  it('NoopHandDetector.detect() returns []', async () => {
    const detector = new NoopHandDetector();

    await expect(detector.detect(createFrame())).resolves.toEqual({ hands: [] });
  });

  it('SwitchableHandDetector delegates to initial inner detector', async () => {
    const onDetect = vi.fn();
    const detector = new SwitchableHandDetector(detectorWith({ hands: [{ keypoints: [{ x: 1, y: 2 }] }] }, onDetect));

    await detector.detect(createFrame());

    expect(onDetect).toHaveBeenCalledTimes(1);
  });

  it('after swap(), SwitchableHandDetector delegates to new detector', async () => {
    const firstDetect = vi.fn();
    const secondDetect = vi.fn();
    const detector = new SwitchableHandDetector(detectorWith({ hands: [] }, firstDetect));

    await detector.detect(createFrame());
    detector.swap(detectorWith({ hands: [] }, secondDetect));
    await detector.detect(createFrame());

    expect(firstDetect).toHaveBeenCalledTimes(1);
    expect(secondDetect).toHaveBeenCalledTimes(1);
  });

  it('FallbackHandDetector uses primary when it succeeds', async () => {
    const primaryDetect = vi.fn();
    const secondaryDetect = vi.fn();
    const detector = new FallbackHandDetector(
      detectorWith({ hands: [{ keypoints: [{ x: 3, y: 4 }] }] }, primaryDetect),
      detectorWith({ hands: [] }, secondaryDetect),
    );

    const result = await detector.detect(createFrame());

    expect(result).toEqual({ hands: [{ keypoints: [{ x: 3, y: 4 }] }] });
    expect(primaryDetect).toHaveBeenCalledTimes(1);
    expect(secondaryDetect).not.toHaveBeenCalled();
  });

  it('FallbackHandDetector falls back to secondary when primary throws', async () => {
    const secondaryDetect = vi.fn();
    const primary: HandDetector = {
      async detect(_frame: VideoFrameSource): Promise<HandDetectionResult> {
        throw new Error('primary failed');
      },
    };
    const detector = new FallbackHandDetector(primary, detectorWith({ hands: [] }, secondaryDetect));

    const result = await detector.detect(createFrame());

    expect(result).toEqual({ hands: [] });
    expect(secondaryDetect).toHaveBeenCalledTimes(1);
  });
});
