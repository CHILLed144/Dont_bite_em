import type {
  InferenceSnapshot,
} from '../../contracts';
import { createDemoRouteDom } from './demo/dom';
import {
  createDemoInferenceLoop,
  type ModelStatus,
} from './demo/inferenceLoop';
import { toFaceSnapshot, toHandSnapshot } from './demo/snapshots';
import { createDemoUiState } from './demo/uiState';
import { createNailBiteDetector, type NailBiteResult } from '../../features/nailBite/NailBiteDetector';
import { OverlayRenderer } from '../../render/OverlayRenderer';
import { createViewportTransform } from '../../render/ViewportTransform';
import { CameraService, type CameraServiceError } from '../../services/cameraService';
import { VideoPreviewBinder } from '../../services/videoPreviewBinder';
import { ViewportManager, type ViewportMetrics } from '../../ui/ViewportManager';

type WebkitWindow = Window &
  typeof globalThis & {
    webkitAudioContext?: typeof AudioContext;
  };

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
  let modelStatus: ModelStatus = 'idle';
  let modelErrorMessage: string | null = null;
  let runtimeErrorMessage: string | null = null;
  let cameraErrorMessage: string | null = null;
  let overlayVisible = true;
  let soundEnabled = false;

  let audioContext: AudioContext | null = null;
  let lastBeepAtMs = -Infinity;

  let overlayRenderer: OverlayRenderer | null = null;
  const MIN_BEEP_INTERVAL_MS = 250;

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
    getSoundEnabled: () => soundEnabled,
    getOverlayVisible: () => overlayVisible,
    getStreamSignal: () => ({
      state: nailBiteResult.state,
      score01: nailBiteResult.score01,
    }),
  });

  const ensureAudioContext = (): AudioContext | null => {
    const AudioContextCtor = globalThis.AudioContext ?? (globalThis as WebkitWindow).webkitAudioContext;
    if (!AudioContextCtor) {
      return null;
    }

    if (!audioContext || audioContext.state === 'closed') {
      audioContext = new AudioContextCtor();
    }

    if (audioContext.state === 'suspended') {
      void audioContext.resume().catch(() => undefined);
    }

    return audioContext;
  };

  const playCueBeep = (score01: number): void => {
    const ctx = ensureAudioContext();
    if (!ctx) {
      return;
    }

    try {
      const now = ctx.currentTime;
      const oscillator = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = 'square';
      overtone.type = 'triangle';
      oscillator.frequency.value = 740 + score01 * 360;
      overtone.frequency.value = 1120 + score01 * 420;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      oscillator.connect(gain);
      overtone.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(now);
      overtone.start(now + 0.01);
      oscillator.stop(now + 0.14);
      overtone.stop(now + 0.13);
    } catch {
      // Silent fallback for unsupported/blocked audio.
    }
  };

  const maybePlayBitingCue = (nowMs: number): void => {
    if (!soundEnabled || nailBiteResult.state !== 'biting') {
      return;
    }

    const intervalMs = Math.max(MIN_BEEP_INTERVAL_MS, 750 - nailBiteResult.score01 * 500);
    if (nowMs - lastBeepAtMs < intervalMs) {
      return;
    }

    lastBeepAtMs = nowMs;
    playCueBeep(nailBiteResult.score01);
  };

  const updateUi = (): void => uiState.updateAll();

  const renderOverlay = (metrics: ViewportMetrics | null): void => {
    if (!ctx) {
      return;
    }

    if (!metrics || !detectionInput.checked || !overlayVisible) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const transform = createViewportTransform({
      videoW: metrics.videoW,
      videoH: metrics.videoH,
      canvasW: metrics.canvasW,
      canvasH: metrics.canvasH,
      opts: { mirrorX: metrics.mirrorX, fit: 'contain' },
    });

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
      maybePlayBitingCue(nowMs);
      renderOverlay(viewportManager.getMetrics());
      updateUi();
    },
    onRuntimeErrorChange: (message) => {
      runtimeErrorMessage = message;
      updateUi();
    },
    onModelStatusChange: (status, errorMessage) => {
      modelStatus = status;
      modelErrorMessage = errorMessage;
      updateUi();
    },
  });

  const stopInferenceLoop = (): void => {
    inferenceLoop.stop();
    overlayRenderer = null;
    latest = { errors: [] };
    nailBiteDetector.reset();
    nailBiteResult = nailBiteDetector.getState();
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
      soundEnabled = false;
      overlayVisible = true;
      lastBeepAtMs = -Infinity;
      uiState.updateFloatingButtons();
    }

    if (state !== 'streaming') {
      soundEnabled = false;
      overlayVisible = true;
      lastBeepAtMs = -Infinity;
      uiState.updateFloatingButtons();
    }

    if (state !== 'error') {
      cameraErrorMessage = null;
    }
    syncControlsForState();
  });

  const unsubscribeError = camera.onError((error: CameraServiceError) => {
    cameraErrorMessage = `${error.code} - ${error.message}`;
    updateUi();
  });

  const unsubscribeMetrics = viewportManager.onChange((metrics) => {
    renderOverlay(metrics);
  });

  const handleStartCamera = async (): Promise<void> => {
    cameraErrorMessage = null;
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
    lastBeepAtMs = -Infinity;
    if (soundEnabled) {
      ensureAudioContext();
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
    if (audioContext && audioContext.state !== 'closed') {
      void audioContext.close().catch(() => undefined);
    }
    audioContext = null;
  };

  stateButton.addEventListener('click', handleStateAction);
  soundButton.addEventListener('click', handleSoundToggle);
  overlayButton.addEventListener('click', handleOverlayToggle);
  window.addEventListener('pagehide', handlePageHide);

  syncControlsForState();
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
    if (audioContext && audioContext.state !== 'closed') {
      void audioContext.close().catch(() => undefined);
    }
    audioContext = null;
    root.replaceChildren();
  };
}
