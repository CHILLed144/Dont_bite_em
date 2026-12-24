import { createDemoRouteDom } from './demo/dom';
import { createDemoAudioCue } from './demo/audioCue';
import { createDemoUiState } from './demo/uiState';
import { createNailBiteDetector, type NailBiteResult } from '../../features/nailBite/NailBiteDetector';
import { OverlayRenderer } from '../../render/OverlayRenderer';
import { createViewportTransform } from '../../render/ViewportTransform';
import { syncCanvasSize } from '../../ui/viewportDom';
import { createDetectionEngine } from '../../engine/createDetectionEngine';
import { primaryFace } from '../../engine/primaryFace';
import { startPreWarm, type PreWarmHandle } from '../../engine/preWarm';
import type { FaceDetection, FaceInferenceSnapshot, HandDetection, HandInferenceSnapshot } from '../../contracts';
import type {
  DetectionEngine,
  EngineConfig,
  FrameResult,
  ModelStatus,
} from '../../engine/types';
import type { ViewportMetrics } from '../../ui/viewportMetrics';

type DemoModelStatus = 'idle' | 'loading' | 'ready' | 'error' | 'disabled';

function toFaceSnapshot(faces: FaceDetection[], nowMs: number): FaceInferenceSnapshot {
  const face = primaryFace(faces);
  if (!face) {
    return { present: false, faces: [], ranAtMs: nowMs, latencyMs: 0 };
  }

  return {
    present: true,
    faces: [face],
    ranAtMs: nowMs,
    latencyMs: 0,
  };
}

function toHandSnapshot(hands: HandDetection[] | null, nowMs: number): HandInferenceSnapshot {
  if (!hands) {
    return { hands: [], ranAtMs: nowMs, latencyMs: 0 };
  }

  return { hands, ranAtMs: nowMs, latencyMs: 0 };
}

export function mountDemoRoute(root: HTMLElement): () => void {
  const preWarm: PreWarmHandle = startPreWarm();

  const {
    page,
    detectionInput,
    video,
    canvas,
    stateOverlay,
    stateIcon,
    stateTitle,
    stateText,
    stateSpinner,
    stateButton,
    floatingButtons,
    soundButton,
    soundIcon,
    overlayButton,
    overlayIcon,
    streamBadge,
    faceModelDot,
    faceModelText,
    handModelDot,
    handModelText,
    spinnerOverlay,
    spinnerText,
  } = createDemoRouteDom();
  root.replaceChildren(page);

  video.style.transform = 'scaleX(-1)';
  const ctx = canvas.getContext('2d');
  const nailBiteDetector = createNailBiteDetector();

  let latestFrame: FrameResult | null = null;
  let nailBiteResult: NailBiteResult = nailBiteDetector.getState();
  let overlayVisible = true;
  let soundEnabled = false;
  let cameraState: 'idle' | 'requesting' | 'streaming' | 'error' = 'idle';
  let runtimeErrorMessage: string | null = null;
  let activeEngine: DetectionEngine | null = null;
  let modelState: {
    face: DemoModelStatus;
    hand: DemoModelStatus;
  } = {
    face: 'idle',
    hand: 'idle',
  };

  let overlayRenderer: OverlayRenderer | null = null;
  let cachedTransform: ReturnType<typeof createViewportTransform> | null = null; //infer is a type variable that catches a value after a correct pattern matching
  let cachedTransformKey = '';
  const overlayMirrorX = true;

  const uiState = createDemoUiState({
    dom: {
      floatingButtons,
      soundButton,
      soundIcon,
      overlayButton,
      overlayIcon,
      streamBadge,
      stateOverlay,
      stateIcon,
      stateTitle,
      stateText,
      stateSpinner,
      stateButton,
    },
    getCameraState: () => cameraState,
    getCameraErrorCode: () => null,
    getSoundEnabled: () => soundEnabled,
    getOverlayVisible: () => overlayVisible,
    getStreamSignal: () => ({
      state: nailBiteResult.state,
      score01: nailBiteResult.score01,
    }),
  });

  const audioCue = createDemoAudioCue({
    getSoundEnabled: () => soundEnabled,
    getBitingSignal: () => ({
      state: nailBiteResult.state,
      score01: nailBiteResult.score01,
    }),
    minIntervalMs: 250,
  });

  const updateUi = (): void => uiState.updateAll();

  const mapStatusToDot = (status: DemoModelStatus): 'down' | 'loading' | 'loaded' => {
    if (status === 'loading') {
      return 'loading';
    }
    if (status === 'ready') {
      return 'loaded';
    }
    return 'down';
  };

  const formatModelText = (status: DemoModelStatus): string => {
    if (status === 'ready') {
      return 'loaded';
    }
    if (status === 'loading') {
      return 'loading...';
    }
    if (status === 'error') {
      return 'error';
    }
    if (status === 'disabled') {
      return 'disabled';
    }
    return 'down';
  };

  const updateModelStatusPanel = (): void => {
    faceModelDot.dataset.state = mapStatusToDot(modelState.face);
    handModelDot.dataset.state = mapStatusToDot(modelState.hand);
    faceModelText.textContent = formatModelText(modelState.face);
    handModelText.textContent = formatModelText(modelState.hand);
    if (runtimeErrorMessage) {
      if (modelState.face === 'error') {
        faceModelText.textContent = `${faceModelText.textContent} (${runtimeErrorMessage})`;
      }
      if (modelState.hand === 'error') {
        handModelText.textContent = `${handModelText.textContent} (${runtimeErrorMessage})`;
      }
    }
  };

  const hidePreWarmSpinner = (): void => {
    spinnerOverlay.style.display = 'none';
    spinnerText.textContent = 'Preparing detection...';
  };

  const showPreWarmSpinner = (text: string): void => {
    spinnerText.textContent = text;
    spinnerOverlay.style.display = 'flex';
  };

  const resetOverlay = (): void => {
    overlayRenderer = null;
    cachedTransform = null;
    cachedTransformKey = '';
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  const renderOverlay = (metrics: ViewportMetrics | null): void => {
    if (!ctx) {
      return;
    }

    if (!metrics || !overlayVisible) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    syncCanvasSize(
      canvas,
      metrics.canvasCssW,
      metrics.canvasCssH,
      metrics.canvasW,
      metrics.canvasH,
    );

    const nextTransformKey = [
      metrics.videoW,
      metrics.videoH,
      metrics.canvasW,
      metrics.canvasH,
      overlayMirrorX ? 1 : 0,
    ].join(':');

    if (!cachedTransform || cachedTransformKey !== nextTransformKey) {
      cachedTransform = createViewportTransform({
        videoW: metrics.videoW,
        videoH: metrics.videoH,
        canvasW: metrics.canvasW,
        canvasH: metrics.canvasH,
        opts: { mirrorX: overlayMirrorX, fit: 'contain' },
      });
      cachedTransformKey = nextTransformKey;
    }

    const transform = cachedTransform;
    if (overlayRenderer) {
      overlayRenderer.setTransform(transform);
    } else {
      overlayRenderer = new OverlayRenderer(ctx, transform);
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.strokeStyle = '#ff3b30';
    ctx.fillStyle = '#ff3b30';
    ctx.lineWidth = Math.max(2, metrics.dpr * 2);
    overlayRenderer.drawFaces(latestFrame?.faces ?? [], { showScores: true, showKeypointNames: true });

    ctx.strokeStyle = '#39ff88';
    ctx.fillStyle = '#39ff88';
    overlayRenderer.drawHands(latestFrame?.hands ?? []);
    ctx.restore();
  };

  const updateModelStateFromEngine = (status: ModelStatus): void => {
    modelState = {
      face: status.face,
      hand: status.hand,
    };
    updateModelStatusPanel();
  };

  const resetSessionUi = (): void => {
    detectionInput.checked = false;
    detectionInput.disabled = cameraState !== 'streaming';
    runtimeErrorMessage = null;
    latestFrame = null;
    nailBiteDetector.reset();
    nailBiteResult = nailBiteDetector.getState();
    modelState = {
      face: 'idle',
      hand: 'idle',
    };
    resetOverlay();
    updateModelStatusPanel();
    updateUi();
  };

  const stopEngine = (): void => {
    activeEngine?.dispose();
    activeEngine = null;
    cameraState = 'idle';
    soundEnabled = false;
    overlayVisible = true;
    audioCue.resetCadence();
    hidePreWarmSpinner();
    resetSessionUi();
  };

  const startEngine = async (): Promise<void> => {
    if (activeEngine) {
      return;
    }

    const phase = preWarm.status().phase;
    if (phase === 'loading-model') {
      showPreWarmSpinner('Loading detection model...');
    } else if (phase === 'compiling-shaders') {
      showPreWarmSpinner('Warming up detection...');
    } else {
      hidePreWarmSpinner();
    }

    runtimeErrorMessage = null;
    cameraState = 'requesting';
    detectionInput.checked = false;
    detectionInput.disabled = true;
    modelState = {
      face: 'loading',
      hand: 'loading',
    };
    updateModelStatusPanel();
    updateUi();

    const engineConfig: EngineConfig = {
      camera: {
        facingMode: 'user',
        width: 640,
        height: 480,
        frameRate: 24,
        audio: false,
      },
      warmUp: false,
      hand: true,
      preWarm,
    };

    const engine = createDetectionEngine(engineConfig, {
      onFrame: (result: FrameResult) => {
        hidePreWarmSpinner();
        latestFrame = result;

        if (result.hands !== null) {
          const faceSnap = toFaceSnapshot(result.faces, result.timestamp);
          const handSnap = toHandSnapshot(result.hands, result.timestamp);
          nailBiteResult = nailBiteDetector.update(result.timestamp, faceSnap, handSnap);
        } else if (!primaryFace(result.faces)) {
          const faceSnap = toFaceSnapshot(result.faces, result.timestamp);
          const handSnap = toHandSnapshot([], result.timestamp);
          nailBiteResult = nailBiteDetector.update(result.timestamp, faceSnap, handSnap);
        }

        renderOverlay(result.metrics);
        updateUi();
        audioCue.maybePlay(result.timestamp);
      },
      onModelStatusChange: (status: ModelStatus) => {
        updateModelStateFromEngine(status);
      },
      onVideoReady: () => {
        cameraState = 'streaming';
        detectionInput.checked = true;
        detectionInput.disabled = false;
        updateUi();
      },
      onError: (err: Error) => {
        runtimeErrorMessage = err.message;
        cameraState = 'error';
        detectionInput.checked = false;
        detectionInput.disabled = true;
        hidePreWarmSpinner();
        updateModelStatusPanel();
        updateUi();
      },
    });

    activeEngine = engine;
    try {
      await engine.start(video);
    } catch (error) {
      if (activeEngine === engine) {
        activeEngine = null;
      }
      runtimeErrorMessage = error instanceof Error ? error.message : String(error);
      cameraState = 'error';
      hidePreWarmSpinner();
      updateModelStatusPanel();
      updateUi();
    }
  };

  const handleSoundToggle = (): void => {
    soundEnabled = !soundEnabled;
    audioCue.resetCadence();
    if (soundEnabled) {
      audioCue.prime();
    }
    uiState.updateFloatingButtons();
  };

  const handleOverlayToggle = (): void => {
    overlayVisible = !overlayVisible;
    uiState.updateFloatingButtons();
    renderOverlay(latestFrame?.metrics ?? null);
  };

  const handleStateAction = (): void => {
    if (activeEngine) {
      stopEngine();
      return;
    }

    void startEngine();
  };

  const handlePageHide = (): void => {
    stopEngine();
    audioCue.dispose();
  };

  stateButton.addEventListener('click', handleStateAction);
  soundButton.addEventListener('click', handleSoundToggle);
  overlayButton.addEventListener('click', handleOverlayToggle);
  window.addEventListener('pagehide', handlePageHide);

  resetSessionUi();
  hidePreWarmSpinner();

  return () => {
    stateButton.removeEventListener('click', handleStateAction);
    soundButton.removeEventListener('click', handleSoundToggle);
    overlayButton.removeEventListener('click', handleOverlayToggle);
    window.removeEventListener('pagehide', handlePageHide);

    stopEngine();
    audioCue.dispose();
    root.replaceChildren();
  };
}
