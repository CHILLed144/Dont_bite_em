import { CameraService } from '../services/cameraService';
import { VideoPreviewBinder } from '../services/videoPreviewBinder';
import { ViewportManager } from '../ui/ViewportManager';
import { TfjsFaceDetector } from '../ml/TfjsFaceDetector';
import { TfjsHandDetector } from '../ml/TfjsHandDetector';
import { createInferenceController } from '../runtime/InferenceController';
import type { FaceDetector } from '../runtime/InferenceController';
import { InferenceScheduler } from '../runtime/inferenceScheduler';
import { ensureVideoReady } from './ensureVideoReady';
import { NoopHandDetector, SwitchableHandDetector } from './SwitchableDetector';
import type {
  DetectionEngine,
  EngineCallbacks,
  EngineConfig,
  FrameResult,
  ModelStatus,
} from './types';

function toError(err: unknown): Error {
  if (err instanceof Error) {
    return err;
  }

  return new Error(String(err));
}

function cloneStatus(status: ModelStatus): ModelStatus {
  return {
    face: status.face,
    hand: status.hand,
  };
}

function createViewportCanvas(): HTMLCanvasElement {
  if (typeof document !== 'undefined') {
    return document.createElement('canvas');
  }

  return {
    width: 0,
    height: 0,
    style: { width: '', height: '' },
  } as unknown as HTMLCanvasElement;
}

export function createDetectionEngine(
  config: EngineConfig,
  callbacks: EngineCallbacks,
): DetectionEngine {
  const ownsInfra = !config.infra;
  let running = false;
  let rafId: number | null = null;
  let inFlight = false;
  let tickIndex = 0;
  let latest: FrameResult | null = null;

  let cameraService: CameraService | null = null;
  let videoPreviewBinder: VideoPreviewBinder | null = null;
  let viewportManager: ViewportManager | null = null;
  let faceDetector: FaceDetector | null = null;
  let handDetector: TfjsHandDetector | null = null;
  let controller: ReturnType<typeof createInferenceController> | null = null;
  let handEnabled = false;

  const modelStatus: ModelStatus = {
    face: 'loading',
    hand: config.hand ? 'loading' : 'disabled',
  };

  const publishModelStatus = (): void => {
    callbacks.onModelStatusChange(cloneStatus(modelStatus));
  };

  const clearPreviewBinding = (): void => {
    if (!videoPreviewBinder) {
      return;
    }

    //this is definitely bad design
    const maybeWithClear = videoPreviewBinder as unknown as { clear?: () => void; detach?: () => void };
    if (typeof maybeWithClear.clear === 'function') {
      maybeWithClear.clear();
      return;
    }

    if (typeof maybeWithClear.detach === 'function') {
      maybeWithClear.detach();
    }
  };

  const disposeViewportManager = (): void => {
    if (!viewportManager) {
      return;
    }

    const maybeWithDispose = viewportManager as unknown as { dispose?: () => void; stop?: () => void };
    if (typeof maybeWithDispose.dispose === 'function') {
      maybeWithDispose.dispose();
      return;
    }

    if (typeof maybeWithDispose.stop === 'function') {
      maybeWithDispose.stop();
    }
  };

  const disposeController = (): void => {
    if (!controller) {
      return;
    }

    const maybeWithDispose = controller as unknown as { dispose?: () => void };
    if (typeof maybeWithDispose.dispose === 'function') {
      maybeWithDispose.dispose();
    }
  };

  const scheduleNextFrame = (video: HTMLVideoElement): void => {
    const runFrame = (): void => {
      if (!running || !controller) {
        return;
      }

      if (tickIndex < 3) {
        console.log('ENGINE:frame', tickIndex, 'rAF fired', performance.now());
      }

      if (inFlight) {
        rafId = requestAnimationFrame(runFrame);
        return;
      }

      inFlight = true;
      const activeController = controller;
      const nowMs = performance.now();
      void activeController
        .tick(nowMs, video)
        .then(() => {
          if (!running || !controller) {
            return;
          }

          const latestInference = activeController.getLatest();
          if (tickIndex < 3) {
            console.log(
              'ENGINE:frame',
              tickIndex,
              'tick done',
              'faces:',
              latestInference.face?.faces.length ?? 0,
              performance.now(),
            );
          }
          const frameResult: FrameResult = {
            faces: latestInference.face?.faces ?? [],
            hands: handEnabled ? (latestInference.hand?.hands ?? []) : null,
            metrics: viewportManager?.getMetrics() ?? null,
            tickIndex,
            timestamp: performance.now(),
          };
          tickIndex += 1;
          latest = frameResult;
          callbacks.onFrame(frameResult);
        })
        .catch((error: unknown) => {
          callbacks.onError(toError(error));
        })
        .finally(() => {
          inFlight = false;
        });

      rafId = requestAnimationFrame(runFrame);
    };

    rafId = requestAnimationFrame(runFrame);
  };

  return {
    async start(video: HTMLVideoElement): Promise<void> {
      console.log('ENGINE:start() entered', performance.now());
      this.stop();

      tickIndex = 0;
      latest = null;
      handEnabled = false;
      modelStatus.face = 'loading';
      modelStatus.hand = config.hand ? 'loading' : 'disabled';

      if (config.infra) {
        cameraService = config.infra.cameraService;
        videoPreviewBinder = config.infra.videoPreviewBinder;
        viewportManager = config.infra.viewportManager;
      } else {
        cameraService = new CameraService();
        videoPreviewBinder = new VideoPreviewBinder(cameraService, video);

        console.log('ENGINE:camera.start() calling', performance.now());
        try {
          await cameraService.start({
            facingMode: config.camera.facingMode as 'user' | 'environment',
            width: config.camera.width,
            height: config.camera.height,
            frameRate: config.camera.frameRate,
            audio: config.camera.audio,
          });
          console.log('ENGINE:camera.start() done', performance.now());
        } catch (error) {
          callbacks.onError(toError(error));
          return;
        }

        videoPreviewBinder.attach();

        viewportManager = new ViewportManager({
          videoEl: video,
          canvasEl: createViewportCanvas(),
        });
        viewportManager.start();
      }

      let nextFaceDetector: FaceDetector | null = null;
      const loadFaceDetector = (): Promise<FaceDetector> => {
        if (config.preWarm) {
          return config.preWarm.result.then((preWarmResult) => preWarmResult.faceDetector);
        }

        const detector = new TfjsFaceDetector({ runtime: 'tfjs', maxFaces: 2, scoreThreshold: 0.5 });
        return detector.load().then(() => detector);
      };
      try {
        console.log('ENGINE:ensureVideoReady calling', performance.now());
        console.log('ENGINE:face.load() calling', performance.now());
        const results = await Promise.all([
          ensureVideoReady(video).then(() => {
            console.log('ENGINE:ensureVideoReady done', performance.now());
          }),
          loadFaceDetector().then((detector) => {
            console.log('ENGINE:face.load() done', performance.now());
            return detector;
          }),
        ]);
        nextFaceDetector = results[1];
      } catch (error) {
        modelStatus.face = 'error';
        publishModelStatus();
        callbacks.onError(toError(error));
        return;
      }
      if (!nextFaceDetector) {
        modelStatus.face = 'error';
        publishModelStatus();
        callbacks.onError(new Error('Failed to initialize face detector.'));
        return;
      }
      faceDetector = nextFaceDetector;
      callbacks.onVideoReady();

      modelStatus.face = 'ready';
      publishModelStatus();

      if (config.warmUp && video.videoWidth > 0) {
        await faceDetector.detect(video).then(() => undefined).catch(() => undefined);
      }

      const switchableHand = new SwitchableHandDetector(new NoopHandDetector());
      const scheduler = new InferenceScheduler({ faceFps: 12, handFps: 6, faceGraceMs: 500 });
      controller = createInferenceController({
        scheduler,
        faceDetector,
        handDetector: switchableHand,
      });

      console.log('ENGINE:loop starting', performance.now());
      running = true;
      scheduleNextFrame(video);

      if (!config.hand) {
        return;
      }

      const tfjsHand = new TfjsHandDetector({ runtime: 'tfjs', maxHands: 2, modelType: 'full' });
      handDetector = tfjsHand;
      console.log('ENGINE:hand.load() calling', performance.now());
      void tfjsHand
        .load()
        .then(() => {
          if (!running || !controller) {
            tfjsHand.dispose();
            return;
          }

          console.log('ENGINE:hand.load() done', performance.now());
          handEnabled = true;
          switchableHand.swap(tfjsHand);
          modelStatus.hand = 'ready';
          publishModelStatus();
        })
        .catch(() => {
          if (!running) {
            return;
          }

          handEnabled = false;
          switchableHand.swap(new NoopHandDetector());
          modelStatus.hand = 'error';
          publishModelStatus();
        });
    },

    stop(): void {
      running = false;
      inFlight = false;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    },

    dispose(): void {
      this.stop();
      disposeController();
      const maybeFaceDetector = faceDetector as unknown as { dispose?: () => void };
      if (typeof maybeFaceDetector.dispose === 'function') {
        maybeFaceDetector.dispose();
      }
      handDetector?.dispose();
      if (ownsInfra) {
        cameraService?.stop();
        clearPreviewBinding();
        disposeViewportManager();
      }

      controller = null;
      faceDetector = null;
      handDetector = null;
      cameraService = null;
      videoPreviewBinder = null;
      viewportManager = null;
      handEnabled = false;
      latest = null;
    },

    getLatest(): FrameResult | null {
      return latest;
    },

    getModelStatus(): ModelStatus {
      return cloneStatus(modelStatus);
    },
  };
}
