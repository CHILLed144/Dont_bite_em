import { describe, expect, it } from 'vitest';
import { RateLimiter } from '../src/runtime/rateLimiter';

describe('RateLimiter', () => {
  it('runs on first tick and then no more than target fps cadence', () => {
    const limiter = new RateLimiter(10);

    expect(limiter.shouldRun(0)).toBe(true);
    expect(limiter.shouldRun(0)).toBe(false);
    expect(limiter.shouldRun(99)).toBe(false);
    expect(limiter.shouldRun(100)).toBe(true);
    expect(limiter.shouldRun(150)).toBe(false);
    expect(limiter.shouldRun(200)).toBe(true);
    expect(limiter.shouldRun(299)).toBe(false);
    expect(limiter.shouldRun(300)).toBe(true);
  });

  it('reset restores first-tick behavior', () => {
    const limiter = new RateLimiter(5);

    expect(limiter.shouldRun(0)).toBe(true);
    expect(limiter.shouldRun(100)).toBe(false);

    limiter.reset();

    expect(limiter.shouldRun(100)).toBe(true);
  });

  it('treats backwards time as reset and behaves safely', () => {
    const limiter = new RateLimiter(10);

    expect(limiter.shouldRun(1000)).toBe(true);
    expect(limiter.shouldRun(1050)).toBe(false);
    expect(limiter.shouldRun(900)).toBe(true);
    expect(limiter.shouldRun(950)).toBe(false);
    expect(limiter.shouldRun(1000)).toBe(true);
  });

  it('throws for invalid target fps', () => {
    expect(() => new RateLimiter(0)).toThrow(/targetFps must be > 0/i);
    expect(() => new RateLimiter(-1)).toThrow(/targetFps must be > 0/i);
    expect(() => new RateLimiter(Number.NaN)).toThrow(/targetFps must be > 0/i);
  });
});
