import { describe, expect, it } from 'vitest';
import { InferenceScheduler } from '../src/runtime/inferenceScheduler';

describe('InferenceScheduler', () => {
  it('never runs hand inference when face is not present', () => {
    const scheduler = new InferenceScheduler({ faceFps: 10, handFps: 20, faceGraceMs: 200 });

    expect(scheduler.shouldRunHand(0)).toBe(false);
    expect(scheduler.shouldRunHand(50)).toBe(false);

    scheduler.noteFaceObservation(100, true);
    expect(scheduler.shouldRunHand(100)).toBe(true);
    scheduler.markHandRun(100);

    scheduler.noteFaceObservation(101, false);
    expect(scheduler.shouldRunHand(150)).toBe(true);
    scheduler.markHandRun(150);

    scheduler.noteFaceObservation(302, false);
    expect(scheduler.shouldRunHand(302)).toBe(false);
  });

  it('limits hand and face cadence independently', () => {
    const scheduler = new InferenceScheduler({ faceFps: 10, handFps: 5, faceGraceMs: 500 });

    scheduler.noteFaceObservation(0, true);

    expect(scheduler.shouldRunFace(0)).toBe(true);
    scheduler.markFaceRun(0);
    expect(scheduler.shouldRunFace(50)).toBe(false);
    expect(scheduler.shouldRunFace(100)).toBe(true);
    scheduler.markFaceRun(100);

    expect(scheduler.shouldRunHand(0)).toBe(true);
    scheduler.markHandRun(0);
    expect(scheduler.shouldRunHand(199)).toBe(false);
    expect(scheduler.shouldRunHand(200)).toBe(true);
    scheduler.markHandRun(200);
  });

  it('handles backwards time safely across composed modules', () => {
    const scheduler = new InferenceScheduler({ faceFps: 10, handFps: 10, faceGraceMs: 200 });

    scheduler.noteFaceObservation(1000, true);
    expect(scheduler.shouldRunHand(1000)).toBe(true);
    scheduler.markHandRun(1000);
    expect(scheduler.shouldRunHand(1050)).toBe(false);

    scheduler.noteFaceObservation(900, false);
    expect(scheduler.shouldRunHand(900)).toBe(false);

    scheduler.noteFaceObservation(950, true);
    expect(scheduler.shouldRunHand(950)).toBe(true);
  });

  it('preserves per-task cadence when face and hand runs are interleaved', () => {
    const scheduler = new InferenceScheduler({ faceFps: 10, handFps: 20, faceGraceMs: 300 });

    scheduler.noteFaceObservation(0, true);

    expect(scheduler.shouldRunFace(0)).toBe(true);
    expect(scheduler.shouldRunHand(0)).toBe(true);
    scheduler.markFaceRun(0);
    scheduler.markHandRun(0);

    expect(scheduler.shouldRunFace(50)).toBe(false);
    expect(scheduler.shouldRunHand(50)).toBe(true);
    scheduler.markHandRun(50);

    expect(scheduler.shouldRunFace(99)).toBe(false);
    expect(scheduler.shouldRunFace(100)).toBe(true);
    expect(scheduler.shouldRunHand(99)).toBe(false);
    expect(scheduler.shouldRunHand(100)).toBe(true);
  });
});
