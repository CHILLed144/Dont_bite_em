import type { ViewportMetrics } from '../../ui/ViewportManager';

type OverlayPoint = { x: number; y: number; name?: string };
type OverlayFace = {
  bbox: { x: number; y: number; w: number; h: number };
  score?: number;
  landmarks?: OverlayPoint[];
};
type OverlayHand = { keypoints: OverlayPoint[] };

export type FakeOverlayScene = {
  faces: OverlayFace[];
  hands: OverlayHand[];
};

export function buildFakeOverlayScene(metrics: ViewportMetrics): FakeOverlayScene {
  const faceX = 0.2 * metrics.videoW;
  const faceY = 0.2 * metrics.videoH;
  const faceW = 0.4 * metrics.videoW;
  const faceH = 0.4 * metrics.videoH;

  const landmarks = [
    { x: faceX, y: faceY, name: 'tl' },
    { x: faceX + faceW, y: faceY, name: 'tr' },
    { x: faceX, y: faceY + faceH, name: 'bl' },
    { x: faceX + faceW, y: faceY + faceH, name: 'br' },
    { x: faceX + faceW / 2, y: faceY + faceH / 2, name: 'c' },
  ];

  return {
    faces: [{ bbox: { x: faceX, y: faceY, w: faceW, h: faceH }, score: 0.98, landmarks }],
    hands: [
      {
        keypoints: [
          { x: faceX + faceW * 0.75, y: faceY + faceH * 0.15 },
          { x: faceX + faceW * 0.85, y: faceY + faceH * 0.25 },
          { x: faceX + faceW * 0.95, y: faceY + faceH * 0.35 },
          { x: faceX + faceW * 0.8, y: faceY + faceH * 0.45 },
          { x: faceX + faceW * 0.9, y: faceY + faceH * 0.55 },
        ],
      },
    ],
  };
}

