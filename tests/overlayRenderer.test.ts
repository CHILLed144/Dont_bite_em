import { describe, expect, it } from 'vitest';
import type { BBoxVideoPx, KeypointVideoPx } from '../src/contracts/detections';
import { OverlayRenderer } from '../src/render/OverlayRenderer';

type Call =
  | { name: 'clearRect'; args: [number, number, number, number] }
  | { name: 'strokeRect'; args: [number, number, number, number] }
  | { name: 'fillText'; args: [string, number, number] }
  | { name: 'beginPath'; args: [] }
  | { name: 'moveTo'; args: [number, number] }
  | { name: 'lineTo'; args: [number, number] }
  | { name: 'stroke'; args: [] }
  | { name: 'arc'; args: [number, number, number, number, number] }
  | { name: 'fill'; args: [] };

function createMockContext(canvasW = 640, canvasH = 480): {
  ctx: CanvasRenderingContext2D;
  calls: Call[];
} {
  const calls: Call[] = [];
  const ctx = {
    canvas: { width: canvasW, height: canvasH },
    clearRect: (x: number, y: number, w: number, h: number) => {
      calls.push({ name: 'clearRect', args: [x, y, w, h] });
    },
    strokeRect: (x: number, y: number, w: number, h: number) => {
      calls.push({ name: 'strokeRect', args: [x, y, w, h] });
    },
    fillText: (text: string, x: number, y: number) => {
      calls.push({ name: 'fillText', args: [text, x, y] });
    },
    beginPath: () => {
      calls.push({ name: 'beginPath', args: [] });
    },
    moveTo: (x: number, y: number) => {
      calls.push({ name: 'moveTo', args: [x, y] });
    },
    lineTo: (x: number, y: number) => {
      calls.push({ name: 'lineTo', args: [x, y] });
    },
    stroke: () => {
      calls.push({ name: 'stroke', args: [] });
    },
    arc: (x: number, y: number, r: number, start: number, end: number) => {
      calls.push({ name: 'arc', args: [x, y, r, start, end] });
    },
    fill: () => {
      calls.push({ name: 'fill', args: [] });
    },
  };

  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

function createTransformStub() {
  const rectCalls: BBoxVideoPx[] = [];
  const pointCalls: KeypointVideoPx[] = [];

  return {
    transform: {
      rectVideoPxToCanvasPx: (rect: BBoxVideoPx) => {
        rectCalls.push(rect);
        return { x: 100, y: 110, w: 120, h: 140 };
      },
      videoPxToCanvasPx: (point: KeypointVideoPx) => {
        pointCalls.push(point);
        return { x: point.x + 1000, y: point.y + 2000 };
      },
    },
    rectCalls,
    pointCalls,
  };
}

describe('OverlayRenderer', () => {
  it('clear() calls clearRect with full canvas dimensions', () => {
    const { ctx, calls } = createMockContext(320, 200);
    const { transform } = createTransformStub();
    const renderer = new OverlayRenderer(ctx, transform);

    renderer.clear();

    expect(calls).toContainEqual({ name: 'clearRect', args: [0, 0, 320, 200] });
  });

  it('drawFaces() maps bbox via transform then calls strokeRect with mapped coordinates', () => {
    const { ctx, calls } = createMockContext();
    const { transform, rectCalls } = createTransformStub();
    const renderer = new OverlayRenderer(ctx, transform);

    renderer.drawFaces([{ bbox: { x: 1, y: 2, w: 3, h: 4 } }]);

    expect(rectCalls).toEqual([{ x: 1, y: 2, w: 3, h: 4 }]);
    expect(calls).toContainEqual({ name: 'strokeRect', args: [100, 110, 120, 140] });
  });

  it('drawFaces() renders face keypoints when provided', () => {
    const { ctx, calls } = createMockContext();
    const { transform, pointCalls } = createTransformStub();
    const renderer = new OverlayRenderer(ctx, transform);

    renderer.drawFaces([{ bbox: { x: 1, y: 2, w: 3, h: 4 }, keypoints: [{ x: 10, y: 20 }] }]);

    expect(pointCalls).toEqual([{ x: 10, y: 20 }]);
    const arcCalls = calls.filter((c): c is Extract<Call, { name: 'arc' }> => c.name === 'arc');
    expect(arcCalls).toHaveLength(1);
    expect(arcCalls[0].args[0]).toBe(1010);
    expect(arcCalls[0].args[1]).toBe(2020);
  });

  it('drawHands() maps keypoints through transform, draws skeleton lines, and point primitives', () => {
    const { ctx, calls } = createMockContext();
    const { transform, pointCalls } = createTransformStub();
    const renderer = new OverlayRenderer(ctx, transform);

    const keypoints = Array.from({ length: 21 }, (_, i) => ({ x: i * 10, y: i * 5 }));
    renderer.drawHands([{ keypoints }]);

    expect(pointCalls).toEqual(keypoints);

    const arcCalls = calls.filter((c): c is Extract<Call, { name: 'arc' }> => c.name === 'arc');
    expect(arcCalls).toHaveLength(21);
    expect(calls.filter((c) => c.name === 'fill')).toHaveLength(21);
    expect(calls.filter((c) => c.name === 'moveTo')).toHaveLength(21);
    expect(calls.filter((c) => c.name === 'lineTo')).toHaveLength(21);
    expect(calls.filter((c) => c.name === 'stroke')).toHaveLength(21);
  });

  it('delegates mirror/letterbox behavior to transform and does not do coordinate math itself', () => {
    const { ctx, calls } = createMockContext();
    const transform = {
      rectVideoPxToCanvasPx: () => ({ x: 432.1, y: 210.5, w: 87.25, h: 42.75 }),
      videoPxToCanvasPx: () => ({ x: 999.9, y: 888.8 }),
    };
    const renderer = new OverlayRenderer(ctx, transform);

    renderer.drawFaces([{ bbox: { x: 11, y: 22, w: 33, h: 44 } }]);
    renderer.drawHands([{ keypoints: [{ x: 1, y: 2 }] }]);

    expect(calls).toContainEqual({ name: 'strokeRect', args: [432.1, 210.5, 87.25, 42.75] });
    expect(calls).toContainEqual({
      name: 'arc',
      args: [999.9, 888.8, 2, 0, Math.PI * 2],
    });
  });

  it('drawStats() writes text when stats are provided', () => {
    const { ctx, calls } = createMockContext();
    const { transform } = createTransformStub();
    const renderer = new OverlayRenderer(ctx, transform);

    renderer.drawStats({ fps: 59.94, faceMs: 6.4, handMs: 3.2 });

    const textCalls = calls.filter((c): c is Extract<Call, { name: 'fillText' }> => c.name === 'fillText');
    expect(textCalls.length).toBeGreaterThan(0);
  });
});
