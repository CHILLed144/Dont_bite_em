function assertPositiveFinite(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be > 0`);
  }
}

/**
 * Pure cadence gate for inference loops.
 *
 * Time semantics:
 * - First call to shouldRun(nowMs) returns true.
 * - Later calls return true only when at least intervalMs elapsed since last accepted run.
 * - If time moves backwards, internal state is reset and that call returns true.
 */
export class RateLimiter {
  private readonly intervalMs: number;
  private lastRunMs: number | null;

  constructor(targetFps: number) {
    assertPositiveFinite('targetFps', targetFps);
    this.intervalMs = 1000 / targetFps;
    this.lastRunMs = null;
  }

  shouldRun(nowMs: number): boolean {
    if (this.lastRunMs === null) {
      this.lastRunMs = nowMs;
      return true;
    }

    if (nowMs < this.lastRunMs) {
      this.lastRunMs = nowMs;
      return true;
    }

    if (nowMs - this.lastRunMs >= this.intervalMs) {
      this.lastRunMs = nowMs;
      return true;
    }

    return false;
  }

  reset(): void {
    this.lastRunMs = null;
  }
}
