import type {
  FaceDetection,
  FaceInferenceSnapshot,
  HandInferenceSnapshot,
  InferenceSnapshot,
} from '../../../contracts';

function selectPrimaryFace(faces: FaceDetection[]): FaceDetection | undefined {
  if (faces.length === 0) {
    return undefined;
  }

  const scoredFaces = faces.filter((face) => typeof face.score === 'number');
  if (scoredFaces.length === 0) {
    return faces[0];
  }

  return scoredFaces.reduce(
    (best, face) => ((face.score ?? 0) > (best.score ?? 0) ? face : best),
    scoredFaces[0],
  );
}

export function toFaceSnapshot(
  face: InferenceSnapshot['face'] | undefined,
  nowMs: number,
): FaceInferenceSnapshot {
  if (!face) {
    return { present: false, faces: [], ranAtMs: nowMs, latencyMs: 0 };
  }

  const primary = selectPrimaryFace(face.faces);
  return {
    present: face.present && Boolean(primary),
    faces: primary ? [primary] : [],
    ranAtMs: face.ranAtMs,
    latencyMs: face.latencyMs,
  };
}

export function toHandSnapshot(
  hand: InferenceSnapshot['hand'] | undefined,
  nowMs: number,
): HandInferenceSnapshot {
  if (!hand) {
    return { hands: [], ranAtMs: nowMs, latencyMs: 0 };
  }

  return hand;
}
