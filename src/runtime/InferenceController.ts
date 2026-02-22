import type {
  FaceDetectionResult,
  HandDetectionResult,
  InferenceSnapshot,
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

export type InferenceControllerLatest = InferenceSnapshot;
type InferenceTaskId = 'face' | 'hand';
const ORDERED_TASK_IDS: InferenceTaskId[] = ['face', 'hand'];

type InferenceControllerDeps = {
  scheduler: InferenceSchedulerLike;
  faceDetector: FaceDetector;
  handDetector: HandDetector;
  getTimeMs?: () => number;
};
const MAX_ERROR_HISTORY = 100;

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

  function pushError(kind: 'face' | 'hand', nowMs: number, error: unknown): void {
    latest.errors.push({
      kind,
      atMs: nowMs,
      message: toErrorMessage(error),
    });

    if (latest.errors.length > MAX_ERROR_HISTORY) {
      latest.errors.splice(0, latest.errors.length - MAX_ERROR_HISTORY);
    }
  }

  const taskRegistry: Record<
    InferenceTaskId,
    {
      shouldRun: (nowMs: number) => boolean;
      run: (nowMs: number, frame: VideoFrameSource) => Promise<void>;
    }
  > = {
    face: {
      shouldRun: (nowMs) => scheduler.shouldRunFace(nowMs),
      run: async (nowMs, frame) => {
        const startedAtMs = getTimeMs();
        try {
          const faceResult = await faceDetector.detect(frame);
          const completedAtMs = getTimeMs();
          scheduler.noteFaceObservation(nowMs, faceResult.present);
          scheduler.markFaceRun(nowMs);
          latest.face = {
            present: faceResult.present,
            faces: faceResult.faces,
            ranAtMs: nowMs,
            latencyMs: completedAtMs - startedAtMs,
          };
        } catch (error) {
          pushError('face', nowMs, error);
        }
      },
    },
    hand: {
      shouldRun: (nowMs) => scheduler.shouldRunHand(nowMs),
      run: async (nowMs, frame) => {
        const startedAtMs = getTimeMs();
        try {
          const handResult = await handDetector.detect(frame);
          const completedAtMs = getTimeMs();
          scheduler.markHandRun(nowMs);
          latest.hand = {
            hands: handResult.hands,
            ranAtMs: nowMs,
            latencyMs: completedAtMs - startedAtMs,
          };
        } catch (error) {
          pushError('hand', nowMs, error);
        }
      },
    },
  };

  let queue: Promise<void> = Promise.resolve();

  async function runTick(nowMs: number, frame: VideoFrameSource): Promise<void> {
    const shouldRunByTask: Record<InferenceTaskId, boolean> = {
      face: taskRegistry.face.shouldRun(nowMs),
      hand: taskRegistry.hand.shouldRun(nowMs),
    };

    for (const taskId of ORDERED_TASK_IDS) {
      if (!shouldRunByTask[taskId]) {
        continue;
      }
      await taskRegistry[taskId].run(nowMs, frame);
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
