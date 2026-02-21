import type {
  FaceDetection,
  FaceInferenceSnapshot,
  HandInferenceSnapshot,
  InferenceSnapshot,
} from '../../contracts';
import { createNailBiteDetector, type NailBiteResult } from '../../features/nailBite/NailBiteDetector';
import { TfjsFaceDetector } from '../../ml/TfjsFaceDetector';
import { TfjsHandDetector } from '../../ml/TfjsHandDetector';
import { OverlayRenderer } from '../../render/OverlayRenderer';
import { createViewportTransform } from '../../render/ViewportTransform';
import { createInferenceController } from '../../runtime/InferenceController';
import { InferenceScheduler } from '../../runtime/inferenceScheduler';
import { CameraService, type CameraServiceError } from '../../services/cameraService';
import { VideoPreviewBinder } from '../../services/videoPreviewBinder';
import { ViewportManager, type ViewportMetrics } from '../../ui/ViewportManager';

type ModelStatus = 'idle' | 'loading' | 'ready' | 'error';
type WebkitWindow = Window &
  typeof globalThis & {
    webkitAudioContext?: typeof AudioContext;
  };

function selectPrimaryFace(faces: FaceDetection[]): FaceDetection | undefined {
  if (faces.length === 0) {
    return undefined;
  }

  const scoredFaces = faces.filter((face) => typeof face.score === 'number');
  if (scoredFaces.length === 0) {
    return faces[0];
  }

  return scoredFaces.reduce((best, face) => ((face.score ?? 0) > (best.score ?? 0) ? face : best), scoredFaces[0]);
}

function toFaceSnapshot(face: InferenceSnapshot['face'] | undefined, nowMs: number): FaceInferenceSnapshot {
  if (!face) {
    return { present: false, faces: [], ranAtMs: nowMs, latencyMs: 0 };
  }

  const primary = selectPrimaryFace(face.faces);
  return {
    present: face.present && Boolean(primary),
    faces: primary ? [primary] : [],
    ranAtMs: face.ranAtMs,
    latencyMs: face.latencyMs,
  };
}

function toHandSnapshot(hand: InferenceSnapshot['hand'] | undefined, nowMs: number): HandInferenceSnapshot {
  if (!hand) {
    return { hands: [], ranAtMs: nowMs, latencyMs: 0 };
  }

  return hand;
}

export function mountDemoRoute(root: HTMLElement): () => void {
  const camera = new CameraService();

  const page = document.createElement('div');
  page.className = 'demoPage';

  const title = document.createElement('pre');
  title.className = 'demoTitle';
  title.textContent = "DON'T BITE EM!!";

  const viewportCard = document.createElement('section');
  viewportCard.className = 'viewportCard';

  const viewportLayers = document.createElement('div');
  viewportLayers.className = 'viewportLayers';

  const detectionInput = document.createElement('input');
  detectionInput.type = 'checkbox';
  detectionInput.checked = false;
  detectionInput.disabled = true;

  const video = document.createElement('video');
  video.autoplay = false;
  video.playsInline = true;
  video.muted = true;
  video.className = 'viewportVideo';

  const canvas = document.createElement('canvas');
  canvas.className = 'viewportCanvas';

  const overlayUI = document.createElement('div');
  overlayUI.className = 'viewportOverlayUI';

  const stateOverlay = document.createElement('div');
  stateOverlay.className = 'viewportStateOverlay';

  const stateIcon = document.createElement('span');
  stateIcon.className = 'material-symbols-rounded viewportStateIcon';

  const stateTitle = document.createElement('p');
  stateTitle.className = 'viewportStateTitle';

  const stateText = document.createElement('p');
  stateText.className = 'viewportStateText';

  const stateSpinner = document.createElement('div');
  stateSpinner.className = 'viewportSpinner';
  stateSpinner.setAttribute('aria-hidden', 'true');

  const stateButton = document.createElement('button');
  stateButton.type = 'button';
  stateButton.className = 'viewportStateButton';

  stateOverlay.append(stateSpinner, stateIcon, stateTitle, stateText, stateButton);

  const floatingButtons = document.createElement('div');
  floatingButtons.className = 'floatingButtons';
  floatingButtons.hidden = true;

  const soundButton = document.createElement('button');
  soundButton.type = 'button';
  soundButton.className = 'floatingButton floatingButtonSound';
  const soundIcon = document.createElement('span');
  soundIcon.className = 'material-symbols-rounded';
  soundButton.append(soundIcon);

  const overlayButton = document.createElement('button');
  overlayButton.type = 'button';
  overlayButton.className = 'floatingButton floatingButtonOverlay';
  const overlayIcon = document.createElement('span');
  overlayIcon.className = 'material-symbols-rounded';
  overlayButton.append(overlayIcon);

  const streamBadge = document.createElement('div');
  streamBadge.className = 'streamStatusBadge';

  floatingButtons.append(soundButton, overlayButton);
  overlayUI.append(streamBadge, floatingButtons, stateOverlay);
  viewportLayers.append(video, canvas, overlayUI);
  viewportCard.append(viewportLayers);

  const privacyNote = document.createElement('p');
  privacyNote.className = 'demo-privacy';
  privacyNote.textContent = 'All processing runs in your browser. No frames are sent to a server.';

  page.append(title, viewportCard, privacyNote);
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

  let rafId: number | null = null;
  let inFlight = false;
  let loopGeneration = 0;
  let audioContext: AudioContext | null = null;
  let lastBeepAtMs = -Infinity;

  let overlayRenderer: OverlayRenderer | null = null;
  let scheduler: InferenceScheduler | null = null;
  let controller: ReturnType<typeof createInferenceController> | null = null;
  let faceDetector: TfjsFaceDetector | null = null;
  let handDetector: TfjsHandDetector | null = null;
  let modelsLoadPromise: Promise<void> | null = null;
  const MIN_BEEP_INTERVAL_MS = 250;

  const updateFloatingButtons = (): void => {
    const isStreaming = camera.getState() === 'streaming';
    floatingButtons.hidden = !isStreaming;
    soundButton.disabled = !isStreaming;
    overlayButton.disabled = !isStreaming;

    soundIcon.textContent = soundEnabled ? 'volume_up' : 'volume_off';
    const soundTitle = soundEnabled ? 'Disable sound' : 'Enable sound';
    soundButton.title = soundTitle;
    soundButton.setAttribute('aria-label', soundTitle);
    soundButton.setAttribute('aria-pressed', String(soundEnabled));

    overlayIcon.textContent = overlayVisible ? 'visibility' : 'visibility_off';
    const overlayTitle = overlayVisible ? 'Hide overlay' : 'Show overlay';
    overlayButton.title = overlayTitle;
    overlayButton.setAttribute('aria-label', overlayTitle);
    overlayButton.setAttribute('aria-pressed', String(overlayVisible));
  };

  const updateStreamBadge = (): void => {
    const isStreaming = camera.getState() === 'streaming';
    streamBadge.hidden = !isStreaming;
    if (!isStreaming) {
      streamBadge.textContent = '';
      streamBadge.dataset.level = 'unknown';
      return;
    }

    let level: 'unknown' | 'ok' | 'warning' | 'danger' = 'unknown';
    if (nailBiteResult.state === 'biting') {
      level = 'danger';
    } else if (nailBiteResult.state === 'not_biting') {
      level = nailBiteResult.score01 >= 0.45 ? 'warning' : 'ok';
    }

    streamBadge.dataset.level = level;
    streamBadge.textContent =
      level === 'danger'
        ? 'DANGER'
        : level === 'warning'
          ? 'WARNING'
          : level === 'ok'
            ? 'OK'
            : 'UNKNOWN';
  };

  const updateViewportStateOverlay = (): void => {
    const state = camera.getState();
    const showOverlay = state !== 'streaming';
    stateOverlay.hidden = !showOverlay;
    if (!showOverlay) {
      return;
    }

    stateOverlay.dataset.state = state === 'error' ? 'denied' : state;
    stateSpinner.hidden = state !== 'requesting';
    stateButton.hidden = state === 'requesting';
    stateIcon.hidden = state === 'requesting';

    if (state === 'requesting') {
      stateTitle.textContent = 'Waiting for permission...';
      stateText.textContent = 'Allow camera access in your browser to continue.';
      stateButton.textContent = '';
      return;
    }

    if (state === 'error') {
      stateIcon.textContent = 'gpp_bad';
      stateTitle.textContent = 'Camera permission denied';
      stateText.textContent = 'Use the browser lock icon to allow camera access, then try again.';
      stateButton.textContent = 'Try again';
      return;
    }

    stateIcon.textContent = 'videocam';
    stateTitle.textContent = 'Enable camera to start';
    stateText.textContent = '';
    stateButton.textContent = 'Enable camera';
  };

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

  const updateUi = (): void => {
    updateFloatingButtons();
    updateViewportStateOverlay();
    updateStreamBadge();
  };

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

  const stopInferenceLoop = (): void => {
    loopGeneration += 1;
    inFlight = false;

    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }

    scheduler = null;
    controller = null;
    overlayRenderer = null;
    latest = { errors: [] };
    runtimeErrorMessage = null;
    nailBiteDetector.reset();
    nailBiteResult = nailBiteDetector.getState();
    renderOverlay(viewportManager.getMetrics());
    updateUi();
  };

  const disposeDetectors = (): void => {
    faceDetector?.dispose();
    handDetector?.dispose();
    faceDetector = null;
    handDetector = null;
    modelsLoadPromise = null;
    if (modelStatus !== 'error') {
      modelStatus = 'idle';
      modelErrorMessage = null;
    }
  };

  const ensureModelsLoaded = async (): Promise<void> => {
    if (faceDetector && handDetector) {
      modelStatus = 'ready';
      modelErrorMessage = null;
      updateUi();
      return;
    }

    if (modelsLoadPromise) {
      await modelsLoadPromise;
      return;
    }

    const nextFaceDetector = new TfjsFaceDetector({ runtime: 'tfjs', maxFaces: 2, scoreThreshold: 0.5 });
    const nextHandDetector = new TfjsHandDetector({ runtime: 'tfjs', maxHands: 2, modelType: 'full' });

    modelStatus = 'loading';
    modelErrorMessage = null;
    updateUi();

    modelsLoadPromise = Promise.all([nextFaceDetector.load(), nextHandDetector.load()])
      .then(() => {
        faceDetector = nextFaceDetector;
        handDetector = nextHandDetector;
        modelStatus = 'ready';
        modelErrorMessage = null;
      })
      .catch((error: unknown) => {
        nextFaceDetector.dispose();
        nextHandDetector.dispose();
        faceDetector = null;
        handDetector = null;
        modelStatus = 'error';
        modelErrorMessage = error instanceof Error ? error.message : String(error);
        throw error;
      })
      .finally(() => {
        modelsLoadPromise = null;
        updateUi();
      });

    await modelsLoadPromise;
  };

  const startInferenceLoop = async (): Promise<void> => {
    if (!detectionInput.checked || camera.getState() !== 'streaming') {
      return;
    }

    const generation = loopGeneration + 1;
    loopGeneration = generation;
    runtimeErrorMessage = null;
    updateUi();

    try {
      await ensureModelsLoaded();
    } catch {
      detectionInput.checked = false;
      updateUi();
      return;
    }

    if (!detectionInput.checked || generation !== loopGeneration || !faceDetector || !handDetector) {
      return;
    }

    scheduler = new InferenceScheduler({ faceFps: 12, handFps: 6, faceGraceMs: 500 });
    controller = createInferenceController({
      scheduler,
      faceDetector,
      handDetector,
    });

    const runFrame = (): void => {
      if (!detectionInput.checked || generation !== loopGeneration) {
        return;
      }

      if (inFlight) {
        rafId = requestAnimationFrame(runFrame);
        return;
      }

      const activeController = controller;
      const metrics = viewportManager.getMetrics();

      if (!activeController || !metrics) {
        rafId = requestAnimationFrame(runFrame);
        return;
      }

      inFlight = true;
      const nowMs = performance.now();

      void activeController
        .tick(nowMs, video)
        .then(() => {
          if (!detectionInput.checked || generation !== loopGeneration) {
            return;
          }

          latest = activeController.getLatest();
          const faceSnap = toFaceSnapshot(latest.face, nowMs);
          const handSnap = toHandSnapshot(latest.hand, nowMs);
          nailBiteResult = nailBiteDetector.update(nowMs, faceSnap, handSnap);
          maybePlayBitingCue(nowMs);

          const lastError = latest.errors[latest.errors.length - 1];
          if (lastError) {
            runtimeErrorMessage = `${lastError.kind} detect failed - ${lastError.message}`;
          }

          renderOverlay(viewportManager.getMetrics());
          updateUi();
        })
        .catch((error: unknown) => {
          runtimeErrorMessage = `inference tick failed - ${error instanceof Error ? error.message : String(error)}`;
          updateUi();
        })
        .finally(() => {
          inFlight = false;
          if (detectionInput.checked && generation === loopGeneration) {
            rafId = requestAnimationFrame(runFrame);
          }
        });
    };

    rafId = requestAnimationFrame(runFrame);
  };

  const syncControlsForState = (): void => {
    const state = camera.getState();
    const isStreaming = state === 'streaming';
    detectionInput.disabled = !isStreaming;

    if (isStreaming && !detectionInput.checked) {
      detectionInput.checked = true;
      void startInferenceLoop();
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
      updateFloatingButtons();
    }

    if (state !== 'streaming') {
      soundEnabled = false;
      overlayVisible = true;
      lastBeepAtMs = -Infinity;
      updateFloatingButtons();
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
      if (!faceDetector && !handDetector && !modelsLoadPromise) {
        void ensureModelsLoaded().catch(() => undefined);
      }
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
    updateFloatingButtons();
  };

  const handleOverlayToggle = (): void => {
    overlayVisible = !overlayVisible;
    updateFloatingButtons();
    // Badge stays visible because this toggle only suppresses canvas drawing.
    renderOverlay(viewportManager.getMetrics());
  };

  const handleStateAction = (): void => {
    void handleStartCamera();
  };

  const handlePageHide = (): void => {
    stopInferenceLoop();
    disposeDetectors();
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
    disposeDetectors();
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
