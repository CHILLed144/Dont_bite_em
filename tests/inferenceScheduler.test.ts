import { describe, expect, it } from 'vitest';
import { InferenceScheduler } from '../src/runtime/inferenceScheduler';

describe('InferenceScheduler', () => {
  it('never runs hand inference when face is not present', () => {
    const scheduler = new InferenceScheduler({ faceFps: 10, handFps: 20, faceGraceMs: 200 });

    expect(scheduler.shouldRunHand(0)).toBe(false);
    expect(scheduler.shouldRunHand(50)).toBe(false);

    scheduler.updateFaceDetected(true, 100);
    expect(scheduler.shouldRunHand(100)).toBe(true);

    scheduler.updateFaceDetected(false, 101);
    expect(scheduler.shouldRunHand(150)).toBe(true);

    scheduler.updateFaceDetected(false, 302);
    expect(scheduler.shouldRunHand(302)).toBe(false);
  });

  it('limits hand and face cadence independently', () => {
    const scheduler = new InferenceScheduler({ faceFps: 10, handFps: 5, faceGraceMs: 500 });

    scheduler.updateFaceDetected(true, 0);

    expect(scheduler.shouldRunFace(0)).toBe(true);
    expect(scheduler.shouldRunFace(50)).toBe(false);
    expect(scheduler.shouldRunFace(100)).toBe(true);

    expect(scheduler.shouldRunHand(0)).toBe(true);
    expect(scheduler.shouldRunHand(199)).toBe(false);
    expect(scheduler.shouldRunHand(200)).toBe(true);
  });

  it('handles backwards time safely across composed modules', () => {
    const scheduler = new InferenceScheduler({ faceFps: 10, handFps: 10, faceGraceMs: 200 });

    scheduler.updateFaceDetected(true, 1000);
    expect(scheduler.shouldRunHand(1000)).toBe(true);
    expect(scheduler.shouldRunHand(1050)).toBe(false);

    scheduler.updateFaceDetected(false, 900);
    expect(scheduler.shouldRunHand(900)).toBe(false);

    scheduler.updateFaceDetected(true, 950);
    expect(scheduler.shouldRunHand(950)).toBe(true);
  });
});
