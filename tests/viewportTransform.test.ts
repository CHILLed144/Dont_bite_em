import { describe, expect, it } from 'vitest';
import { createViewportTransform } from '../src/render/ViewportTransform';

function expectClose(actual: number, expected: number, epsilon = 1e-6): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(epsilon);
}

describe('createViewportTransform', () => {
  it('same aspect ratio: zero-ish offsets, correct scale, linear mapping', () => {
    const tx = createViewportTransform({
      videoW: 640,
      videoH: 480,
      canvasW: 1280,
      canvasH: 960,
    });

    const params = tx.getParams();
    expectClose(params.scale, 2);
    expectClose(params.offsetX, 0);
    expectClose(params.offsetY, 0);
    expectClose(params.drawW, 1280);
    expectClose(params.drawH, 960);
    expect(params.mirrorX).toBe(false);

    const mapped = tx.videoPxToCanvasPx({ x: 10, y: 20 });
    expectClose(mapped.x, 20);
    expectClose(mapped.y, 40);

    const roundTrip = tx.canvasPxToVideoPx(mapped);
    expectClose(roundTrip.x, 10);
    expectClose(roundTrip.y, 20);
  });

  it('letterbox X: wider canvas yields positive offsetX and point mapping works', () => {
    const tx = createViewportTransform({
      videoW: 640,
      videoH: 480,
      canvasW: 1920,
      canvasH: 1080,
    });

    const params = tx.getParams();
    expectClose(params.scale, 2.25);
    expect(params.offsetX).toBeGreaterThan(0);
    expectClose(params.offsetY, 0);

    const p = tx.videoPxToCanvasPx({ x: 0, y: 0 });
    expectClose(p.x, params.offsetX);
    expectClose(p.y, 0);

    const p2 = tx.videoPxToCanvasPx({ x: 640, y: 480 });
    expectClose(p2.x, params.offsetX + params.drawW);
    expectClose(p2.y, params.drawH);
  });

  it('letterbox Y: taller canvas yields positive offsetY and point mapping works', () => {
    const tx = createViewportTransform({
      videoW: 1920,
      videoH: 1080,
      canvasW: 1000,
      canvasH: 1000,
    });

    const params = tx.getParams();
    expectClose(params.scale, 1000 / 1920);
    expectClose(params.offsetX, 0);
    expect(params.offsetY).toBeGreaterThan(0);

    const p = tx.videoPxToCanvasPx({ x: 1920, y: 1080 });
    expectClose(p.x, params.drawW);
    expectClose(p.y, params.offsetY + params.drawH);
  });

  it('mirrorX maps left video edge to right drawn edge and preserves round-trip', () => {
    const tx = createViewportTransform({
      videoW: 640,
      videoH: 480,
      canvasW: 1920,
      canvasH: 1080,
      opts: { mirrorX: true },
    });

    const params = tx.getParams();
    const left = tx.videoPxToCanvasPx({ x: 0, y: 100 });
    const right = tx.videoPxToCanvasPx({ x: 640, y: 100 });

    expectClose(left.x, params.offsetX + params.drawW);
    expectClose(right.x, params.offsetX);

    const sample = { x: 123.456, y: 78.9 };
    const mapped = tx.videoPxToCanvasPx(sample);
    const roundTrip = tx.canvasPxToVideoPx(mapped);

    expectClose(roundTrip.x, sample.x, 1e-5);
    expectClose(roundTrip.y, sample.y, 1e-5);
  });

  it('rect mapping keeps width/height positive and mirrors x correctly', () => {
    const tx = createViewportTransform({
      videoW: 640,
      videoH: 480,
      canvasW: 1920,
      canvasH: 1080,
      opts: { mirrorX: true },
    });

    const params = tx.getParams();
    const rect = tx.rectVideoPxToCanvasPx({ x: 100, y: 50, w: 200, h: 100 });

    expect(rect.w).toBeGreaterThan(0);
    expect(rect.h).toBeGreaterThan(0);
    expectClose(rect.w, 200 * params.scale);
    expectClose(rect.h, 100 * params.scale);
    expectClose(rect.x, params.offsetX + params.scale * (640 - (100 + 200)));
    expectClose(rect.y, params.offsetY + 50 * params.scale);
  });

  it('throws clear errors for invalid dimensions', () => {
    expect(() =>
      createViewportTransform({ videoW: 0, videoH: 480, canvasW: 1920, canvasH: 1080 }),
    ).toThrow(/must be > 0/i);

    expect(() =>
      createViewportTransform({ videoW: 640, videoH: -1, canvasW: 1920, canvasH: 1080 }),
    ).toThrow(/must be > 0/i);

    expect(() =>
      createViewportTransform({ videoW: 640, videoH: 480, canvasW: -10, canvasH: 1080 }),
    ).toThrow(/must be > 0/i);

    expect(() =>
      createViewportTransform({ videoW: 640, videoH: 480, canvasW: 1920, canvasH: 0 }),
    ).toThrow(/must be > 0/i);
  });
});
