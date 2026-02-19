export type BBoxVideoPx = { x: number; y: number; w: number; h: number };

export type KeypointVideoPx = { x: number; y: number; name?: string };

export type FaceDetection = {
  bbox: BBoxVideoPx;
  score?: number;
  landmarks?: KeypointVideoPx[];
};

export type HandDetection = {
  keypoints: KeypointVideoPx[];
};

export type FaceDetectionResult = {
  present: boolean;
  faces: FaceDetection[];
};

export type HandDetectionResult = {
  hands: HandDetection[];
};
