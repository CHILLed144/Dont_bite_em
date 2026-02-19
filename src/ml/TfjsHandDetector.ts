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
  nodeName?: string;
  tagName?: string;
};

const DEFAULT_CONFIG: Required<Pick<TfjsHandDetectorConfig, 'maxHands' | 'runtime' | 'modelType'>> = {
  maxHands: 2,
  runtime: 'tfjs',
  modelType: 'full',
};

export class TfjsHandDetector {
  private config: TfjsHandDetectorConfig;

  private detector?: TfjsModelHandDetector;

  private loadPromise?: Promise<void>;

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

    const rawHands = await model.estimateHands(video as never, {
      flipHorizontal: false,
      staticImageMode: false,
    });

    const hands = rawHands.map((hand) => this.toCanonicalHand(hand, video));
    return { hands };
  }

  dispose(): void {
    this.detector?.dispose();
    this.detector = undefined;
    this.loadPromise = undefined;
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
    const rawKeypoints = Array.isArray(hand.keypoints) ? hand.keypoints : [];
    const canonicalKeypoints: KeypointVideoPx[] = [];

    for (const rawKeypoint of rawKeypoints) {
      const x = this.toFiniteNumber((rawKeypoint as { x?: unknown }).x);
      const y = this.toFiniteNumber((rawKeypoint as { y?: unknown }).y);
      if (x === null || y === null) {
        continue;
      }

      const isNormalized = x >= 0 && x <= 1 && y >= 0 && y <= 1;
      const name = (rawKeypoint as { name?: unknown }).name;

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
