import { OverlayRenderer } from '../../render/OverlayRenderer';
import { createViewportTransform } from '../../render/ViewportTransform';
import type { ViewportMetrics } from '../../ui/ViewportManager';
import { buildFakeOverlayScene } from './fakeOverlayScene';

type FakeOverlayControllerArgs = {
  canvasEl: HTMLCanvasElement;
  drawBase: (metrics: ViewportMetrics) => void;
};

export type FakeOverlayController = {
  setMetrics: (metrics: ViewportMetrics | null) => void;
  setEnabled: (enabled: boolean) => void;
  dispose: () => void;
};

export function createFakeOverlayController(args: FakeOverlayControllerArgs): FakeOverlayController {
  const { canvasEl, drawBase } = args;
  const ctx = canvasEl.getContext('2d');

  let metrics: ViewportMetrics | null = null;
  let enabled = false;
  let renderer: OverlayRenderer | null = null;
  let rafId: number | null = null;

  const stopLoop = (): void => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const syncRenderer = (): void => {
    if (!ctx || !metrics) {
      renderer = null;
      return;
    }

    const transform = createViewportTransform({
      videoW: metrics.videoW,
      videoH: metrics.videoH,
      canvasW: metrics.canvasW,
      canvasH: metrics.canvasH,
      opts: { mirrorX: metrics.mirrorX, fit: 'contain' },
    });

    if (renderer) {
      renderer.setTransform(transform);
    } else {
      renderer = new OverlayRenderer(ctx, transform);
    }
  };

  const drawFrame = (): void => {
    if (!enabled || !metrics) {
      return;
    }

    drawBase(metrics);

    if (renderer) {
      const scene = buildFakeOverlayScene(metrics);
      renderer.drawFaces(scene.faces, { showScores: true, showLandmarkNames: true });
      renderer.drawHands(scene.hands);
    }
  };

  const tick = (): void => {
    if (!enabled) {
      return;
    }

    drawFrame();
    rafId = requestAnimationFrame(tick);
  };

  const restartLoop = (): void => {
    stopLoop();
    if (enabled && metrics) {
      tick();
    }
  };

  return {
    setMetrics(nextMetrics: ViewportMetrics | null): void {
      metrics = nextMetrics;
      syncRenderer();

      if (!metrics) {
        stopLoop();
        ctx?.clearRect(0, 0, canvasEl.width, canvasEl.height);
        return;
      }

      if (enabled) {
        restartLoop();
      }
    },

    setEnabled(nextEnabled: boolean): void {
      enabled = nextEnabled;
      if (!enabled) {
        stopLoop();
        if (metrics) {
          drawBase(metrics);
        } else {
          ctx?.clearRect(0, 0, canvasEl.width, canvasEl.height);
        }
        return;
      }

      restartLoop();
    },

    dispose(): void {
      enabled = false;
      stopLoop();
    },
  };
}

