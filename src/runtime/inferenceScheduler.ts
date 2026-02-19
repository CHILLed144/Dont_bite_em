import { PresenceGate } from './presenceGate';
import { RateLimiter } from './rateLimiter';

export type InferenceSchedulerConfig = {
  faceFps: number;
  handFps: number;
  faceGraceMs: number;
};

type InferenceTaskId = 'face' | 'hand';
const FACE_TASK_ID: InferenceTaskId = 'face';
const HAND_TASK_ID: InferenceTaskId = 'hand';

/**
 * Thin composition for runtime inference cadence + face-presence gating.
 *
 * Hand inference is eligible only when face presence gate is true.
 */
export class InferenceScheduler {
  private readonly rateLimiters: Record<InferenceTaskId, RateLimiter>;
  private readonly facePresenceGate: PresenceGate;

  constructor(config: InferenceSchedulerConfig) {
    this.rateLimiters = {
      [FACE_TASK_ID]: new RateLimiter(config.faceFps),
      [HAND_TASK_ID]: new RateLimiter(config.handFps),
    };
    this.facePresenceGate = new PresenceGate(config.faceGraceMs);
  }

  noteFaceObservation(nowMs: number, detected: boolean): void {
    this.facePresenceGate.update(detected, nowMs);
  }

  shouldRunFace(nowMs: number): boolean {
    return this.shouldRunTask(FACE_TASK_ID, nowMs);
  }

  markFaceRun(nowMs: number): void {
    this.markTaskRun(FACE_TASK_ID, nowMs);
  }

  shouldRunHand(nowMs: number): boolean {
    if (!this.facePresenceGate.getState()) {
      return false;
    }

    return this.shouldRunTask(HAND_TASK_ID, nowMs);
  }

  markHandRun(nowMs: number): void {
    this.markTaskRun(HAND_TASK_ID, nowMs);
  }

  isFacePresent(): boolean {
    return this.facePresenceGate.getState();
  }

  updateFaceDetected(detected: boolean, nowMs: number): void {
    this.noteFaceObservation(nowMs, detected);
  }

  private shouldRunTask(taskId: InferenceTaskId, nowMs: number): boolean {
    return this.rateLimiters[taskId].canRun(nowMs);
  }

  private markTaskRun(taskId: InferenceTaskId, nowMs: number): void {
    this.rateLimiters[taskId].markRun(nowMs);
  }
}
