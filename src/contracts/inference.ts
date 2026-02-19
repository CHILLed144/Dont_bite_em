import type { FaceDetection, HandDetection } from './detections';

export type InferenceError = {
  kind: 'face' | 'hand';
  atMs: number;
  message: string;
};

export type FaceInferenceSnapshot = {
  present: boolean;
  faces: FaceDetection[];
  // Temporary compatibility alias while callers migrate from `data`.
  data?: FaceDetection[];
  ranAtMs: number;
  latencyMs: number;
};

export type HandInferenceSnapshot = {
  hands: HandDetection[];
  // Temporary compatibility alias while callers migrate from `data`.
  data?: HandDetection[];
  ranAtMs: number;
  latencyMs: number;
};

export type InferenceSnapshot = {
  face?: FaceInferenceSnapshot;
  hand?: HandInferenceSnapshot;
  errors: InferenceError[];
};
