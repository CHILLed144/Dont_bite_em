import type { FaceDetection, HandDetection } from '../contracts';
import type { ViewportMetrics } from '../ui/viewportMetrics';
import type { CameraService } from '../services/cameraService';
import type { VideoPreviewBinder } from '../services/videoPreviewBinder';
import type { ViewportManager } from '../ui/ViewportManager';
import type { PreWarmHandle } from './preWarm';

export type Face = FaceDetection;
export type Hand = HandDetection;

export interface ExternalInfra {
  cameraService: CameraService;
  videoPreviewBinder: VideoPreviewBinder;
  viewportManager: ViewportManager;
}

export interface EngineConfig {
  camera: {
    facingMode: string;
    width: number;
    height: number;
    frameRate: number;
    audio: boolean;
  };
  warmUp: boolean;
  hand: boolean;
  infra?: ExternalInfra;
  preWarm?: PreWarmHandle;
}

export interface FrameResult {
  faces: Face[];
  hands: Hand[] | null;
  metrics: ViewportMetrics | null;
  tickIndex: number;
  timestamp: number;
}

export interface ModelStatus {
  face: 'loading' | 'ready' | 'error';
  hand: 'loading' | 'ready' | 'error' | 'disabled';
}

export interface EngineCallbacks {
  onFrame: (result: FrameResult) => void;
  onModelStatusChange: (status: ModelStatus) => void;
  onVideoReady: () => void;
  onError: (err: Error) => void;
}

export interface DetectionEngine {
  start(video: HTMLVideoElement): Promise<void>;
  stop(): void;
  dispose(): void;
  getLatest(): FrameResult | null;
  getModelStatus(): ModelStatus;
}
