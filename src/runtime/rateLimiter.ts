function assertPositiveFinite(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be > 0`);
  }
}

/**
 * Pure cadence gate for inference loops.
 *
 * Time semantics:
 * - First call to canRun(nowMs) returns true.
 * - Later calls return true only when at least intervalMs elapsed since last marked run.
 * - markRun(nowMs) commits a successful run timestamp.
 * - If time moves backwards, internal state is reset and the current check is eligible.
 * - shouldRun(nowMs) is a convenience that checks and immediately marks on success.
 */
export class RateLimiter {
  private readonly intervalMs: number;
  private lastRunMs: number | null;
  private lastSeenMs: number | null;

  constructor(targetFps: number) {
    assertPositiveFinite('targetFps', targetFps);
    this.intervalMs = 1000 / targetFps;
    this.lastRunMs = null;
    this.lastSeenMs = null;
  }

  canRun(nowMs: number): boolean {
    if (this.lastSeenMs !== null && nowMs < this.lastSeenMs) {
      this.reset();
      this.lastSeenMs = nowMs;
      return true;
    }

    this.lastSeenMs = nowMs;

    if (this.lastRunMs === null) {
      return true;
    }

    return nowMs - this.lastRunMs >= this.intervalMs;
  }

  markRun(nowMs: number): void {
    if (this.lastSeenMs !== null && nowMs < this.lastSeenMs) {
      this.reset();
    }
    this.lastSeenMs = nowMs;
    this.lastRunMs = nowMs;
  }

  shouldRun(nowMs: number): boolean {
    if (!this.canRun(nowMs)) {
      return false;
    }
    this.markRun(nowMs);
    return true;
  }

  reset(): void {
    this.lastRunMs = null;
    this.lastSeenMs = null;
  }
}
