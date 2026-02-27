import type { FaceDetection } from '../contracts';

export function primaryFace(faces: FaceDetection[]): FaceDetection | null {
  if (faces.length === 0) {
    return null;
  }

  // ViewportDebug and Demo snapshot selection currently match; keep this shared copy.
  const scoredFaces = faces.filter((face) => typeof face.score === 'number');
  if (scoredFaces.length === 0) {
    return faces[0];
  }

  return scoredFaces.reduce((best, face) => ((face.score ?? 0) > (best.score ?? 0) ? face : best), scoredFaces[0]);
}
