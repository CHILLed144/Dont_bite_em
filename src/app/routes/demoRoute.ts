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

  const title = document.createElement('h1');
  title.textContent = 'Demo';

  const controls = document.createElement('div');
  controls.className = 'vp-controls';

  const startButton = document.createElement('button');
  startButton.type = 'button';
  startButton.textContent = 'Start Camera';

  const stopButton = document.createElement('button');
  stopButton.type = 'button';
  stopButton.textContent = 'Stop Camera';

  const detectionLabel = document.createElement('label');
  detectionLabel.className = 'vp-toggle';
  const detectionInput = document.createElement('input');
  detectionInput.type = 'checkbox';
  detectionInput.checked = false;
  detectionInput.disabled = true;
  detectionLabel.append(detectionInput, document.createTextNode(' Detection On'));

  controls.append(startButton, stopButton, detectionLabel);

  const stage = document.createElement('div');
  stage.className = 'vp-stage';

  const video = document.createElement('video');
  video.autoplay = false;
  video.playsInline = true;
  video.muted = true;
  video.className = 'vp-video';

  const canvas = document.createElement('canvas');
  canvas.className = 'vp-canvas';

  const floatingButtons = document.createElement('div');
  floatingButtons.className = 'vp-fab-layer';
  floatingButtons.hidden = true;

  const soundButton = document.createElement('button');
  soundButton.type = 'button';
  soundButton.className = 'vp-fab vp-fab-sound';
  const soundIcon = document.createElement('span');
  soundIcon.className = 'material-symbols-rounded';
  soundButton.append(soundIcon);

  const overlayButton = document.createElement('button');
  overlayButton.type = 'button';
  overlayButton.className = 'vp-fab vp-fab-overlay';
  const overlayIcon = document.createElement('span');
  overlayIcon.className = 'material-symbols-rounded';
  overlayButton.append(overlayIcon);

  floatingButtons.append(soundButton, overlayButton);
  stage.append(video, canvas, floatingButtons);

  const readout = document.createElement('div');
  readout.className = 'demo-readout';

  const faceLine = document.createElement('p');
  faceLine.className = 'vp-metrics';

  const nailBiteLine = document.createElement('p');
  nailBiteLine.className = 'vp-metrics';

  const scoreLine = document.createElement('p');
  scoreLine.className = 'vp-metrics';

  const modelLine = document.createElement('p');
  modelLine.className = 'vp-metrics';

  const errorLine = document.createElement('p');
  errorLine.className = 'vp-metrics';

  readout.append(faceLine, nailBiteLine, scoreLine, modelLine, errorLine);

  const privacyNote = document.createElement('p');
  privacyNote.className = 'demo-privacy';
  privacyNote.textContent = 'All processing runs in your browser. No frames are sent to a server.';

  root.replaceChildren(title, controls, stage, readout, privacyNote);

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
    const soundTitle = soundEnabled ? 'Disable sound cues' : 'Enable sound cues';
    soundButton.title = soundTitle;
    soundButton.setAttribute('aria-label', soundTitle);
    soundButton.setAttribute('aria-pressed', String(soundEnabled));

    overlayIcon.textContent = overlayVisible ? 'visibility' : 'visibility_off';
    const overlayTitle = overlayVisible ? 'Hide overlay drawing' : 'Show overlay drawing';
    overlayButton.title = overlayTitle;
    overlayButton.setAttribute('aria-label', overlayTitle);
    overlayButton.setAttribute('aria-pressed', String(overlayVisible));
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
      const gain = ctx.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = 620 + score01 * 280;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.04, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(now);
      oscillator.stop(now + 0.09);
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

  const updateReadout = (): void => {
    const faceDetected = latest.face?.present ?? false;
    faceLine.textContent = `Face detected: ${faceDetected ? 'yes' : 'no'}`;
    nailBiteLine.textContent = `Nail-biting state: ${nailBiteResult.state}`;

    const distanceNormText =
      typeof nailBiteResult.distanceNorm === 'number' ? nailBiteResult.distanceNorm.toFixed(3) : 'n/a';
    scoreLine.textContent = `Score: ${nailBiteResult.score01.toFixed(3)} (distanceNorm: ${distanceNormText})`;

    if (modelStatus === 'loading') {
      modelLine.textContent = 'Model status: loading models...';
    } else if (modelStatus === 'ready') {
      modelLine.textContent = 'Model status: ready';
    } else if (modelStatus === 'error') {
      modelLine.textContent = `Model status: error${modelErrorMessage ? ` (${modelErrorMessage})` : ''}`;
    } else {
      modelLine.textContent = 'Model status: ready';
    }

    const errorMessage = runtimeErrorMessage ?? cameraErrorMessage ?? 'none';
    errorLine.textContent = `Error: ${errorMessage}`;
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
    overlayRenderer.drawStats({
      faceMs: latest.face?.latencyMs,
      handMs: latest.hand?.latencyMs,
    });
    ctx.restore();

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    ctx.fillRect(8 * metrics.dpr, 8 * metrics.dpr, 320 * metrics.dpr, 56 * metrics.dpr);
    ctx.fillStyle = '#ffffff';
    ctx.font = `${Math.max(12, Math.round(12 * metrics.dpr))}px monospace`;
    ctx.fillText(`facePresent: ${String(latest.face?.present ?? false)}`, 16 * metrics.dpr, 28 * metrics.dpr);
    ctx.fillText(
      `nail-bite: ${nailBiteResult.state} (${nailBiteResult.score01.toFixed(2)})`,
      16 * metrics.dpr,
      48 * metrics.dpr,
    );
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
    updateReadout();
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
      updateReadout();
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
    updateReadout();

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
        updateReadout();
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
    updateReadout();

    try {
      await ensureModelsLoaded();
    } catch {
      detectionInput.checked = false;
      updateReadout();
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
          updateReadout();
        })
        .catch((error: unknown) => {
          runtimeErrorMessage = `inference tick failed - ${error instanceof Error ? error.message : String(error)}`;
          updateReadout();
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
    startButton.hidden = isStreaming;
    startButton.disabled = state === 'requesting';
    stopButton.disabled = !isStreaming;
    detectionInput.disabled = !isStreaming;
    updateFloatingButtons();
  };

  const unsubscribeState = camera.onStateChange((state) => {
    if (state === 'streaming') {
      soundEnabled = false;
      overlayVisible = true;
      lastBeepAtMs = -Infinity;
      updateFloatingButtons();
    }

    if (state !== 'streaming' && detectionInput.checked) {
      detectionInput.checked = false;
      stopInferenceLoop();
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
    updateReadout();
  });

  const unsubscribeError = camera.onError((error: CameraServiceError) => {
    cameraErrorMessage = `${error.code} - ${error.message}`;
    updateReadout();
  });

  const unsubscribeMetrics = viewportManager.onChange((metrics) => {
    renderOverlay(metrics);
  });

  const handleStartCamera = async (): Promise<void> => {
    cameraErrorMessage = null;
    updateReadout();
    try {
      await camera.start({ facingMode: 'user', audio: false });
      if (!faceDetector && !handDetector && !modelsLoadPromise) {
        void ensureModelsLoaded().catch(() => undefined);
      }
    } catch {
      // surfaced via onError callback
    }
  };

  const handleStopCamera = (): void => {
    detectionInput.checked = false;
    stopInferenceLoop();
    camera.stop();
  };

  const handleDetectionToggle = async (): Promise<void> => {
    if (!detectionInput.checked) {
      stopInferenceLoop();
      return;
    }

    runtimeErrorMessage = null;
    await startInferenceLoop();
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
    renderOverlay(viewportManager.getMetrics());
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

  startButton.addEventListener('click', handleStartCamera);
  stopButton.addEventListener('click', handleStopCamera);
  detectionInput.addEventListener('change', handleDetectionToggle);
  soundButton.addEventListener('click', handleSoundToggle);
  overlayButton.addEventListener('click', handleOverlayToggle);
  window.addEventListener('pagehide', handlePageHide);

  syncControlsForState();
  updateFloatingButtons();
  updateReadout();

  return () => {
    startButton.removeEventListener('click', handleStartCamera);
    stopButton.removeEventListener('click', handleStopCamera);
    detectionInput.removeEventListener('change', handleDetectionToggle);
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
