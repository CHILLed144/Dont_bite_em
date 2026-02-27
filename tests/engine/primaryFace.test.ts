import { describe, expect, it } from 'vitest';
import type { FaceDetection } from '../../src/contracts';
import { primaryFace } from '../../src/engine/primaryFace';

function face(score?: number): FaceDetection {
  return {
    bbox: { x: 0, y: 0, w: 1, h: 1 },
    ...(score === undefined ? {} : { score }),
  };
}

describe('primaryFace', () => {
  it('returns null for empty array', () => {
    expect(primaryFace([])).toBeNull();
  });

  it('returns the single face from a one-element array', () => {
    const only = face(0.5);

    expect(primaryFace([only])).toBe(only);
  });

  it('returns the highest-scoring face from multiple faces', () => {
    const low = face(0.2);
    const high = face(0.9);
    const mid = face(0.5);

    expect(primaryFace([low, high, mid])).toBe(high);
  });

  it('when scores are equal, returns the first one', () => {
    const first = face(0.7);
    const second = face(0.7);

    expect(primaryFace([first, second])).toBe(first);
  });
});
