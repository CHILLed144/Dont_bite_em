import { PresenceGate } from './presenceGate';
import { RateLimiter } from './rateLimiter';

export type InferenceSchedulerConfig = {
  faceFps: number;
  handFps: number;
  faceGraceMs: number;
};

/**
 * Thin composition for runtime inference cadence + face-presence gating.
 *
 * Hand inference is eligible only when face presence gate is true.
 */
export class InferenceScheduler {
  private readonly faceRateLimiter: RateLimiter;
  private readonly handRateLimiter: RateLimiter;
  private readonly facePresenceGate: PresenceGate;

  constructor(config: InferenceSchedulerConfig) {
    this.faceRateLimiter = new RateLimiter(config.faceFps);
    this.handRateLimiter = new RateLimiter(config.handFps);
    this.facePresenceGate = new PresenceGate(config.faceGraceMs);
  }

  noteFaceObservation(nowMs: number, detected: boolean): void {
    this.facePresenceGate.update(detected, nowMs);
  }

  shouldRunFace(nowMs: number): boolean {
    return this.faceRateLimiter.canRun(nowMs);
  }

  markFaceRun(nowMs: number): void {
    this.faceRateLimiter.markRun(nowMs);
  }

  shouldRunHand(nowMs: number): boolean {
    if (!this.facePresenceGate.getState()) {
      return false;
    }

    return this.handRateLimiter.canRun(nowMs);
  }

  markHandRun(nowMs: number): void {
    this.handRateLimiter.markRun(nowMs);
  }

  isFacePresent(): boolean {
    return this.facePresenceGate.getState();
  }

  updateFaceDetected(detected: boolean, nowMs: number): void {
    this.noteFaceObservation(nowMs, detected);
  }
}
