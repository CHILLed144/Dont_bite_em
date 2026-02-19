import { PresenceGate } from './presenceGate';
import { RateLimiter } from './rateLimiter';

export type InferenceSchedulerConfig = {
  faceFps: number;
  handFps: number;
  faceGraceMs: number;
};

type InferenceTaskId = 'face' | 'hand';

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
      face: new RateLimiter(config.faceFps),
      hand: new RateLimiter(config.handFps),
    };
    this.facePresenceGate = new PresenceGate(config.faceGraceMs);
  }

  noteFaceObservation(nowMs: number, detected: boolean): void {
    this.facePresenceGate.update(detected, nowMs);
  }

  shouldRunFace(nowMs: number): boolean {
    return this.shouldRunTask('face', nowMs);
  }

  markFaceRun(nowMs: number): void {
    this.markTaskRun('face', nowMs);
  }

  shouldRunHand(nowMs: number): boolean {
    if (!this.facePresenceGate.getState()) {
      return false;
    }

    return this.shouldRunTask('hand', nowMs);
  }

  markHandRun(nowMs: number): void {
    this.markTaskRun('hand', nowMs);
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
