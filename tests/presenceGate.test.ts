import { describe, expect, it } from 'vitest';
import { PresenceGate } from '../src/runtime/presenceGate';

describe('PresenceGate', () => {
  it('becomes present immediately on detection and holds through grace window', () => {
    const gate = new PresenceGate(200);

    expect(gate.getState()).toBe(false);
    expect(gate.update(true, 100)).toBe(true);
    expect(gate.update(false, 250)).toBe(true);
    expect(gate.update(false, 300)).toBe(true);
  });

  it('drops to not-present after grace period elapses', () => {
    const gate = new PresenceGate(200);

    gate.update(true, 100);
    expect(gate.update(false, 301)).toBe(false);
    expect(gate.getState()).toBe(false);
  });

  it('reset clears state', () => {
    const gate = new PresenceGate(200);

    gate.update(true, 100);
    expect(gate.getState()).toBe(true);

    gate.reset();

    expect(gate.getState()).toBe(false);
    expect(gate.update(false, 200)).toBe(false);
  });

  it('treats backwards time as reset and behaves safely', () => {
    const gate = new PresenceGate(200);

    expect(gate.update(true, 1000)).toBe(true);
    expect(gate.update(false, 1100)).toBe(true);
    expect(gate.update(false, 900)).toBe(false);
    expect(gate.update(true, 950)).toBe(true);
  });

  it('throws for invalid graceMs', () => {
    expect(() => new PresenceGate(0)).toThrow(/graceMs must be > 0/i);
    expect(() => new PresenceGate(-1)).toThrow(/graceMs must be > 0/i);
    expect(() => new PresenceGate(Number.NaN)).toThrow(/graceMs must be > 0/i);
  });
});
