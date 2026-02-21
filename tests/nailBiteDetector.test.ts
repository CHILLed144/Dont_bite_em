import { describe, expect, it } from 'vitest';
import type { FaceInferenceSnapshot, HandInferenceSnapshot, KeypointVideoPx } from '../src/contracts';
import { createNailBiteDetector } from '../src/features/nailBite/NailBiteDetector';

function makeFaceSnapshot(mouth?: { x: number; y: number; name?: string }): FaceInferenceSnapshot {
  const keypoints: KeypointVideoPx[] = [];
  if (mouth) {
    keypoints.push({ x: mouth.x, y: mouth.y, name: mouth.name ?? 'mouth_center' });
  }

  return {
    present: true,
    faces: [{ bbox: { x: 50, y: 50, w: 100, h: 80 }, keypoints }],
    ranAtMs: 0,
    latencyMs: 1,
  };
}

function makeHandSnapshot(points: KeypointVideoPx[]): HandInferenceSnapshot {
  return {
    hands: [{ keypoints: points }],
    ranAtMs: 0,
    latencyMs: 1,
  };
}

describe('createNailBiteDetector', () => {
  it('returns not_biting when mouth is present and hand is far', () => {
    const detector = createNailBiteDetector({ alpha: 1, enter: 0.35, exit: 0.45 });

    const result = detector.update(0, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 320, y: 320 }]));

    expect(result.state).toBe('not_biting');
    expect(result.score01).toBe(0);
    expect(result.distanceNorm).toBeGreaterThan(2);
  });

  it('enters biting when distance crosses enter threshold', () => {
    const detector = createNailBiteDetector({ alpha: 1, enter: 0.35, exit: 0.45 });

    detector.update(0, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 160, y: 100 }]));
    const result = detector.update(10, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 130, y: 100 }]));

    expect(result.distanceNorm).toBeCloseTo(0.3, 6);
    expect(result.state).toBe('biting');
  });

  it('exits biting only after passing exit threshold and avoids chatter', () => {
    const detector = createNailBiteDetector({ alpha: 1, enter: 0.35, exit: 0.45 });

    detector.update(0, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 130, y: 100 }]));
    expect(detector.getState().state).toBe('biting');

    const stillBiting = detector.update(10, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 140, y: 100 }]));
    const exited = detector.update(20, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 146, y: 100 }]));
    const noChatter = detector.update(30, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 144, y: 100 }]));

    expect(stillBiting.state).toBe('biting');
    expect(exited.state).toBe('not_biting');
    expect(noChatter.state).toBe('not_biting');
  });

  it('returns unknown when mouth keypoint is missing even if hands exist', () => {
    const detector = createNailBiteDetector({ alpha: 1 });

    const result = detector.update(0, makeFaceSnapshot(undefined), makeHandSnapshot([{ x: 100, y: 100 }]));

    expect(result.state).toBe('unknown');
    expect(result.score01).toBe(0);
    expect(result.distanceNorm).toBeUndefined();
  });

  it('prefers closest named fingertip and falls back to nearest keypoint', () => {
    const detector = createNailBiteDetector({ alpha: 1 });

    const preferred = detector.update(
      0,
      makeFaceSnapshot({ x: 100, y: 100 }),
      makeHandSnapshot([
        { x: 100, y: 102, name: 'wrist' },
        { x: 101, y: 100, name: 'middle_finger_tip' },
        { x: 110, y: 100, name: 'index_tip' },
        { x: 250, y: 100, name: 'thumb_tip' },
      ]),
    );

    const fallback = detector.update(
      10,
      makeFaceSnapshot({ x: 100, y: 100 }),
      makeHandSnapshot([
        { x: 130, y: 100, name: 'knuckle' },
        { x: 102, y: 100, name: 'joint' },
      ]),
    );

    expect(preferred.distanceNorm).toBeCloseTo(0.01, 6);
    expect(preferred.debug?.handPoint).toEqual({ x: 101, y: 100 });
    expect(fallback.distanceNorm).toBeCloseTo(0.02, 6);
    expect(fallback.debug?.handPoint).toEqual({ x: 102, y: 100 });
  });

  it('applies EMA smoothing before hysteresis', () => {
    const detector = createNailBiteDetector({ alpha: 0.3, enter: 0.6, exit: 0.8 });

    detector.update(0, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 200, y: 100 }]));
    const afterOneNear = detector.update(10, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 100, y: 100 }]));
    const afterTwoNear = detector.update(20, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 100, y: 100 }]));

    expect(afterOneNear.distanceNorm).toBeCloseTo(0.7, 6);
    expect(afterOneNear.state).toBe('not_biting');
    expect(afterTwoNear.distanceNorm).toBeCloseTo(0.49, 6);
    expect(afterTwoNear.state).toBe('biting');
  });

  it('calibrates thresholds from separable neutral and active samples', () => {
    const detector = createNailBiteDetector({ alpha: 1, enter: 0.35, exit: 0.45, calibrationExitMargin: 0.08 });

    detector.startCalibration('neutral', 0, 100);
    detector.update(10, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 180, y: 100 }]));
    detector.update(20, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 190, y: 100 }]));
    detector.update(30, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 200, y: 100 }]));
    detector.update(101, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 200, y: 100 }]));

    detector.startCalibration('active', 200, 100);
    detector.update(210, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 110, y: 100 }]));
    detector.update(220, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 115, y: 100 }]));
    detector.update(230, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 120, y: 100 }]));
    detector.update(301, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 120, y: 100 }]));

    const cfg = detector.getConfig();

    expect(cfg.enter).toBeGreaterThan(0.2);
    expect(cfg.enter).toBeLessThan(0.95);
    expect(cfg.enter).not.toBeCloseTo(0.35, 6);
    expect(cfg.exit).toBeCloseTo(cfg.enter + 0.08, 6);
    expect(cfg.enter).toBeLessThan(cfg.exit);
  });

  it('falls back to default thresholds when calibration samples are not separable', () => {
    const detector = createNailBiteDetector({ alpha: 1, enter: 0.35, exit: 0.45 });

    detector.startCalibration('neutral', 0, 100);
    detector.update(10, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 125, y: 100 }]));
    detector.update(20, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 130, y: 100 }]));
    detector.update(101, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 130, y: 100 }]));

    detector.startCalibration('active', 200, 100);
    detector.update(210, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 140, y: 100 }]));
    detector.update(220, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 145, y: 100 }]));
    detector.update(301, makeFaceSnapshot({ x: 100, y: 100 }), makeHandSnapshot([{ x: 145, y: 100 }]));

    expect(detector.getConfig().enter).toBeCloseTo(0.35, 6);
    expect(detector.getConfig().exit).toBeCloseTo(0.45, 6);
  });

  it('validates config and calibration duration inputs', () => {
    expect(() => createNailBiteDetector({ enter: 0.5, exit: 0.5 })).toThrow(/enter must be < exit/i);
    expect(() => createNailBiteDetector({ alpha: 0 })).toThrow(/alpha must be in \(0, 1\]/i);
    expect(() => createNailBiteDetector({ calibrationExitMargin: -0.01 })).toThrow(
      /calibrationExitMargin must be >= 0/i,
    );

    const detector = createNailBiteDetector();
    expect(() => detector.startCalibration('neutral', 0, -1)).toThrow(/durationMs must be > 0/i);
  });
});
