import type {
  FaceDetection,
  FaceDetectionResult,
  HandDetection,
  HandDetectionResult,
  VideoFrameSource,
} from '../contracts';
export type { VideoFrameSource } from '../contracts';

export interface FaceDetector {
  detect(frame: VideoFrameSource): Promise<FaceDetectionResult>;
}

export interface HandDetector {
  detect(frame: VideoFrameSource): Promise<HandDetectionResult>;
}

export interface InferenceSchedulerLike {
  shouldRunFace(nowMs: number): boolean;
  shouldRunHand(nowMs: number): boolean;
  markFaceRun(nowMs: number): void;
  markHandRun(nowMs: number): void;
  noteFaceObservation(nowMs: number, detected: boolean): void;
}

export type InferenceControllerLatest = {
  face?: { present: boolean; data?: FaceDetection[]; ranAtMs: number; latencyMs: number };
  hand?: { data?: HandDetection[]; ranAtMs: number; latencyMs: number };
  errors: Array<{ kind: 'face' | 'hand'; atMs: number; message: string }>;
};

type InferenceControllerDeps = {
  scheduler: InferenceSchedulerLike;
  faceDetector: FaceDetector;
  handDetector: HandDetector;
  getTimeMs?: () => number;
};

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

/**
 * Domain-level inference orchestrator.
 *
 * Order semantics:
 * - Per tick, eligibility for face and hand is sampled once at tick start.
 * - If both are eligible, face executes first, then hand.
 * - Face observations from this tick only affect future ticks.
 */
export function createInferenceController(deps: InferenceControllerDeps) {
  const { scheduler, faceDetector, handDetector } = deps;
  const getTimeMs = deps.getTimeMs ?? (() => Date.now());

  const latest: InferenceControllerLatest = {
    errors: [],
  };

  let queue: Promise<void> = Promise.resolve();

  async function runTick(nowMs: number, frame: VideoFrameSource): Promise<void> {
    const shouldRunFace = scheduler.shouldRunFace(nowMs);
    const shouldRunHand = scheduler.shouldRunHand(nowMs);

    if (shouldRunFace) {
      const startedAtMs = getTimeMs();
      try {
        const faceResult = await faceDetector.detect(frame);
        const completedAtMs = getTimeMs();
        scheduler.noteFaceObservation(nowMs, faceResult.present);
        scheduler.markFaceRun(nowMs);
        latest.face = {
          present: faceResult.present,
          data: faceResult.faces,
          ranAtMs: nowMs,
          latencyMs: completedAtMs - startedAtMs,
        };
      } catch (error) {
        latest.errors.push({
          kind: 'face',
          atMs: nowMs,
          message: toErrorMessage(error),
        });
      }
    }

    if (shouldRunHand) {
      const startedAtMs = getTimeMs();
      try {
        const handResult = await handDetector.detect(frame);
        const completedAtMs = getTimeMs();
        scheduler.markHandRun(nowMs);
        latest.hand = {
          data: handResult.hands,
          ranAtMs: nowMs,
          latencyMs: completedAtMs - startedAtMs,
        };
      } catch (error) {
        latest.errors.push({
          kind: 'hand',
          atMs: nowMs,
          message: toErrorMessage(error),
        });
      }
    }
  }

  function tick(nowMs: number, frame: VideoFrameSource): Promise<void> {
    queue = queue.then(() => runTick(nowMs, frame));
    return queue;
  }

  function getLatest(): InferenceControllerLatest {
    return {
      face: latest.face,
      hand: latest.hand,
      errors: [...latest.errors],
    };
  }

  return {
    tick,
    getLatest,
  };
}
