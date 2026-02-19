import { describe, expect, it } from 'vitest';
import { buildFakeOverlayScene } from '../src/features/viewportDebug/fakeOverlayScene';
import type { ViewportMetrics } from '../src/ui/ViewportManager';

function createMetrics(overrides: Partial<ViewportMetrics> = {}): ViewportMetrics {
  return {
    videoW: 1000,
    videoH: 500,
    canvasCssW: 1000,
    canvasCssH: 500,
    canvasW: 1000,
    canvasH: 500,
    dpr: 1,
    mirrorX: false,
    ...overrides,
  };
}

describe('buildFakeOverlayScene', () => {
  it('builds face bbox in video-pixel coordinates from required proportions', () => {
    const metrics = createMetrics({ videoW: 640, videoH: 480 });
    const scene = buildFakeOverlayScene(metrics);

    expect(scene.faces).toHaveLength(1);
    expect(scene.faces[0].bbox).toEqual({
      x: 0.2 * 640,
      y: 0.2 * 480,
      w: 0.4 * 640,
      h: 0.4 * 480,
    });
    expect(scene.faces[0].score).toBe(0.98);
  });

  it('includes face keypoints at 4 corners and mouth center of the fake face bbox', () => {
    const metrics = createMetrics({ videoW: 200, videoH: 100 });
    const scene = buildFakeOverlayScene(metrics);

    const keypoints = scene.faces[0].keypoints ?? [];
    expect(keypoints).toHaveLength(5);
    expect(keypoints).toEqual([
      { x: 40, y: 20, name: 'tl' },
      { x: 120, y: 20, name: 'tr' },
      { x: 40, y: 60, name: 'bl' },
      { x: 120, y: 60, name: 'br' },
      { x: 80, y: 48, name: 'mouth_center' },
    ]);
  });

  it('includes 5 hand keypoints positioned relative to fake face bbox', () => {
    const metrics = createMetrics({ videoW: 500, videoH: 250 });
    const scene = buildFakeOverlayScene(metrics);

    expect(scene.hands).toHaveLength(1);
    expect(scene.hands[0].keypoints).toHaveLength(5);

    const [first] = scene.hands[0].keypoints;
    expect(first).toEqual({
      x: 0.2 * 500 + 0.4 * 500 * 0.75,
      y: 0.2 * 250 + 0.4 * 250 * 0.15,
    });
  });
});
