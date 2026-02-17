function assertPositiveFinite(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be > 0`);
  }
}

/**
 * Pure hysteresis gate for a boolean detection signal.
 *
 * Time semantics:
 * - `present` flips to true immediately on a detected frame.
 * - When detections stop, `present` remains true while elapsed silence is <= graceMs.
 * - If time moves backwards, state resets before processing the new sample.
 */
export class PresenceGate {
  private readonly graceMs: number;
  private present: boolean;
  private lastDetectedMs: number | null;
  private lastUpdateMs: number | null;

  constructor(graceMs: number) {
    assertPositiveFinite('graceMs', graceMs);
    this.graceMs = graceMs;
    this.present = false;
    this.lastDetectedMs = null;
    this.lastUpdateMs = null;
  }

  update(detectedNow: boolean, nowMs: number): boolean {
    if (this.lastUpdateMs !== null && nowMs < this.lastUpdateMs) {
      this.reset();
    }

    this.lastUpdateMs = nowMs;

    if (detectedNow) {
      this.present = true;
      this.lastDetectedMs = nowMs;
      return this.present;
    }

    if (!this.present || this.lastDetectedMs === null) {
      this.present = false;
      return this.present;
    }

    if (nowMs - this.lastDetectedMs > this.graceMs) {
      this.present = false;
    }

    return this.present;
  }

  getState(): boolean {
    return this.present;
  }

  reset(): void {
    this.present = false;
    this.lastDetectedMs = null;
    this.lastUpdateMs = null;
  }
}
