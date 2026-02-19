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
import type { VideoFrameSource } from '../../src/contracts';
import { TfjsFaceDetector } from '../../src/ml/TfjsFaceDetector';

function createVideoFrame(args?: { videoWidth?: number; videoHeight?: number }): VideoFrameSource {
  return {
    nodeName: 'VIDEO',
    videoWidth: args?.videoWidth ?? 640,
    videoHeight: args?.videoHeight ?? 480,
  } as unknown as VideoFrameSource;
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

    const invalidFrame = { videoWidth: 640, videoHeight: 480 } as unknown as VideoFrameSource;
    await expect(detector.detect(invalidFrame)).rejects.toThrow(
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
    expect(estimateFaces).toHaveBeenCalledWith(
      expect.objectContaining({ width: 640, height: 480 }),
      { flipHorizontal: false },
    );
  });

  it('maps detector keypoints into canonical video pixel coordinates', async () => {
    const estimateFaces = vi.fn().mockResolvedValue([
      {
        box: { xMin: 10, yMin: 20, width: 30, height: 40, xMax: 40, yMax: 60 },
        keypoints: [
          { x: 0.5, y: 0.75, name: 'mouth_center' },
          { x: 120, y: 140, name: 'left_eye' },
          { x: Number.NaN, y: 10, name: 'invalid' },
        ],
        score: 0.92,
      },
    ]);
    const dispose = vi.fn();
    createDetectorMock.mockResolvedValue({ estimateFaces, dispose });

    const detector = new TfjsFaceDetector();
    const result = await detector.detect(createVideoFrame({ videoWidth: 640, videoHeight: 480 }));

    expect(result).toEqual({
      present: true,
      faces: [
        {
          bbox: { x: 10, y: 20, w: 30, h: 40 },
          score: 0.92,
          keypoints: [
            { x: 320, y: 360, name: 'mouth_center' },
            { x: 120, y: 140, name: 'left_eye' },
          ],
        },
      ],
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

  it('derives width/height from xMax/yMax and denormalizes bbox values when needed', async () => {
    const estimateFaces = vi.fn().mockResolvedValue([
      {
        box: { xMin: 0.1, yMin: 0.2, xMax: 0.4, yMax: 0.6 },
        keypoints: [],
        score: [0.8],
      },
    ]);
    const dispose = vi.fn();
    createDetectorMock.mockResolvedValue({ estimateFaces, dispose });

    const detector = new TfjsFaceDetector();
    const result = await detector.detect(createVideoFrame({ videoWidth: 1000, videoHeight: 500 }));

    expect(result.present).toBe(true);
    expect(result.faces).toHaveLength(1);
    expect(result.faces[0]?.score).toBe(0.8);
    expect(result.faces[0]?.bbox.x).toBeCloseTo(100);
    expect(result.faces[0]?.bbox.y).toBeCloseTo(100);
    expect(result.faces[0]?.bbox.w).toBeCloseTo(300);
    expect(result.faces[0]?.bbox.h).toBeCloseTo(200);
  });

  it('falls back to keypoints bbox when model box is zeroed', async () => {
    const estimateFaces = vi.fn().mockResolvedValue([
      {
        box: { xMin: 0, yMin: 0, width: 0, height: 0, xMax: 0, yMax: 0 },
        keypoints: [
          { x: 100, y: 120 },
          { x: 220, y: 120 },
          { x: 120, y: 240 },
        ],
        score: undefined,
      },
    ]);
    const dispose = vi.fn();
    createDetectorMock.mockResolvedValue({ estimateFaces, dispose });

    const detector = new TfjsFaceDetector();
    const result = await detector.detect(createVideoFrame());

    expect(result).toEqual({
      present: true,
      faces: [
        {
          bbox: { x: 100, y: 120, w: 120, h: 120 },
          keypoints: [
            { x: 100, y: 120 },
            { x: 220, y: 120 },
            { x: 120, y: 240 },
          ],
        },
      ],
    });
  });
});
