import '@tensorflow/tfjs-backend-webgl';

import {
  createDetector,
  SupportedModels,
  type Hand as TfjsHand,
  type HandDetector as TfjsModelHandDetector,
  type MediaPipeHandsMediaPipeModelConfig,
  type MediaPipeHandsTfjsModelConfig,
} from '@tensorflow-models/hand-pose-detection';
import type { HandDetection, HandDetectionResult, KeypointVideoPx, VideoFrameSource } from '../contracts';
import { createDebugLogger } from '../runtime/debugLogger';

export type TfjsHandDetectorConfig = {
  maxHands?: number;
  runtime?: 'tfjs' | 'mediapipe';
  modelType?: 'lite' | 'full';
  detectorModelUrl?: string;
  landmarkModelUrl?: string;
  solutionPath?: string;
};

type FrameSize = { videoWidth: number; videoHeight: number };
type VideoLikeFrame = {
  videoWidth: number;
  videoHeight: number;
  width?: number;
  height?: number;
  nodeName?: string;
  tagName?: string;
};

const DEFAULT_CONFIG: Required<Pick<TfjsHandDetectorConfig, 'maxHands' | 'runtime' | 'modelType'>> = {
  maxHands: 2,
  runtime: 'tfjs',
  modelType: 'full',
};
const logger = createDebugLogger('TfjsHandDetector');

export class TfjsHandDetector {
  private config: TfjsHandDetectorConfig;

  private detector?: TfjsModelHandDetector;

  private loadPromise?: Promise<void>;
  private debugFrameCount = 0;
  private scratchCanvas: HTMLCanvasElement | null = null;
  private scratchCtx: CanvasRenderingContext2D | null = null;

  constructor(config?: TfjsHandDetectorConfig) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  async load(config?: TfjsHandDetectorConfig): Promise<void> {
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
      this.detector = await createDetector(SupportedModels.MediaPipeHands, this.buildModelConfig());
    })();

    try {
      await this.loadPromise;
    } finally {
      this.loadPromise = undefined;
    }
  }

  async detect(frame: VideoFrameSource): Promise<HandDetectionResult> {
    const video = this.asVideoFrame(frame);

    if (video.videoWidth === 0 || video.videoHeight === 0) {
      return { hands: [] };
    }

    if (!this.detector) {
      await this.load();
    }

    const model = this.detector;
    if (!model) {
      throw new Error('TfjsHandDetector failed to initialize the hand model.');
    }

    const modelInput = this.toModelInput(video);
    const rawHands = await model.estimateHands(modelInput as never, {
      flipHorizontal: false,
      staticImageMode: false,
    });

    const hands = rawHands.map((hand) => this.toCanonicalHand(hand, video));
    this.debugFrameCount += 1;
    if (rawHands.length > 0) {
      const firstRaw = rawHands[0] as unknown as Record<string, unknown>;
      const rawKeypoints = Array.isArray(firstRaw.keypoints) ? firstRaw.keypoints : undefined;
      const rawLandmarks = Array.isArray(firstRaw.landmarks) ? firstRaw.landmarks : undefined;
      const samplePoint = (rawKeypoints?.[0] ?? rawLandmarks?.[0]) as unknown;
      const totalMappedKeypoints = hands.reduce((sum, hand) => sum + hand.keypoints.length, 0);
      const shouldLog = this.debugFrameCount % 10 === 0 || totalMappedKeypoints === 0;

      if (shouldLog) {
        logger.debug({
          frame: this.debugFrameCount,
          rawHands: rawHands.length,
          mappedHands: hands.length,
          mappedKeypoints: totalMappedKeypoints,
          firstRawKeys: Object.keys(firstRaw).slice(0, 10),
          firstRawKeypointsLen: rawKeypoints?.length ?? null,
          firstRawLandmarksLen: rawLandmarks?.length ?? null,
          samplePointType: Array.isArray(samplePoint) ? 'array' : typeof samplePoint,
          samplePointPreview:
            samplePoint && typeof samplePoint === 'object' && !Array.isArray(samplePoint)
              ? {
                  x: (samplePoint as { x?: unknown; X?: unknown }).x ?? (samplePoint as { X?: unknown }).X ?? null,
                  y: (samplePoint as { y?: unknown; Y?: unknown }).y ?? (samplePoint as { Y?: unknown }).Y ?? null,
                  name: (samplePoint as { name?: unknown }).name ?? null,
                }
              : Array.isArray(samplePoint)
                ? samplePoint.slice(0, 4)
                : samplePoint ?? null,
        });
      }
    }
    return { hands };
  }

  dispose(): void {
    this.detector?.dispose();
    this.detector = undefined;
    this.loadPromise = undefined;
    this.scratchCanvas = null;
    this.scratchCtx = null;
  }

  private buildModelConfig(): MediaPipeHandsMediaPipeModelConfig | MediaPipeHandsTfjsModelConfig {
    const {
      runtime = DEFAULT_CONFIG.runtime,
      maxHands = DEFAULT_CONFIG.maxHands,
      modelType = DEFAULT_CONFIG.modelType,
      detectorModelUrl,
      landmarkModelUrl,
      solutionPath,
    } = this.config;

    if (runtime === 'tfjs') {
      return {
        runtime: 'tfjs',
        maxHands,
        modelType,
        ...(detectorModelUrl ? { detectorModelUrl } : {}),
        ...(landmarkModelUrl ? { landmarkModelUrl } : {}),
      };
    }

    return {
      runtime: 'mediapipe',
      maxHands,
      modelType,
      ...(solutionPath ? { solutionPath } : {}),
    };
  }

  private toCanonicalHand(hand: TfjsHand, frameSize: FrameSize): HandDetection {
    return {
      keypoints: this.toCanonicalKeypoints(hand, frameSize),
    };
  }

  private toCanonicalKeypoints(hand: TfjsHand, frameSize: FrameSize): KeypointVideoPx[] {
    const rawKeypoints = this.resolveRawKeypoints(hand);
    const canonicalKeypoints: KeypointVideoPx[] = [];

    for (const rawKeypoint of rawKeypoints) {
      const parsed = this.parseRawKeypoint(rawKeypoint);
      if (!parsed) {
        continue;
      }

      const { x, y, name } = parsed;
      if (x === null || y === null) {
        continue;
      }

      const isNormalized = x >= 0 && x <= 1 && y >= 0 && y <= 1;

      canonicalKeypoints.push({
        x: isNormalized ? x * frameSize.videoWidth : x,
        y: isNormalized ? y * frameSize.videoHeight : y,
        ...(typeof name === 'string' ? { name } : {}),
      });
    }

    return canonicalKeypoints;
  }

  private toFiniteNumber(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  private resolveRawKeypoints(hand: TfjsHand): unknown[] {
    const keypoints = (hand as { keypoints?: unknown }).keypoints;
    if (Array.isArray(keypoints)) {
      return keypoints;
    }

    const landmarks = (hand as { landmarks?: unknown }).landmarks;
    if (Array.isArray(landmarks)) {
      return landmarks;
    }

    return [];
  }

  private parseRawKeypoint(rawKeypoint: unknown): { x: number | null; y: number | null; name?: string } | null {
    if (Array.isArray(rawKeypoint)) {
      const x = this.toFiniteNumber(rawKeypoint[0]);
      const y = this.toFiniteNumber(rawKeypoint[1]);
      const maybeName = rawKeypoint[2];
      return {
        x,
        y,
        ...(typeof maybeName === 'string' ? { name: maybeName } : {}),
      };
    }

    if (typeof rawKeypoint !== 'object' || rawKeypoint === null) {
      return null;
    }

    const x = this.toFiniteNumber((rawKeypoint as { x?: unknown; X?: unknown }).x ?? (rawKeypoint as { X?: unknown }).X);
    const y = this.toFiniteNumber((rawKeypoint as { y?: unknown; Y?: unknown }).y ?? (rawKeypoint as { Y?: unknown }).Y);
    const name = (rawKeypoint as { name?: unknown }).name;

    return {
      x,
      y,
      ...(typeof name === 'string' ? { name } : {}),
    };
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

    throw new TypeError('TfjsHandDetector.detect(frame) expects an HTMLVideoElement-compatible video frame.');
  }

  private hasVideoTag(frame: object): boolean {
    const nodeName = (frame as { nodeName?: unknown }).nodeName;
    const tagName = (frame as { tagName?: unknown }).tagName;
    return nodeName === 'VIDEO' || tagName === 'VIDEO';
  }
}
