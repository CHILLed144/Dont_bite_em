import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createDetectorMock } = vi.hoisted(() => ({
  createDetectorMock: vi.fn(),
}));

vi.mock('@tensorflow-models/face-detection', async () => {
  const actual = await vi.importActual<typeof import('@tensorflow-models/face-detection')>(
    '@tensorflow-models/face-detection',
  );

  return {
    ...actual,
    createDetector: createDetectorMock,
  };
});

import { SupportedModels } from '@tensorflow-models/face-detection';
import { TfjsFaceDetector } from '../../src/ml/TfjsFaceDetector';

function createVideoFrame(args?: { videoWidth?: number; videoHeight?: number }): unknown {
  return {
    nodeName: 'VIDEO',
    videoWidth: args?.videoWidth ?? 640,
    videoHeight: args?.videoHeight ?? 480,
  };
}

describe('TfjsFaceDetector', () => {
  beforeEach(() => {
    createDetectorMock.mockReset();
  });

  it('load initializes the model once and is idempotent', async () => {
    const estimateFaces = vi.fn().mockResolvedValue([]);
    const dispose = vi.fn();
    createDetectorMock.mockResolvedValue({ estimateFaces, dispose });

    const detector = new TfjsFaceDetector();

    await detector.load();
    await detector.load();

    expect(createDetectorMock).toHaveBeenCalledTimes(1);
    expect(createDetectorMock).toHaveBeenCalledWith(
      SupportedModels.MediaPipeFaceDetector,
      expect.objectContaining({ runtime: 'tfjs', maxFaces: 1, modelType: 'short' }),
    );
  });

  it('detect rejects invalid frame input type', async () => {
    const detector = new TfjsFaceDetector();

    await expect(detector.detect({ videoWidth: 640, videoHeight: 480 })).rejects.toThrow(
      'expects an HTMLVideoElement-compatible video frame',
    );
  });

  it('detect returns empty result when video dimensions are 0 and does not call model', async () => {
    const estimateFaces = vi.fn().mockResolvedValue([]);
    const dispose = vi.fn();
    createDetectorMock.mockResolvedValue({ estimateFaces, dispose });

    const detector = new TfjsFaceDetector();
    const result = await detector.detect(createVideoFrame({ videoWidth: 0, videoHeight: 0 }));

    expect(result).toEqual({ present: false, faces: [] });
    expect(createDetectorMock).not.toHaveBeenCalled();
    expect(estimateFaces).not.toHaveBeenCalled();
  });

  it('maps detector output to canonical video pixel bbox format', async () => {
    const estimateFaces = vi.fn().mockResolvedValue([
      {
        box: { xMin: 10, yMin: 20, width: 30, height: 40, xMax: 40, yMax: 60 },
        keypoints: [],
        score: 0.92,
      },
    ]);
    const dispose = vi.fn();
    createDetectorMock.mockResolvedValue({ estimateFaces, dispose });

    const detector = new TfjsFaceDetector();
    const result = await detector.detect(createVideoFrame());

    expect(result).toEqual({
      present: true,
      faces: [{ bbox: { x: 10, y: 20, w: 30, h: 40 }, score: 0.92 }],
    });
  });

  it('applies score threshold filtering', async () => {
    const estimateFaces = vi.fn().mockResolvedValue([
      {
        box: { xMin: 1, yMin: 2, width: 3, height: 4, xMax: 4, yMax: 6 },
        keypoints: [],
        score: 0.4,
      },
      {
        box: { xMin: 5, yMin: 6, width: 7, height: 8, xMax: 12, yMax: 14 },
        keypoints: [],
        score: 0.9,
      },
    ]);
    const dispose = vi.fn();
    createDetectorMock.mockResolvedValue({ estimateFaces, dispose });

    const detector = new TfjsFaceDetector({ scoreThreshold: 0.5 });
    const result = await detector.detect(createVideoFrame());

    expect(result).toEqual({
      present: true,
      faces: [{ bbox: { x: 5, y: 6, w: 7, h: 8 }, score: 0.9 }],
    });
  });
});
