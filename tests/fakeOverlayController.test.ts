import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeOverlayController } from '../src/features/viewportDebug/fakeOverlayController';
import type { ViewportMetrics } from '../src/ui/ViewportManager';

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

function createMockContext(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const ctx = {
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

function createMetrics(overrides: Partial<ViewportMetrics> = {}): ViewportMetrics {
  return {
    videoW: 100,
    videoH: 100,
    canvasCssW: 100,
    canvasCssH: 100,
    canvasW: 100,
    canvasH: 100,
    dpr: 1,
    mirrorX: false,
    ...overrides,
  };
}

describe('createFakeOverlayController', () => {
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancelRaf = globalThis.cancelAnimationFrame;

  const rafSpy = vi.fn(() => 123);
  const cancelRafSpy = vi.fn();

  beforeEach(() => {
    rafSpy.mockClear();
    cancelRafSpy.mockClear();
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      value: rafSpy,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'cancelAnimationFrame', {
      value: cancelRafSpy,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      value: originalRaf,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'cancelAnimationFrame', {
      value: originalCancelRaf,
      configurable: true,
      writable: true,
    });
  });

  it('clears canvas when metrics become null', () => {
    const { ctx, calls } = createMockContext();
    const canvas = {
      width: 320,
      height: 200,
      getContext: vi.fn(() => ctx),
    } as unknown as HTMLCanvasElement;

    const drawBase = vi.fn();
    const controller = createFakeOverlayController({ canvasEl: canvas, drawBase });

    controller.setMetrics(null);

    expect(calls).toContainEqual({ name: 'clearRect', args: [0, 0, 320, 200] });
    expect(drawBase).not.toHaveBeenCalled();
  });

  it('when enabled with metrics, draws base and fake overlay and schedules RAF', () => {
    const { ctx, calls } = createMockContext();
    const canvas = {
      width: 100,
      height: 100,
      getContext: vi.fn(() => ctx),
    } as unknown as HTMLCanvasElement;
    const drawBase = vi.fn();

    const controller = createFakeOverlayController({ canvasEl: canvas, drawBase });
    controller.setMetrics(createMetrics());
    controller.setEnabled(true);

    expect(drawBase).toHaveBeenCalledTimes(1);
    expect(rafSpy).toHaveBeenCalledTimes(1);

    const strokeRects = calls.filter((c): c is Extract<Call, { name: 'strokeRect' }> => c.name === 'strokeRect');
    expect(strokeRects).toHaveLength(1);
    expect(strokeRects[0].args).toEqual([20, 20, 40, 40]);

    const arcs = calls.filter((c) => c.name === 'arc');
    expect(arcs.length).toBeGreaterThan(0);
  });

  it('recomputes transform on metrics change while enabled', () => {
    const { ctx, calls } = createMockContext();
    const canvas = {
      width: 200,
      height: 100,
      getContext: vi.fn(() => ctx),
    } as unknown as HTMLCanvasElement;
    const controller = createFakeOverlayController({ canvasEl: canvas, drawBase: vi.fn() });

    controller.setMetrics(createMetrics({ canvasW: 100, canvasH: 100 }));
    controller.setEnabled(true);
    controller.setMetrics(createMetrics({ canvasW: 200, canvasH: 100 }));

    const strokeRects = calls.filter((c): c is Extract<Call, { name: 'strokeRect' }> => c.name === 'strokeRect');
    expect(strokeRects).toHaveLength(2);
    expect(strokeRects[0].args).toEqual([20, 20, 40, 40]);
    expect(strokeRects[1].args).toEqual([70, 20, 40, 40]);
  });

  it('stops RAF on disable and dispose', () => {
    const { ctx } = createMockContext();
    const canvas = {
      width: 100,
      height: 100,
      getContext: vi.fn(() => ctx),
    } as unknown as HTMLCanvasElement;
    const controller = createFakeOverlayController({ canvasEl: canvas, drawBase: vi.fn() });

    controller.setMetrics(createMetrics());
    controller.setEnabled(true);
    controller.setEnabled(false);
    controller.setEnabled(true);
    controller.dispose();

    expect(cancelRafSpy).toHaveBeenCalledWith(123);
    expect(cancelRafSpy).toHaveBeenCalledTimes(2);
  });
});
