import type { ViewportMetrics } from '../../ui/ViewportManager';
import type { FaceDetection, HandDetection, KeypointVideoPx } from '../../contracts/detections';

export type FakeOverlayScene = {
  faces: FaceDetection[];
  hands: HandDetection[];
};

export function buildFakeOverlayScene(metrics: ViewportMetrics): FakeOverlayScene {
  const faceX = 0.2 * metrics.videoW;
  const faceY = 0.2 * metrics.videoH;
  const faceW = 0.4 * metrics.videoW;
  const faceH = 0.4 * metrics.videoH;

  const keypoints: KeypointVideoPx[] = [
    { x: faceX, y: faceY, name: 'tl' },
    { x: faceX + faceW, y: faceY, name: 'tr' },
    { x: faceX, y: faceY + faceH, name: 'bl' },
    { x: faceX + faceW, y: faceY + faceH, name: 'br' },
    { x: faceX + faceW / 2, y: faceY + faceH * 0.7, name: 'mouth_center' },
  ];

  return {
    faces: [{ bbox: { x: faceX, y: faceY, w: faceW, h: faceH }, score: 0.98, keypoints }],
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
