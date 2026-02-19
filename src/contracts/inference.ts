import type { FaceDetection, HandDetection } from './detections';

export type InferenceError = {
  kind: 'face' | 'hand';
  atMs: number;
  message: string;
};

export type FaceInferenceSnapshot = {
  present: boolean;
  faces: FaceDetection[];
  ranAtMs: number;
  latencyMs: number;
};

export type HandInferenceSnapshot = {
  hands: HandDetection[];
  ranAtMs: number;
  latencyMs: number;
};

export type InferenceSnapshot = {
  face?: FaceInferenceSnapshot;
  hand?: HandInferenceSnapshot;
  errors: InferenceError[];
};
