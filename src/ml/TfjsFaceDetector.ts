import '@tensorflow/tfjs-backend-webgl';

import {
  createDetector,
  SupportedModels,
  type Face as TfjsFace,
  type FaceDetector as TfjsModelFaceDetector,
  type MediaPipeFaceDetectorMediaPipeModelConfig,
  type MediaPipeFaceDetectorTfjsModelConfig,
} from '@tensorflow-models/face-detection';

export type FaceBox = { x: number; y: number; w: number; h: number };

export type FaceDetection = {
  bbox: FaceBox;
  score?: number;
};

export type FaceDetectionResult = {
  present: boolean;
  faces: FaceDetection[];
};

export type TfjsFaceDetectorConfig = {
  maxFaces?: number;
  scoreThreshold?: number;
  runtime?: 'tfjs' | 'mediapipe';
  modelType?: 'short' | 'full';
  detectorModelUrl?: string;
  solutionPath?: string;
};

type VideoLikeFrame = {
  videoWidth: number;
  videoHeight: number;
  nodeName?: string;
  tagName?: string;
};

const DEFAULT_CONFIG: Required<Pick<TfjsFaceDetectorConfig, 'maxFaces' | 'scoreThreshold' | 'runtime' | 'modelType'>> = {
  maxFaces: 1,
  scoreThreshold: 0.5,
  runtime: 'tfjs',
  modelType: 'short',
};

export class TfjsFaceDetector {
  private config: TfjsFaceDetectorConfig;

  private detector?: TfjsModelFaceDetector;

  private loadPromise?: Promise<void>;

  constructor(config?: TfjsFaceDetectorConfig) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  async load(config?: TfjsFaceDetectorConfig): Promise<void> {
    if (config) {
      this.config = { ...this.config, ...config };
    }

    if (this.detector) {
      return;
    }

    if (this.loadPromise) {
      return this.loadPromise;
    }

    this.loadPromise = (async () => {
      const modelConfig = this.buildModelConfig();
      this.detector = await createDetector(SupportedModels.MediaPipeFaceDetector, modelConfig);
    })();

    try {
      await this.loadPromise;
    } finally {
      this.loadPromise = undefined;
    }
  }

  async detect(frame: unknown): Promise<FaceDetectionResult> {
    const video = this.asVideoFrame(frame);

    if (video.videoWidth === 0 || video.videoHeight === 0) {
      return { present: false, faces: [] };
    }

    if (!this.detector) {
      await this.load();
    }

    const model = this.detector;
    if (!model) {
      throw new Error('TfjsFaceDetector failed to initialize the face model.');
    }

    const rawFaces = await model.estimateFaces(video as never, { flipHorizontal: false });
    const faces = rawFaces
      .map((face) => this.toCanonicalFace(face))
      .filter((face): face is FaceDetection => face !== null);

    return {
      present: faces.length > 0,
      faces,
    };
  }

  dispose(): void {
    this.detector?.dispose();
    this.detector = undefined;
    this.loadPromise = undefined;
  }

  private buildModelConfig(): MediaPipeFaceDetectorMediaPipeModelConfig | MediaPipeFaceDetectorTfjsModelConfig {
    const {
      runtime = DEFAULT_CONFIG.runtime,
      modelType = DEFAULT_CONFIG.modelType,
      maxFaces = DEFAULT_CONFIG.maxFaces,
      detectorModelUrl,
      solutionPath,
    } = this.config;

    // Defaulting to tfjs avoids extra MediaPipe asset hosting setup in many environments.
    if (runtime === 'tfjs') {
      return {
        runtime: 'tfjs',
        modelType,
        maxFaces,
        ...(detectorModelUrl ? { detectorModelUrl } : {}),
      };
    }

    return {
      runtime: 'mediapipe',
      modelType,
      maxFaces,
      ...(solutionPath ? { solutionPath } : {}),
    };
  }

  private toCanonicalFace(face: TfjsFace): FaceDetection | null {
    const x = this.toFiniteNumber(face.box.xMin);
    const y = this.toFiniteNumber(face.box.yMin);
    const w = this.toFiniteNumber(face.box.width);
    const h = this.toFiniteNumber(face.box.height);

    if (x === null || y === null || w === null || h === null) {
      return null;
    }

    const score = this.extractScore(face);
    const threshold = this.config.scoreThreshold ?? DEFAULT_CONFIG.scoreThreshold;

    if (score !== undefined && score < threshold) {
      return null;
    }

    return {
      bbox: { x, y, w, h },
      ...(score !== undefined ? { score } : {}),
    };
  }

  private extractScore(face: TfjsFace): number | undefined {
    const rawScore = (face as { score?: unknown }).score;

    if (Array.isArray(rawScore)) {
      const first = rawScore[0];
      return typeof first === 'number' && Number.isFinite(first) ? first : undefined;
    }

    return typeof rawScore === 'number' && Number.isFinite(rawScore) ? rawScore : undefined;
  }

  private toFiniteNumber(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  private asVideoFrame(frame: unknown): VideoLikeFrame {
    if (typeof HTMLVideoElement !== 'undefined' && frame instanceof HTMLVideoElement) {
      return frame;
    }

    if (
      typeof frame === 'object' &&
      frame !== null &&
      this.hasVideoTag(frame) &&
      typeof (frame as VideoLikeFrame).videoWidth === 'number' &&
      typeof (frame as VideoLikeFrame).videoHeight === 'number'
    ) {
      return frame as VideoLikeFrame;
    }

    throw new TypeError(
      'TfjsFaceDetector.detect(frame) expects an HTMLVideoElement-compatible video frame.',
    );
  }

  private hasVideoTag(frame: object): boolean {
    const nodeName = (frame as { nodeName?: unknown }).nodeName;
    const tagName = (frame as { tagName?: unknown }).tagName;
    return nodeName === 'VIDEO' || tagName === 'VIDEO';
  }
}
