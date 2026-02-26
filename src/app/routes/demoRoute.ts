import type {
  InferenceSnapshot,
} from '../../contracts';
import { createDemoRouteDom } from './demo/dom';
import { createDemoInferenceLoop, type ModelLoadState } from './demo/inferenceLoop';
import { toFaceSnapshot, toHandSnapshot } from './demo/snapshots';
import { createDemoAudioCue } from './demo/audioCue';
import { createDemoUiState } from './demo/uiState';
import { createNailBiteDetector, type NailBiteResult } from '../../features/nailBite/NailBiteDetector';
import { OverlayRenderer } from '../../render/OverlayRenderer';
import { createViewportTransform } from '../../render/ViewportTransform';
import { CameraService, type CameraErrorCode } from '../../services/cameraService';
import { VideoPreviewBinder } from '../../services/videoPreviewBinder';
import { ViewportManager, type ViewportMetrics } from '../../ui/ViewportManager';

export function mountDemoRoute(root: HTMLElement): () => void {
  const camera = new CameraService();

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
  } = createDemoRouteDom();
  root.replaceChildren(page);

  const preview = new VideoPreviewBinder(camera, video);
  preview.attach();

  const viewportManager = new ViewportManager({
    videoEl: video,
    canvasEl: canvas,
    mirrorX: true,
  });
  viewportManager.start();
  video.style.transform = 'scaleX(-1)';

  const ctx = canvas.getContext('2d');
  const nailBiteDetector = createNailBiteDetector();

  let latest: InferenceSnapshot = { errors: [] };
  let nailBiteResult: NailBiteResult = nailBiteDetector.getState();
  let overlayVisible = true;
  let soundEnabled = false;
  let lastCameraErrorCode: CameraErrorCode | null = null;
  let modelLoadState: ModelLoadState = {
    face: { status: 'idle', loadMs: null },
    hand: { status: 'idle', loadMs: null },
    errorMessage: null,
  };

  let overlayRenderer: OverlayRenderer | null = null;
  let cachedTransform: ReturnType<typeof createViewportTransform> | null = null;
  let cachedTransformKey = '';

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
    getCameraState: () => camera.getState(),
    getCameraErrorCode: () => lastCameraErrorCode,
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

  const mapStatusToDot = (status: ModelLoadState['face']['status']): 'down' | 'loading' | 'loaded' => {
    if (status === 'loading') {
      return 'loading';
    }
    if (status === 'ready') {
      return 'loaded';
    }
    return 'down';
  };

  const formatModelText = (entry: ModelLoadState['face']): string => {
    if (entry.status === 'ready') {
      if (typeof entry.loadMs === 'number') {
        return `loaded in ${(entry.loadMs / 1000).toFixed(2)}s`;
      }
      return 'loaded';
    }
    if (entry.status === 'loading') {
      return 'loading...';
    }
    if (entry.status === 'error') {
      return 'error';
    }
    return 'down';
  };

  const updateModelStatusPanel = (): void => {
    faceModelDot.dataset.state = mapStatusToDot(modelLoadState.face.status);
    handModelDot.dataset.state = mapStatusToDot(modelLoadState.hand.status);
    faceModelText.textContent = formatModelText(modelLoadState.face);
    handModelText.textContent = formatModelText(modelLoadState.hand);
    if (modelLoadState.errorMessage) {
      if (modelLoadState.face.status === 'error') {
        faceModelText.textContent = `${faceModelText.textContent} (${modelLoadState.errorMessage})`;
      }
      if (modelLoadState.hand.status === 'error') {
        handModelText.textContent = `${handModelText.textContent} (${modelLoadState.errorMessage})`;
      }
    }
  };

  const renderOverlay = (metrics: ViewportMetrics | null): void => {
    if (!ctx) {
      return;
    }

    if (!metrics || !detectionInput.checked || !overlayVisible) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const nextTransformKey = [
      metrics.videoW,
      metrics.videoH,
      metrics.canvasW,
      metrics.canvasH,
      metrics.mirrorX ? 1 : 0,
    ].join(':');

    if (!cachedTransform || cachedTransformKey !== nextTransformKey) {
      cachedTransform = createViewportTransform({
        videoW: metrics.videoW,
        videoH: metrics.videoH,
        canvasW: metrics.canvasW,
        canvasH: metrics.canvasH,
        opts: { mirrorX: metrics.mirrorX, fit: 'contain' },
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
    overlayRenderer.drawFaces(latest.face?.faces ?? [], { showScores: true, showKeypointNames: true });

    ctx.strokeStyle = '#39ff88';
    ctx.fillStyle = '#39ff88';
    overlayRenderer.drawHands(latest.hand?.hands ?? []);
    ctx.restore();
  };

  const inferenceLoop = createDemoInferenceLoop({
    videoEl: video,
    isDetectionEnabled: () => detectionInput.checked,
    isCameraStreaming: () => camera.getState() === 'streaming',
    canProcessFrame: () => viewportManager.getMetrics() !== null,
    onLatest: (nextLatest, nowMs) => {
      latest = nextLatest;
      const faceSnap = toFaceSnapshot(latest.face, nowMs);
      const handSnap = toHandSnapshot(latest.hand, nowMs);
      nailBiteResult = nailBiteDetector.update(nowMs, faceSnap, handSnap);
      audioCue.maybePlay(nowMs);
      renderOverlay(viewportManager.getMetrics());
      updateUi();
    },
    onRuntimeErrorChange: () => undefined,
    onModelStatusChange: (nextState) => {
      modelLoadState = nextState;
      updateModelStatusPanel();
    },
  });

  const stopInferenceLoop = (): void => {
    inferenceLoop.stop();
    overlayRenderer = null;
    cachedTransform = null;
    cachedTransformKey = '';
    latest = { errors: [] };
    nailBiteDetector.reset();
    nailBiteResult = nailBiteDetector.getState();
    modelLoadState = {
      face: { status: 'idle', loadMs: null },
      hand: { status: 'idle', loadMs: null },
      errorMessage: null,
    };
    updateModelStatusPanel();
    renderOverlay(viewportManager.getMetrics());
    updateUi();
  };

  const syncControlsForState = (): void => {
    const state = camera.getState();
    const isStreaming = state === 'streaming';
    detectionInput.disabled = !isStreaming;

    if (isStreaming && !detectionInput.checked) {
      detectionInput.checked = true;
      void inferenceLoop.start().catch(() => {
        detectionInput.checked = false;
        updateUi();
      });
    } else if (!isStreaming && detectionInput.checked) {
      detectionInput.checked = false;
      stopInferenceLoop();
    }

    updateUi();
  };

  const unsubscribeState = camera.onStateChange((state) => {
    if (state === 'streaming') {
      lastCameraErrorCode = null;
      soundEnabled = false;
      overlayVisible = true;
      audioCue.resetCadence();
      uiState.updateFloatingButtons();
    }

    if (state !== 'streaming') {
      soundEnabled = false;
      overlayVisible = true;
      audioCue.resetCadence();
      uiState.updateFloatingButtons();
    }

    syncControlsForState();
  });
  const unsubscribeError = camera.onError((error) => {
    lastCameraErrorCode = error.code;
    updateUi();
  });

  const unsubscribeMetrics = viewportManager.onChange((metrics) => {
    renderOverlay(metrics);
  });

  const handleStartCamera = async (): Promise<void> => {
    updateUi();
    try {
      await camera.start({ facingMode: 'user', audio: false });
      void inferenceLoop.preloadModels().catch(() => undefined);
    } catch {
      // surfaced via onError callback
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
    // Badge stays visible because this toggle only suppresses canvas drawing.
    renderOverlay(viewportManager.getMetrics());
  };

  const handleStateAction = (): void => {
    void handleStartCamera();
  };

  const handlePageHide = (): void => {
    stopInferenceLoop();
    inferenceLoop.dispose();
    preview.detach();
    camera.stop();
    viewportManager.stop();
    audioCue.dispose();
  };

  stateButton.addEventListener('click', handleStateAction);
  soundButton.addEventListener('click', handleSoundToggle);
  overlayButton.addEventListener('click', handleOverlayToggle);
  window.addEventListener('pagehide', handlePageHide);

  syncControlsForState();
  updateModelStatusPanel();
  updateUi();

  return () => {
    stateButton.removeEventListener('click', handleStateAction);
    soundButton.removeEventListener('click', handleSoundToggle);
    overlayButton.removeEventListener('click', handleOverlayToggle);
    window.removeEventListener('pagehide', handlePageHide);

    unsubscribeState();
    unsubscribeError();
    unsubscribeMetrics();

    stopInferenceLoop();
    inferenceLoop.dispose();
    viewportManager.stop();
    preview.detach();
    camera.stop();
    audioCue.dispose();
    root.replaceChildren();
  };
}
