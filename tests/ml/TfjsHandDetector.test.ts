import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createDetectorMock } = vi.hoisted(() => ({
  createDetectorMock: vi.fn(),
}));

vi.mock('@tensorflow-models/hand-pose-detection', async () => {
  const actual = await vi.importActual<typeof import('@tensorflow-models/hand-pose-detection')>(
    '@tensorflow-models/hand-pose-detection',
  );

  return {
    ...actual,
    createDetector: createDetectorMock,
  };
});

import { SupportedModels } from '@tensorflow-models/hand-pose-detection';
import { TfjsHandDetector } from '../../src/ml/TfjsHandDetector';

function createVideoFrame(args?: { videoWidth?: number; videoHeight?: number }): unknown {
  return {
    nodeName: 'VIDEO',
    videoWidth: args?.videoWidth ?? 640,
    videoHeight: args?.videoHeight ?? 480,
  };
}

describe('TfjsHandDetector', () => {
  beforeEach(() => {
    createDetectorMock.mockReset();
  });

  it('load initializes the model once and is idempotent', async () => {
    const estimateHands = vi.fn().mockResolvedValue([]);
    const dispose = vi.fn();
    createDetectorMock.mockResolvedValue({ estimateHands, dispose });

    const detector = new TfjsHandDetector();

    await detector.load();
    await detector.load();

    expect(createDetectorMock).toHaveBeenCalledTimes(1);
    expect(createDetectorMock).toHaveBeenCalledWith(
      SupportedModels.MediaPipeHands,
      expect.objectContaining({ runtime: 'tfjs', maxHands: 2, modelType: 'full' }),
    );
  });

  it('detect rejects invalid frame input type', async () => {
    const detector = new TfjsHandDetector();

    await expect(detector.detect({} as never)).rejects.toThrow(
      'expects an HTMLVideoElement-compatible video frame',
    );
  });

  it('detect returns empty result when video dimensions are 0 and does not call model', async () => {
    const estimateHands = vi.fn().mockResolvedValue([]);
    const dispose = vi.fn();
    createDetectorMock.mockResolvedValue({ estimateHands, dispose });

    const detector = new TfjsHandDetector();
    const result = await detector.detect(createVideoFrame({ videoWidth: 0, videoHeight: 0 }) as never);

    expect(result).toEqual({ hands: [] });
    expect(createDetectorMock).not.toHaveBeenCalled();
    expect(estimateHands).not.toHaveBeenCalled();
  });

  it('maps detector keypoints into canonical video pixel coordinates', async () => {
    const estimateHands = vi.fn().mockResolvedValue([
      {
        keypoints: [
          { x: 0.5, y: 0.75, name: 'wrist' },
          { x: 120, y: 140, name: 'index_finger_tip' },
          { x: Number.NaN, y: 10, name: 'invalid' },
        ],
      },
    ]);
    const dispose = vi.fn();
    createDetectorMock.mockResolvedValue({ estimateHands, dispose });

    const detector = new TfjsHandDetector();
    const result = await detector.detect(createVideoFrame({ videoWidth: 640, videoHeight: 480 }) as never);

    expect(result).toEqual({
      hands: [
        {
          keypoints: [
            { x: 320, y: 360, name: 'wrist' },
            { x: 120, y: 140, name: 'index_finger_tip' },
          ],
        },
      ],
    });
    expect(estimateHands).toHaveBeenCalledWith(expect.objectContaining({ nodeName: 'VIDEO' }), {
      flipHorizontal: false,
      staticImageMode: false,
    });
  });

  it('returns empty when model returns no hands', async () => {
    const estimateHands = vi.fn().mockResolvedValue([]);
    const dispose = vi.fn();
    createDetectorMock.mockResolvedValue({ estimateHands, dispose });

    const detector = new TfjsHandDetector();
    const result = await detector.detect(createVideoFrame() as never);

    expect(result).toEqual({ hands: [] });
  });

  it('maps alternate keypoint payload shapes (tuple arrays and landmarks fallback)', async () => {
    const estimateHands = vi.fn().mockResolvedValue([
      {
        landmarks: [
          [0.25, 0.5, 'wrist'],
          [160, 120],
        ],
      },
    ]);
    const dispose = vi.fn();
    createDetectorMock.mockResolvedValue({ estimateHands, dispose });

    const detector = new TfjsHandDetector();
    const result = await detector.detect(createVideoFrame({ videoWidth: 640, videoHeight: 480 }) as never);

    expect(result).toEqual({
      hands: [
        {
          keypoints: [
            { x: 160, y: 240, name: 'wrist' },
            { x: 160, y: 120 },
          ],
        },
      ],
    });
  });
});
