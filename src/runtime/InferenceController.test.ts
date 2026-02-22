import { describe, expect, it } from 'vitest';
import type { FaceDetection, HandDetection, VideoFrameSource } from '../contracts';
import {
  type FaceDetector,
  type HandDetector,
  type InferenceSchedulerLike,
  createInferenceController,
} from './InferenceController';
import { InferenceScheduler } from './inferenceScheduler';

type FakeSchedulerState = {
  allowFace: boolean;
  allowHand: boolean;
  calls: {
    shouldRunFace: number;
    shouldRunHand: number;
    markFaceRun: number;
    markHandRun: number;
    noteFaceObservation: Array<{ nowMs: number; detected: boolean }>;
  };
};

function createFakeScheduler(initial?: Partial<FakeSchedulerState>): InferenceSchedulerLike & FakeSchedulerState {
  const scheduler: InferenceSchedulerLike & FakeSchedulerState = {
    allowFace: initial?.allowFace ?? false,
    allowHand: initial?.allowHand ?? false,
    calls: {
      shouldRunFace: 0,
      shouldRunHand: 0,
      markFaceRun: 0,
      markHandRun: 0,
      noteFaceObservation: [],
    },
    shouldRunFace(nowMs: number): boolean {
      void nowMs;
      scheduler.calls.shouldRunFace += 1;
      return scheduler.allowFace;
    },
    shouldRunHand(nowMs: number): boolean {
      void nowMs;
      scheduler.calls.shouldRunHand += 1;
      return scheduler.allowHand;
    },
    markFaceRun(nowMs: number): void {
      void nowMs;
      scheduler.calls.markFaceRun += 1;
    },
    markHandRun(nowMs: number): void {
      void nowMs;
      scheduler.calls.markHandRun += 1;
    },
    noteFaceObservation(nowMs: number, detected: boolean): void {
      scheduler.calls.noteFaceObservation.push({ nowMs, detected });
    },
  };

  return scheduler;
}

function createFaceDetector(options?: {
  present?: boolean;
  faces?: FaceDetection[];
  throwMessage?: string;
  advanceTimeMs?: number;
  onCall?: () => void;
  getClock?: { now: number };
}): FaceDetector & { calls: number } {
  const detector = {
    calls: 0,
    async detect(_frame: VideoFrameSource): Promise<{ present: boolean; faces: FaceDetection[] }> {
      detector.calls += 1;
      options?.onCall?.();
      if (options?.getClock && options.advanceTimeMs) {
        options.getClock.now += options.advanceTimeMs;
      }
      if (options?.throwMessage) {
        throw new Error(options.throwMessage);
      }
      return {
        present: options?.present ?? false,
        faces: options?.faces ?? [],
      };
    },
  };

  return detector;
}

function createHandDetector(options?: {
  hands?: HandDetection[];
  throwMessage?: string;
  advanceTimeMs?: number;
  onCall?: () => void;
  getClock?: { now: number };
}): HandDetector & { calls: number } {
  const detector = {
    calls: 0,
    async detect(_frame: VideoFrameSource): Promise<{ hands: HandDetection[] }> {
      detector.calls += 1;
      options?.onCall?.();
      if (options?.getClock && options.advanceTimeMs) {
        options.getClock.now += options.advanceTimeMs;
      }
      if (options?.throwMessage) {
        throw new Error(options.throwMessage);
      }
      return { hands: options?.hands ?? [] };
    },
  };

  return detector;
}

function createFrameStub(): VideoFrameSource {
  return {
    nodeName: 'VIDEO',
    videoWidth: 640,
    videoHeight: 480,
  } as unknown as VideoFrameSource;
}

describe('createInferenceController', () => {
  it('uses no-op hand detector output when hand task is disabled by toggle wiring', async () => {
    const scheduler = createFakeScheduler({ allowFace: true, allowHand: true });
    const faceDetector = createFaceDetector({ present: true });
    const realHandDetector = createHandDetector({ hands: [{ keypoints: [{ x: 9, y: 9 }] }] });
    const noopHandDetector: HandDetector = {
      async detect(_frame: VideoFrameSource): Promise<{ hands: HandDetection[] }> {
        return { hands: [] };
      },
    };

    const controller = createInferenceController({
      scheduler,
      faceDetector,
      handDetector: noopHandDetector,
    });

    await controller.tick(25, createFrameStub());

    expect(realHandDetector.calls).toBe(0);
    expect(controller.getLatest().hand?.hands).toEqual([]);
  });

  it('runs detectors only when scheduler allows', async () => {
    const scheduler = createFakeScheduler({ allowFace: true, allowHand: false });
    const faceDetector = createFaceDetector({ present: true });
    const handDetector = createHandDetector();

    const controller = createInferenceController({
      scheduler,
      faceDetector,
      handDetector,
    });

    await controller.tick(100, createFrameStub());

    expect(faceDetector.calls).toBe(1);
    expect(handDetector.calls).toBe(0);
    expect(scheduler.calls.markFaceRun).toBe(1);
    expect(scheduler.calls.markHandRun).toBe(0);

    scheduler.allowFace = false;
    scheduler.allowHand = true;

    await controller.tick(200, createFrameStub());

    expect(faceDetector.calls).toBe(1);
    expect(handDetector.calls).toBe(1);
    expect(scheduler.calls.markFaceRun).toBe(1);
    expect(scheduler.calls.markHandRun).toBe(1);
  });

  it('gates hand by face presence and grace using runtime scheduler', async () => {
    const scheduler = new InferenceScheduler({ faceFps: 20, handFps: 20, faceGraceMs: 100 });
    const faceDetector = createFaceDetector({ present: true });
    const handDetector = createHandDetector({ hands: [{ keypoints: [{ x: 1, y: 2 }] }] });

    const controller = createInferenceController({
      scheduler,
      faceDetector,
      handDetector,
      getTimeMs: () => 0,
    });

    await controller.tick(0, createFrameStub());
    expect(handDetector.calls).toBe(0);

    await controller.tick(50, createFrameStub());
    expect(handDetector.calls).toBe(1);

    const absentFaceDetector = createFaceDetector({ present: false });
    const controllerWithAbsentFace = createInferenceController({
      scheduler,
      faceDetector: absentFaceDetector,
      handDetector,
      getTimeMs: () => 0,
    });

    await controllerWithAbsentFace.tick(100, createFrameStub());
    await controllerWithAbsentFace.tick(130, createFrameStub());
    expect(handDetector.calls).toBe(2);

    await controllerWithAbsentFace.tick(260, createFrameStub());
    expect(handDetector.calls).toBe(3);

    await controllerWithAbsentFace.tick(300, createFrameStub());
    expect(handDetector.calls).toBe(3);
  });

  it('runs hand at lower cadence than face when face remains present', async () => {
    const scheduler = new InferenceScheduler({ faceFps: 20, handFps: 5, faceGraceMs: 200 });
    const faceDetector = createFaceDetector({ present: true });
    const handDetector = createHandDetector({ hands: [{ keypoints: [{ x: 1, y: 2 }] }] });
    const controller = createInferenceController({
      scheduler,
      faceDetector,
      handDetector,
      getTimeMs: () => 0,
    });

    for (const nowMs of [0, 50, 100, 150, 200, 250, 300]) {
      await controller.tick(nowMs, createFrameStub());
    }

    expect(faceDetector.calls).toBe(7);
    expect(handDetector.calls).toBe(2);
  });

  it('stores latest results with ranAtMs and measured latency', async () => {
    const scheduler = createFakeScheduler({ allowFace: true, allowHand: true });
    const clock = { now: 1000 };
    const faceDetector = createFaceDetector({
      present: true,
      faces: [{ bbox: { x: 10, y: 20, w: 30, h: 40 } }],
      advanceTimeMs: 7,
      getClock: clock,
    });
    const handDetector = createHandDetector({
      hands: [{ keypoints: [{ x: 3, y: 4 }] }],
      advanceTimeMs: 11,
      getClock: clock,
    });

    const controller = createInferenceController({
      scheduler,
      faceDetector,
      handDetector,
      getTimeMs: () => clock.now,
    });

    await controller.tick(200, createFrameStub());

    const latest = controller.getLatest();
    expect(latest.face).toEqual({
      present: true,
      faces: [{ bbox: { x: 10, y: 20, w: 30, h: 40 } }],
      ranAtMs: 200,
      latencyMs: 7,
    });
    expect(latest.hand).toEqual({
      hands: [{ keypoints: [{ x: 3, y: 4 }] }],
      ranAtMs: 200,
      latencyMs: 11,
    });
  });

  it('records detector errors and does not mark cadence on failed detect', async () => {
    const scheduler = createFakeScheduler({ allowFace: true, allowHand: true });
    const faceDetector = createFaceDetector({ throwMessage: 'face fail' });
    const handDetector = createHandDetector({ throwMessage: 'hand fail' });

    const controller = createInferenceController({
      scheduler,
      faceDetector,
      handDetector,
    });

    await controller.tick(300, createFrameStub());

    const latest = controller.getLatest();
    expect(latest.errors).toEqual([
      { kind: 'face', atMs: 300, message: 'face fail' },
      { kind: 'hand', atMs: 300, message: 'hand fail' },
    ]);
    expect(scheduler.calls.markFaceRun).toBe(0);
    expect(scheduler.calls.markHandRun).toBe(0);
  });

  it('caps error history to the latest 100 entries', async () => {
    const scheduler = createFakeScheduler({ allowFace: true, allowHand: true });
    const faceDetector = createFaceDetector({ throwMessage: 'face fail' });
    const handDetector = createHandDetector({ throwMessage: 'hand fail' });
    const controller = createInferenceController({
      scheduler,
      faceDetector,
      handDetector,
    });

    for (let tick = 1; tick <= 60; tick += 1) {
      await controller.tick(tick, createFrameStub());
    }

    const latest = controller.getLatest();
    expect(latest.errors).toHaveLength(100);
    expect(latest.errors[0]).toEqual({ kind: 'face', atMs: 11, message: 'face fail' });
    expect(latest.errors[99]).toEqual({ kind: 'hand', atMs: 60, message: 'hand fail' });
  });

  it('samples hand eligibility before face run and runs face first when both eligible', async () => {
    const events: string[] = [];
    const scheduler: InferenceSchedulerLike = {
      shouldRunFace: () => {
        events.push('check-face');
        return true;
      },
      shouldRunHand: () => {
        events.push('check-hand');
        return false;
      },
      markFaceRun: () => {
        events.push('mark-face');
      },
      markHandRun: () => {
        events.push('mark-hand');
      },
      noteFaceObservation: () => {
        events.push('note-face');
      },
    };

    const faceDetector = createFaceDetector({
      present: true,
      onCall: () => events.push('run-face'),
    });
    const handDetector = createHandDetector({
      onCall: () => events.push('run-hand'),
    });

    const controller = createInferenceController({
      scheduler,
      faceDetector,
      handDetector,
    });

    await controller.tick(400, createFrameStub());

    expect(events).toEqual(['check-face', 'check-hand', 'run-face', 'note-face', 'mark-face']);
    expect(handDetector.calls).toBe(0);
  });

  it('runs face task before hand task when both are eligible in the same tick', async () => {
    const events: string[] = [];
    const scheduler: InferenceSchedulerLike = {
      shouldRunFace: () => {
        events.push('check-face');
        return true;
      },
      shouldRunHand: () => {
        events.push('check-hand');
        return true;
      },
      markFaceRun: () => {
        events.push('mark-face');
      },
      markHandRun: () => {
        events.push('mark-hand');
      },
      noteFaceObservation: () => {
        events.push('note-face');
      },
    };

    const faceDetector = createFaceDetector({
      present: true,
      onCall: () => events.push('run-face'),
    });
    const handDetector = createHandDetector({
      onCall: () => events.push('run-hand'),
    });

    const controller = createInferenceController({
      scheduler,
      faceDetector,
      handDetector,
    });

    await controller.tick(500, createFrameStub());

    expect(events).toEqual([
      'check-face',
      'check-hand',
      'run-face',
      'note-face',
      'mark-face',
      'run-hand',
      'mark-hand',
    ]);
  });
});
