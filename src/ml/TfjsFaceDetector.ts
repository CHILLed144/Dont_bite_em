import '@tensorflow/tfjs-backend-webgl';

import {
  createDetector,
  SupportedModels,
  type Face as TfjsFace,
  type FaceDetector as TfjsModelFaceDetector,
  type MediaPipeFaceDetectorMediaPipeModelConfig,
  type MediaPipeFaceDetectorTfjsModelConfig,
} from '@tensorflow-models/face-detection';
import type {
  BBoxVideoPx,
  FaceDetection,
  FaceDetectionResult,
  KeypointVideoPx,
  VideoFrameSource,
} from '../contracts';
import { createDebugLogger } from '../runtime/debugLogger';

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
  width?: number;
  height?: number;
  nodeName?: string;
  tagName?: string;
};
type FrameSize = { videoWidth: number; videoHeight: number };

const DEFAULT_CONFIG: Required<Pick<TfjsFaceDetectorConfig, 'maxFaces' | 'scoreThreshold' | 'runtime' | 'modelType'>> = {
  maxFaces: 1,
  scoreThreshold: 0.5,
  runtime: 'tfjs',
  modelType: 'short',
};
const logger = createDebugLogger('TfjsFaceDetector');

export class TfjsFaceDetector {
  private config: TfjsFaceDetectorConfig;

  private detector?: TfjsModelFaceDetector;

  private loadPromise?: Promise<void>;
  private debugFrameCount = 0;
  private scratchCanvas: HTMLCanvasElement | null = null;
  private scratchCtx: CanvasRenderingContext2D | null = null;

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

  async detect(frame: VideoFrameSource): Promise<FaceDetectionResult> {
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

    const modelInput = this.toModelInput(video);
    const rawFaces = await model.estimateFaces(modelInput as never, { flipHorizontal: false });
    const faces = rawFaces
      .map((face) =>
        this.toCanonicalFace(face, { videoWidth: video.videoWidth, videoHeight: video.videoHeight }),
      )
      .filter((face): face is FaceDetection => face !== null);
    this.debugFrameCount += 1;
    if (this.debugFrameCount % 15 === 0) {
      const firstRaw = rawFaces[0];
      const firstMapped = faces[0];
      const rawScore = firstRaw ? this.extractScore(firstRaw) : undefined;
      // Temporary debugging signal for TFJS->canonical mapping path in live camera runs.
      logger.debug({
        frame: this.debugFrameCount,
        rawFaces: rawFaces.length,
        mappedFaces: faces.length,
        firstRawBox: firstRaw?.box,
        firstRawKeypoints: firstRaw?.keypoints?.slice(0, 3),
        firstRawScore: rawScore,
        firstMappedBox: firstMapped?.bbox,
        inputSize: {
          width: (modelInput as { width?: unknown }).width,
          height: (modelInput as { height?: unknown }).height,
          videoWidth: video.videoWidth,
          videoHeight: video.videoHeight,
        },
        threshold: this.config.scoreThreshold ?? DEFAULT_CONFIG.scoreThreshold,
      });
    }

    return {
      present: faces.length > 0,
      faces,
    };
  }

  dispose(): void {
    this.detector?.dispose();
    this.detector = undefined;
    this.loadPromise = undefined;
    this.scratchCanvas = null;
    this.scratchCtx = null;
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

  private toCanonicalFace(
    face: TfjsFace,
    frameSize: FrameSize,
  ): FaceDetection | null {
    const canonicalBox = this.toCanonicalBox(face, frameSize);
    if (!canonicalBox) {
      return null;
    }

    const score = this.extractScore(face);
    const threshold = this.config.scoreThreshold ?? DEFAULT_CONFIG.scoreThreshold;

    if (score !== undefined && score < threshold) {
      return null;
    }

    const keypoints = this.toCanonicalKeypoints(face, frameSize);

    return {
      bbox: canonicalBox,
      ...(score !== undefined ? { score } : {}),
      ...(keypoints.length > 0 ? { keypoints } : {}),
    };
  }

  private toCanonicalBox(face: TfjsFace, frameSize: FrameSize): BBoxVideoPx | null {
    const x = this.toFiniteNumber(face.box.xMin);
    const y = this.toFiniteNumber(face.box.yMin);
    const width = this.toFiniteNumber(face.box.width);
    const height = this.toFiniteNumber(face.box.height);
    const xMax = this.toFiniteNumber(face.box.xMax);
    const yMax = this.toFiniteNumber(face.box.yMax);
    const w = width ?? (x !== null && xMax !== null ? xMax - x : null);
    const h = height ?? (y !== null && yMax !== null ? yMax - y : null);

    if (x !== null && y !== null && w !== null && h !== null && w > 0 && h > 0) {
      return this.denormalizeIfNeeded({ x, y, w, h }, frameSize);
    }

    const keypoints = Array.isArray(face.keypoints) ? face.keypoints : [];
    const keypointXs = keypoints
      .map((kp) => this.toFiniteNumber((kp as { x?: unknown }).x))
      .filter((value): value is number => value !== null);
    const keypointYs = keypoints
      .map((kp) => this.toFiniteNumber((kp as { y?: unknown }).y))
      .filter((value): value is number => value !== null);

    if (keypointXs.length === 0 || keypointYs.length === 0) {
      return null;
    }

    const minX = Math.min(...keypointXs);
    const maxX = Math.max(...keypointXs);
    const minY = Math.min(...keypointYs);
    const maxY = Math.max(...keypointYs);
    const keypointBox = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    if (keypointBox.w <= 0 || keypointBox.h <= 0) {
      return null;
    }

    return this.denormalizeIfNeeded(keypointBox, frameSize);
  }

  private denormalizeIfNeeded(box: BBoxVideoPx, frameSize: FrameSize): BBoxVideoPx {
    const isNormalized =
      box.x >= 0 &&
      box.y >= 0 &&
      box.w > 0 &&
      box.h > 0 &&
      box.x <= 1 &&
      box.y <= 1 &&
      box.w <= 1 &&
      box.h <= 1;

    if (!isNormalized) {
      return box;
    }

    return {
      x: box.x * frameSize.videoWidth,
      y: box.y * frameSize.videoHeight,
      w: box.w * frameSize.videoWidth,
      h: box.h * frameSize.videoHeight,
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

  private toCanonicalKeypoints(face: TfjsFace, frameSize: FrameSize): KeypointVideoPx[] {
    const rawKeypoints = Array.isArray(face.keypoints) ? face.keypoints : [];
    const canonicalKeypoints: KeypointVideoPx[] = [];

    for (const rawKeypoint of rawKeypoints) {
      const x = this.toFiniteNumber((rawKeypoint as { x?: unknown }).x);
      const y = this.toFiniteNumber((rawKeypoint as { y?: unknown }).y);
      if (x === null || y === null) {
        continue;
      }

      const isNormalized = x >= 0 && x <= 1 && y >= 0 && y <= 1;
      const canonicalPoint = {
        x: isNormalized ? x * frameSize.videoWidth : x,
        y: isNormalized ? y * frameSize.videoHeight : y,
      };
      const name = (rawKeypoint as { name?: unknown }).name;

      canonicalKeypoints.push({
        ...canonicalPoint,
        ...(typeof name === 'string' ? { name } : {}),
      });
    }

    return canonicalKeypoints;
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

  private toModelInput(video: VideoLikeFrame): VideoLikeFrame | HTMLCanvasElement {
    if (typeof document === 'undefined') {
      return {
        ...video,
        width: video.videoWidth,
        height: video.videoHeight,
      };
    }

    if (!this.scratchCanvas) {
      this.scratchCanvas = document.createElement('canvas');
      this.scratchCtx = this.scratchCanvas.getContext('2d');
    }
    if (!this.scratchCanvas || !this.scratchCtx) {
      return video;
    }

    if (this.scratchCanvas.width !== video.videoWidth || this.scratchCanvas.height !== video.videoHeight) {
      this.scratchCanvas.width = video.videoWidth;
      this.scratchCanvas.height = video.videoHeight;
    }
    this.scratchCtx.drawImage(
      video as unknown as CanvasImageSource,
      0,
      0,
      this.scratchCanvas.width,
      this.scratchCanvas.height,
    );
    return this.scratchCanvas;
  }
}
