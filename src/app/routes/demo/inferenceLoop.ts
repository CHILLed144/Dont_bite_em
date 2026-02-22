import type { InferenceSnapshot } from '../../../contracts';
import { TfjsFaceDetector } from '../../../ml/TfjsFaceDetector';
import { TfjsHandDetector } from '../../../ml/TfjsHandDetector';
import { createInferenceController } from '../../../runtime/InferenceController';
import { InferenceScheduler } from '../../../runtime/inferenceScheduler';

export type ModelStatus = 'idle' | 'loading' | 'ready' | 'error';

type DemoInferenceLoopDeps = {
  videoEl: HTMLVideoElement;
  isDetectionEnabled: () => boolean;
  isCameraStreaming: () => boolean;
  canProcessFrame: () => boolean;
  onLatest: (latest: InferenceSnapshot, nowMs: number) => void;
  onRuntimeErrorChange: (message: string | null) => void;
  onModelStatusChange: (status: ModelStatus, errorMessage: string | null) => void;
};

export function createDemoInferenceLoop(deps: DemoInferenceLoopDeps) {
  const {
    videoEl,
    isDetectionEnabled,
    isCameraStreaming,
    canProcessFrame,
    onLatest,
    onRuntimeErrorChange,
    onModelStatusChange,
  } = deps;

  let latest: InferenceSnapshot = { errors: [] };
  let rafId: number | null = null;
  let inFlight = false;
  let loopGeneration = 0;

  let scheduler: InferenceScheduler | null = null;
  let controller: ReturnType<typeof createInferenceController> | null = null;
  let faceDetector: TfjsFaceDetector | null = null;
  let handDetector: TfjsHandDetector | null = null;
  let modelsLoadPromise: Promise<void> | null = null;
  let modelStatus: ModelStatus = 'idle';

  const applyModelStatus = (status: ModelStatus, errorMessage: string | null): void => {
    modelStatus = status;
    onModelStatusChange(status, errorMessage);
  };

  const ensureModelsLoaded = async (): Promise<void> => {
    if (faceDetector && handDetector) {
      applyModelStatus('ready', null);
      return;
    }

    if (modelsLoadPromise) {
      await modelsLoadPromise;
      return;
    }

    const nextFaceDetector = new TfjsFaceDetector({
      runtime: 'tfjs',
      maxFaces: 2,
      scoreThreshold: 0.5,
    });
    const nextHandDetector = new TfjsHandDetector({
      runtime: 'tfjs',
      maxHands: 2,
      modelType: 'full',
    });

    applyModelStatus('loading', null);

    modelsLoadPromise = Promise.all([
      nextFaceDetector.load(),
      nextHandDetector.load(),
    ])
      .then(() => {
        faceDetector = nextFaceDetector;
        handDetector = nextHandDetector;
        applyModelStatus('ready', null);
      })
      .catch((error: unknown) => {
        nextFaceDetector.dispose();
        nextHandDetector.dispose();
        faceDetector = null;
        handDetector = null;
        applyModelStatus(
          'error',
          error instanceof Error ? error.message : String(error),
        );
        throw error;
      })
      .finally(() => {
        modelsLoadPromise = null;
      });

    await modelsLoadPromise;
  };

  const runFrameFactory = (generation: number) => {
    const runFrame = (): void => {
      if (!isDetectionEnabled() || generation !== loopGeneration) {
        return;
      }

      if (inFlight) {
        rafId = requestAnimationFrame(runFrame);
        return;
      }

      const activeController = controller;
      if (!activeController || !canProcessFrame()) {
        rafId = requestAnimationFrame(runFrame);
        return;
      }

      inFlight = true;
      const nowMs = performance.now();

      void activeController
        .tick(nowMs, videoEl)
        .then(() => {
          if (!isDetectionEnabled() || generation !== loopGeneration) {
            return;
          }

          latest = activeController.getLatest();
          onLatest(latest, nowMs);

          const lastError = latest.errors[latest.errors.length - 1];
          if (lastError) {
            onRuntimeErrorChange(
              `${lastError.kind} detect failed - ${lastError.message}`,
            );
          }
        })
        .catch((error: unknown) => {
          onRuntimeErrorChange(
            `inference tick failed - ${error instanceof Error ? error.message : String(error)}`,
          );
        })
        .finally(() => {
          inFlight = false;
          if (isDetectionEnabled() && generation === loopGeneration) {
            rafId = requestAnimationFrame(runFrame);
          }
        });
    };

    return runFrame;
  };

  async function start(): Promise<void> {
    if (!isDetectionEnabled() || !isCameraStreaming()) {
      return;
    }

    const generation = loopGeneration + 1;
    loopGeneration = generation;
    onRuntimeErrorChange(null);

    await ensureModelsLoaded();

    if (
      !isDetectionEnabled() ||
      generation !== loopGeneration ||
      !faceDetector ||
      !handDetector
    ) {
      return;
    }

    scheduler = new InferenceScheduler({ faceFps: 12, handFps: 6, faceGraceMs: 500 });
    controller = createInferenceController({
      scheduler,
      faceDetector,
      handDetector,
    });

    const runFrame = runFrameFactory(generation);
    rafId = requestAnimationFrame(runFrame);
  }

  function stop(): void {
    loopGeneration += 1;
    inFlight = false;

    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }

    scheduler = null;
    controller = null;
    latest = { errors: [] };
    onRuntimeErrorChange(null);
  }

  function preloadModels(): Promise<void> {
    return ensureModelsLoaded();
  }

  function dispose(): void {
    faceDetector?.dispose();
    handDetector?.dispose();
    faceDetector = null;
    handDetector = null;
    modelsLoadPromise = null;

    if (modelStatus !== 'error') {
      applyModelStatus('idle', null);
    }
  }

  function getLatest(): InferenceSnapshot {
    return latest;
  }

  return {
    start,
    stop,
    preloadModels,
    dispose,
    getLatest,
  };
}
