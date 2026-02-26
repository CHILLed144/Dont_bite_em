import {
  CameraService,
  type CameraStartOptions,
  type CameraServiceError,
} from '../../services/cameraService';
import { VideoPreviewBinder } from '../../services/videoPreviewBinder';
import { OverlayRenderer } from '../../render/OverlayRenderer';
import { createViewportTransform } from '../../render/ViewportTransform';
import {
  createInferenceController,
  type FaceDetector,
  type HandDetector,
  type InferenceControllerLatest,
  type VideoFrameSource,
} from '../../runtime/InferenceController';
import { InferenceScheduler } from '../../runtime/inferenceScheduler';
import { ViewportManager, type ViewportMetrics } from '../../ui/ViewportManager';
import { createFakeOverlayController } from './fakeOverlayController';
import { TfjsFaceDetector } from '../../ml/TfjsFaceDetector';
import { TfjsHandDetector } from '../../ml/TfjsHandDetector';
import { createNailBiteDetector, type NailBiteResult } from '../nailBite/NailBiteDetector';
import type {
  FaceDetection,
  FaceInferenceSnapshot,
  FaceDetectionResult,
  HandInferenceSnapshot,
  HandDetection,
  HandDetectionResult,
} from '../../contracts';

type InferenceMode = 'fake' | 'tfjs-face';
type ActiveCalibration = { mode: 'neutral' | 'active'; endAtMs: number };
type ModelIndicatorState = 'down' | 'loading' | 'loaded';

class NoopHandDetector implements HandDetector {
  async detect(_frame: VideoFrameSource): Promise<HandDetectionResult> {
    return { hands: [] };
  }
}

class SwitchableHandDetector implements HandDetector {
  private delegate: HandDetector;

  constructor(delegate: HandDetector = new NoopHandDetector()) {
    this.delegate = delegate;
  }

  setDelegate(delegate: HandDetector): void {
    this.delegate = delegate;
  }

  async detect(frame: VideoFrameSource): Promise<HandDetectionResult> {
    return this.delegate.detect(frame);
  }
}

class FallbackHandDetector implements HandDetector {
  private failed = false;
  private readonly fallback = new NoopHandDetector();

  constructor(
    private readonly delegate: HandDetector,
    private readonly onDetectFailure: (error: unknown) => void,
  ) {}

  async detect(frame: VideoFrameSource): Promise<HandDetectionResult> {
    if (this.failed) {
      return this.fallback.detect(frame);
    }

    try {
      return await this.delegate.detect(frame);
    } catch (error) {
      this.failed = true;
      this.onDetectFailure(error);
      throw error;
    }
  }
}

const DEBUG_CAMERA_START_OPTIONS: CameraStartOptions = {
  facingMode: 'user',
  width: 640,
  height: 480,
  frameRate: 24,
  audio: false,
};
const VIDEO_READY_MAX_WAIT_MS = 5000;

function drawDiagnostics(canvasEl: HTMLCanvasElement, metrics: ViewportMetrics): void {
  const ctx = canvasEl.getContext('2d');
  if (!ctx) {
    return;
  }

  const transform = createViewportTransform({
    videoW: metrics.videoW,
    videoH: metrics.videoH,
    canvasW: metrics.canvasW,
    canvasH: metrics.canvasH,
    opts: { mirrorX: metrics.mirrorX, fit: 'contain' },
  });

  const params = transform.getParams();

  ctx.clearRect(0, 0, metrics.canvasW, metrics.canvasH);

  ctx.save();

  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth = Math.max(1, metrics.dpr * 2);
  ctx.strokeRect(params.offsetX, params.offsetY, params.drawW, params.drawH);

  const markerLen = 16 * metrics.dpr;
  const corners = [
    { x: params.offsetX, y: params.offsetY },
    { x: params.offsetX + params.drawW, y: params.offsetY },
    { x: params.offsetX, y: params.offsetY + params.drawH },
    { x: params.offsetX + params.drawW, y: params.offsetY + params.drawH },
  ];

  ctx.strokeStyle = '#39ff88';
  for (const c of corners) {
    ctx.beginPath();
    ctx.moveTo(c.x - markerLen, c.y);
    ctx.lineTo(c.x + markerLen, c.y);
    ctx.moveTo(c.x, c.y - markerLen);
    ctx.lineTo(c.x, c.y + markerLen);
    ctx.stroke();
  }

  const center = transform.videoPxToCanvasPx({
    x: metrics.videoW / 2,
    y: metrics.videoH / 2,
  });
  ctx.strokeStyle = '#ffb84d';
  ctx.beginPath();
  ctx.moveTo(center.x - markerLen, center.y);
  ctx.lineTo(center.x + markerLen, center.y);
  ctx.moveTo(center.x, center.y - markerLen);
  ctx.lineTo(center.x, center.y + markerLen);
  ctx.stroke();

  ctx.font = `${Math.max(12, Math.round(12 * metrics.dpr))}px monospace`;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';

  const lines = [
    `video: ${metrics.videoW}x${metrics.videoH}`,
    `canvas css: ${Math.round(metrics.canvasCssW)}x${Math.round(metrics.canvasCssH)}`,
    `canvas backing: ${metrics.canvasW}x${metrics.canvasH}`,
    `dpr: ${metrics.dpr.toFixed(2)} mirrorX: ${String(metrics.mirrorX)}`,
  ];

  const textPadding = 10 * metrics.dpr;
  const lineH = 16 * metrics.dpr;
  const blockH = lineH * lines.length + textPadding * 2;
  ctx.fillRect(params.offsetX + 8 * metrics.dpr, params.offsetY + 8 * metrics.dpr, 340 * metrics.dpr, blockH);

  ctx.fillStyle = '#ffffff';
  lines.forEach((line, i) => {
    ctx.fillText(
      line,
      params.offsetX + 16 * metrics.dpr,
      params.offsetY + textPadding + lineH + i * lineH,
    );
  });

  ctx.restore();
}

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

function toPrimaryFaceSnapshot(
  face: InferenceControllerLatest['face'] | undefined,
  nowMs: number,
): FaceInferenceSnapshot {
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

function toHandSnapshot(
  hand: InferenceControllerLatest['hand'] | undefined,
  nowMs: number,
): HandInferenceSnapshot {
  if (!hand || hand.ranAtMs !== nowMs) {
    return { hands: [], ranAtMs: nowMs, latencyMs: 0 };
  }
  return hand;
}

class FakeFaceDetector implements FaceDetector {
  public calls = 0;

  private readonly getSimulatedPresent: () => boolean;
  private readonly getMetrics: () => ViewportMetrics | null;

  constructor(args: { getSimulatedPresent: () => boolean; getMetrics: () => ViewportMetrics | null }) {
    this.getSimulatedPresent = args.getSimulatedPresent;
    this.getMetrics = args.getMetrics;
  }

  async detect(_frame: VideoFrameSource): Promise<FaceDetectionResult> {
    this.calls += 1;
    const present = this.getSimulatedPresent();

    if (!present) {
      return { present: false, faces: [] };
    }

    const metrics = this.getMetrics();
    if (!metrics) {
      return { present: true, faces: [] };
    }

    const faceX = 0.2 * metrics.videoW;
    const faceY = 0.2 * metrics.videoH;
    const faceW = 0.4 * metrics.videoW;
    const faceH = 0.4 * metrics.videoH;
    const keypoints = [
      { x: faceX, y: faceY, name: 'tl' },
      { x: faceX + faceW, y: faceY, name: 'tr' },
      { x: faceX, y: faceY + faceH, name: 'bl' },
      { x: faceX + faceW, y: faceY + faceH, name: 'br' },
      { x: faceX + faceW / 2, y: faceY + faceH * 0.7, name: 'mouth_center' },
    ];

    return {
      present: true,
      faces: [
        {
          bbox: { x: faceX, y: faceY, w: faceW, h: faceH },
          score: 0.99,
          keypoints,
        },
      ],
    };
  }
}

class FakeHandDetector implements HandDetector {
  public calls = 0;

  private readonly getSimulatedPresent: () => boolean;
  private readonly getMetrics: () => ViewportMetrics | null;

  constructor(args: { getSimulatedPresent: () => boolean; getMetrics: () => ViewportMetrics | null }) {
    this.getSimulatedPresent = args.getSimulatedPresent;
    this.getMetrics = args.getMetrics;
  }

  async detect(_frame: VideoFrameSource): Promise<HandDetectionResult> {
    this.calls += 1;

    if (!this.getSimulatedPresent()) {
      return { hands: [] };
    }

    const metrics = this.getMetrics();
    if (!metrics) {
      return { hands: [] };
    }

    const faceX = 0.2 * metrics.videoW;
    const faceY = 0.2 * metrics.videoH;
    const faceW = 0.4 * metrics.videoW;
    const faceH = 0.4 * metrics.videoH;

    return {
      hands: [
        {
          keypoints: [
            { x: faceX + faceW * 0.75, y: faceY + faceH * 0.15 },
            { x: faceX + faceW * 0.85, y: faceY + faceH * 0.25 },
            { x: faceX + faceW * 0.95, y: faceY + faceH * 0.35 },
            { x: faceX + faceW * 0.8, y: faceY + faceH * 0.45 },
            { x: faceX + faceW * 0.9, y: faceY + faceH * 0.55 },
          ],
        },
      ],
    };
  }
}

export function mountViewportDebug(root: HTMLElement): () => void {
  const camera = new CameraService();

  const title = document.createElement('h1');
  title.textContent = 'ViewportDebug';

  const controls = document.createElement('div');
  controls.className = 'vp-controls';

  const startButton = document.createElement('button');
  startButton.type = 'button';
  startButton.textContent = 'Start';

  const stopButton = document.createElement('button');
  stopButton.type = 'button';
  stopButton.textContent = 'Stop';

  const mirrorLabel = document.createElement('label');
  mirrorLabel.className = 'vp-toggle';
  const mirrorInput = document.createElement('input');
  mirrorInput.type = 'checkbox';
  mirrorInput.checked = false;
  mirrorLabel.append(mirrorInput, document.createTextNode(' MirrorX'));

  const fakeOverlayLabel = document.createElement('label');
  fakeOverlayLabel.className = 'vp-toggle';
  const fakeOverlayInput = document.createElement('input');
  fakeOverlayInput.type = 'checkbox';
  fakeOverlayInput.checked = false;
  fakeOverlayLabel.append(fakeOverlayInput, document.createTextNode(' Fake overlay'));

  const inferenceLabel = document.createElement('label');
  inferenceLabel.className = 'vp-toggle';
  const inferenceInput = document.createElement('input');
  inferenceInput.type = 'checkbox';
  inferenceInput.checked = false;
  inferenceLabel.append(inferenceInput, document.createTextNode(' Inference'));

  const modeLabel = document.createElement('label');
  modeLabel.className = 'vp-toggle';
  modeLabel.append(document.createTextNode(' Mode: '));
  const modeSelect = document.createElement('select');
  const fakeOption = document.createElement('option');
  fakeOption.value = 'fake';
  fakeOption.textContent = 'Fake';
  const tfjsFaceOption = document.createElement('option');
  tfjsFaceOption.value = 'tfjs-face';
  tfjsFaceOption.textContent = 'TFJS Face';
  modeSelect.append(fakeOption, tfjsFaceOption);
  modeSelect.value = 'tfjs-face';
  modeLabel.append(modeSelect);

  const simulateFaceLabel = document.createElement('label');
  simulateFaceLabel.className = 'vp-toggle';
  const simulateFaceInput = document.createElement('input');
  simulateFaceInput.type = 'checkbox';
  simulateFaceInput.checked = false;
  simulateFaceLabel.append(simulateFaceInput, document.createTextNode(' Simulate face present'));

  const handTfjsLabel = document.createElement('label');
  handTfjsLabel.className = 'vp-toggle';
  const handTfjsInput = document.createElement('input');
  handTfjsInput.type = 'checkbox';
  handTfjsInput.checked = true;
  handTfjsLabel.append(handTfjsInput, document.createTextNode(' Hand detector: TFJS'));

  const nailBiteOverlayLabel = document.createElement('label');
  nailBiteOverlayLabel.className = 'vp-toggle';
  const nailBiteOverlayInput = document.createElement('input');
  nailBiteOverlayInput.type = 'checkbox';
  nailBiteOverlayInput.checked = true;
  nailBiteOverlayLabel.append(nailBiteOverlayInput, document.createTextNode(' Nail-bite overlay'));

  controls.append(
    startButton,
    stopButton,
    mirrorLabel,
    fakeOverlayLabel,
    inferenceLabel,
    modeLabel,
    simulateFaceLabel,
    handTfjsLabel,
    nailBiteOverlayLabel,
  );

  const stateLine = document.createElement('p');
  const stateValue = document.createElement('span');
  stateValue.textContent = camera.getState();
  stateLine.textContent = 'State: ';
  stateLine.append(stateValue);

  const errorLine = document.createElement('p');
  errorLine.textContent = 'Error: none';

  const stage = document.createElement('div');
  stage.className = 'vp-stage';

  const video = document.createElement('video');
  video.autoplay = false;
  video.playsInline = true;
  video.muted = true;
  video.className = 'vp-video';

  const canvas = document.createElement('canvas');
  canvas.className = 'vp-canvas';

  stage.append(video, canvas);

  const metricsLine = document.createElement('p');
  metricsLine.className = 'vp-metrics';
  metricsLine.textContent = 'Metrics: waiting for video metadata';

  const inferenceLine = document.createElement('p');
  inferenceLine.className = 'vp-metrics';
  inferenceLine.textContent = 'Inference: off';

  const startupTimingLine = document.createElement('p');
  startupTimingLine.className = 'vp-metrics';
  startupTimingLine.textContent = 'Startup timing: idle';

  const modelStatusPanel = document.createElement('div');
  modelStatusPanel.className = 'vp-model-status';

  const faceStatusRow = document.createElement('p');
  faceStatusRow.className = 'vp-model-row';
  const faceStatusLabel = document.createElement('span');
  faceStatusLabel.textContent = 'Face detection model';
  const faceStatusDot = document.createElement('span');
  faceStatusDot.className = 'vp-model-dot';
  faceStatusDot.dataset.state = 'down';
  const faceStatusText = document.createElement('span');
  faceStatusText.className = 'vp-model-text';
  faceStatusRow.append(faceStatusLabel, faceStatusDot, faceStatusText);

  const handStatusRow = document.createElement('p');
  handStatusRow.className = 'vp-model-row';
  const handStatusLabel = document.createElement('span');
  handStatusLabel.textContent = 'Hand detection model';
  const handStatusDot = document.createElement('span');
  handStatusDot.className = 'vp-model-dot';
  handStatusDot.dataset.state = 'down';
  const handStatusText = document.createElement('span');
  handStatusText.className = 'vp-model-text';
  handStatusRow.append(handStatusLabel, handStatusDot, handStatusText);

  modelStatusPanel.append(faceStatusRow, handStatusRow);

  const nailBitePanel = document.createElement('div');
  nailBitePanel.className = 'vp-metrics';

  const nailBiteStateLine = document.createElement('p');
  nailBiteStateLine.textContent = 'Nail-bite: state=unknown score01=0.000 distanceNorm=n/a';

  const nailBiteThresholdLine = document.createElement('p');
  nailBiteThresholdLine.textContent = 'Nail-bite thresholds: enter=0.350 exit=0.450';

  const calibrationControls = document.createElement('div');
  calibrationControls.className = 'vp-controls';
  const calibrateNeutralButton = document.createElement('button');
  calibrateNeutralButton.type = 'button';
  calibrateNeutralButton.textContent = 'Calibrate neutral (2s)';
  const calibrateBitingButton = document.createElement('button');
  calibrateBitingButton.type = 'button';
  calibrateBitingButton.textContent = 'Calibrate biting (2s)';
  calibrationControls.append(calibrateNeutralButton, calibrateBitingButton);

  const calibrationLine = document.createElement('p');
  calibrationLine.textContent = 'Calibration: idle';

  const nailBiteHintLine = document.createElement('p');
  nailBiteHintLine.textContent = '';

  nailBitePanel.append(
    nailBiteStateLine,
    nailBiteThresholdLine,
    calibrationControls,
    calibrationLine,
    nailBiteHintLine,
  );

  root.replaceChildren(
    title,
    controls,
    stateLine,
    errorLine,
    stage,
    metricsLine,
    inferenceLine,
    startupTimingLine,
    modelStatusPanel,
    nailBitePanel,
  );

  const preview = new VideoPreviewBinder(camera, video);
  preview.attach();

  const viewportManager = new ViewportManager({
    videoEl: video,
    canvasEl: canvas,
    mirrorX: mirrorInput.checked,
  });
  viewportManager.start();

  const fakeOverlayController = createFakeOverlayController({
    canvasEl: canvas,
    drawBase: (metrics) => {
      drawDiagnostics(canvas, metrics);
    },
  });

  const ctx = canvas.getContext('2d');
  let inferenceRafId: number | null = null;
  let inferenceInFlight = false;
  let inferenceLoopGeneration = 0;
  let inferenceRenderer: OverlayRenderer | null = null;
  let inferenceScheduler: InferenceScheduler | null = null;
  let inferenceController: ReturnType<typeof createInferenceController> | null = null;
  let fakeFaceDetector: FakeFaceDetector | null = null;
  let fakeHandDetector: FakeHandDetector | null = null;
  let tfjsFaceDetector: TfjsFaceDetector | null = null;
  let tfjsHandDetector: TfjsHandDetector | null = null;
  let faceRuns = 0;
  let handRuns = 0;
  let lastFaceRanAtMs: number | null = null;
  let lastHandRanAtMs: number | null = null;
  let faceModelState: ModelIndicatorState = 'down';
  let handModelState: ModelIndicatorState = 'down';
  let faceLoadStartAtMs: number | null = null;
  let handLoadStartAtMs: number | null = null;
  let faceLoadedMs: number | null = null;
  let handLoadedMs: number | null = null;
  let startClickedAtMs: number | null = null;
  let startToModelsReadyMs: number | null = null;
  let startToFirstOverlayMs: number | null = null;
  let startToFirstFaceMs: number | null = null;
  const nailBiteDetector = createNailBiteDetector();
  let nailBiteResult: NailBiteResult = nailBiteDetector.getState();
  let activeCalibration: ActiveCalibration | null = null;

  const ensureVideoFrameReady = async (): Promise<void> => {
    const playResult = video.play();
    if (playResult && typeof playResult.catch === 'function') {
      await playResult.catch(() => undefined);
    }

    if (
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      video.videoWidth > 0 &&
      video.videoHeight > 0
    ) {
      viewportManager.refresh();
      return;
    }

    const startedAtMs = performance.now();
    await new Promise<void>((resolve) => {
      const waitForFrame = (): void => {
        const hasFrame =
          video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          video.videoWidth > 0 &&
          video.videoHeight > 0;
        const timedOut = performance.now() - startedAtMs >= VIDEO_READY_MAX_WAIT_MS;

        if (hasFrame || timedOut) {
          viewportManager.refresh();
          resolve();
          return;
        }

        requestAnimationFrame(waitForFrame);
      };
      waitForFrame();
    });
  };

  const syncControlsForState = (): void => {
    const state = camera.getState();
    startButton.hidden = state === 'streaming';
    startButton.disabled = state === 'requesting';
  };

  const getCurrentMode = (): InferenceMode => modeSelect.value as InferenceMode;

  const updateModeControls = (): void => {
    const isFake = getCurrentMode() === 'fake';
    simulateFaceLabel.hidden = !isFake;
    handTfjsLabel.hidden = isFake;
  };

  // Keep ViewportDebug close to Demo startup behavior: single "Start" path.
  const lockDebugToggles = (): void => {
    mirrorLabel.hidden = true;
    fakeOverlayLabel.hidden = true;
    inferenceLabel.hidden = true;
    modeLabel.hidden = true;
    simulateFaceLabel.hidden = true;
    handTfjsLabel.hidden = true;
    nailBiteOverlayLabel.hidden = true;
  };

  const formatElapsed = (elapsedMs: number): string => `${(elapsedMs / 1000).toFixed(2)}s`;

  const statusTextFor = (
    state: ModelIndicatorState,
    loadedMs: number | null,
  ): string => {
    if (state === 'loaded') {
      return loadedMs === null ? 'loaded' : `loaded in ${formatElapsed(loadedMs)}`;
    }
    if (state === 'loading') {
      return 'loading...';
    }
    return 'down';
  };

  const updateModelStatusReadout = (): void => {
    faceStatusDot.dataset.state = faceModelState;
    handStatusDot.dataset.state = handModelState;
    faceStatusText.textContent = statusTextFor(faceModelState, faceLoadedMs);
    handStatusText.textContent = statusTextFor(handModelState, handLoadedMs);
  };

  const updateStartupTimingReadout = (): void => {
    const modelsReadyText =
      startToModelsReadyMs === null ? 'n/a' : formatElapsed(startToModelsReadyMs);
    const firstOverlayText =
      startToFirstOverlayMs === null ? 'n/a' : formatElapsed(startToFirstOverlayMs);
    const firstFaceText =
      startToFirstFaceMs === null ? 'n/a' : formatElapsed(startToFirstFaceMs);
    startupTimingLine.textContent =
      `Startup timing: start->modelsReady=${modelsReadyText} ` +
      `| start->firstOverlay=${firstOverlayText} ` +
      `| start->firstFace=${firstFaceText}`;
  };

  const updateInferenceReadout = (latest?: InferenceControllerLatest): void => {
    const mode = getCurrentMode();
    const enabled = inferenceInput.checked ? 'on' : 'off';
    const handTfjsEnabled = handTfjsInput.checked ? 'on' : 'off';
    const facePresent = inferenceScheduler?.isFacePresent() ?? false;
    const faceLatency = latest?.face?.latencyMs;
    const handLatency = latest?.hand?.latencyMs;
    const handsDetected = latest?.hand?.hands.length ?? 0;

    inferenceLine.textContent =
      `Inference: ${enabled} | mode=${mode} ` +
      `faceRuns=${faceRuns} ` +
      `handRuns=${handRuns} ` +
      `handsDetected=${handsDetected} ` +
      `handTfjs=${handTfjsEnabled} ` +
      `facePresent=${String(facePresent)} ` +
      `lastFaceLatencyMs=${typeof faceLatency === 'number' ? faceLatency.toFixed(1) : 'n/a'} ` +
      `lastHandLatencyMs=${typeof handLatency === 'number' ? handLatency.toFixed(1) : 'n/a'}`;
  };

  const updateNailBiteReadout = (nowMs: number, latest?: InferenceControllerLatest): void => {
    if (activeCalibration && nowMs >= activeCalibration.endAtMs) {
      activeCalibration = null;
    }
    if (activeCalibration && nailBiteResult.debug?.inCalibration === false) {
      activeCalibration = null;
    }

    nailBiteStateLine.textContent =
      `Nail-bite: state=${nailBiteResult.state} ` +
      `score01=${nailBiteResult.score01.toFixed(3)} ` +
      `distanceNorm=${typeof nailBiteResult.distanceNorm === 'number' ? nailBiteResult.distanceNorm.toFixed(3) : 'n/a'}`;
    nailBiteThresholdLine.textContent =
      `Nail-bite thresholds: enter=${nailBiteResult.thresholds.enter.toFixed(3)} ` +
      `exit=${nailBiteResult.thresholds.exit.toFixed(3)}`;

    if (activeCalibration) {
      const remainingMs = Math.max(0, activeCalibration.endAtMs - nowMs);
      calibrationLine.textContent = `Calibration: capturing ${activeCalibration.mode} (${Math.ceil(remainingMs)}ms remaining)`;
    } else {
      calibrationLine.textContent = 'Calibration: idle';
    }

    const inferenceOn = inferenceInput.checked;
    const calibrationLocked = activeCalibration !== null;
    calibrateNeutralButton.disabled = !inferenceOn || calibrationLocked;
    calibrateBitingButton.disabled = !inferenceOn || calibrationLocked;

    const faceCount = latest?.face?.faces.length ?? 0;
    if (nailBiteResult.state === 'unknown' && faceCount > 0) {
      nailBiteHintLine.textContent = 'Hint: mouth keypoint missing';
    } else {
      nailBiteHintLine.textContent = '';
    }
  };

  const stopInferenceLoop = (opts?: { disposeTfjs?: boolean }): void => {
    const disposeTfjs = opts?.disposeTfjs ?? true;
    inferenceLoopGeneration += 1;
    inferenceInFlight = false;
    if (inferenceRafId !== null) {
      cancelAnimationFrame(inferenceRafId);
      inferenceRafId = null;
    }
    inferenceRenderer = null;
    inferenceScheduler = null;
    inferenceController = null;
    fakeFaceDetector = null;
    fakeHandDetector = null;
    if (disposeTfjs) {
      tfjsFaceDetector?.dispose();
      tfjsFaceDetector = null;
      tfjsHandDetector?.dispose();
      tfjsHandDetector = null;
    }
    faceRuns = 0;
    handRuns = 0;
    lastFaceRanAtMs = null;
    lastHandRanAtMs = null;
    faceModelState = 'down';
    handModelState = 'down';
    faceLoadStartAtMs = null;
    handLoadStartAtMs = null;
    faceLoadedMs = null;
    handLoadedMs = null;
    startToModelsReadyMs = null;
    startToFirstOverlayMs = null;
    startToFirstFaceMs = null;
    updateModelStatusReadout();
    updateStartupTimingReadout();
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  const renderInferenceOverlay = (
    metrics: ViewportMetrics,
    latest: InferenceControllerLatest,
    showNailBiteOverlay: boolean,
  ): void => {
    if (!ctx) {
      return;
    }

    drawDiagnostics(canvas, metrics);

    const transform = createViewportTransform({
      videoW: metrics.videoW,
      videoH: metrics.videoH,
      canvasW: metrics.canvasW,
      canvasH: metrics.canvasH,
      opts: { mirrorX: metrics.mirrorX, fit: 'contain' },
    });

    if (inferenceRenderer) {
      inferenceRenderer.setTransform(transform);
    } else {
      inferenceRenderer = new OverlayRenderer(ctx, transform);
    }

    const faces: FaceDetection[] = latest.face?.faces ?? [];
    const hands: HandDetection[] = latest.hand?.hands ?? [];

    ctx.save();
    ctx.strokeStyle = '#ff3b30';
    ctx.fillStyle = '#ff3b30';
    ctx.lineWidth = Math.max(2, metrics.dpr * 2);
    inferenceRenderer.drawFaces(faces, { showScores: true, showKeypointNames: true });
    ctx.strokeStyle = '#39ff88';
    ctx.fillStyle = '#39ff88';
    inferenceRenderer.drawHands(hands);
    ctx.fillStyle = '#ffffff';
    inferenceRenderer.drawStats({
      faceMs: latest.face?.latencyMs,
      handMs: latest.hand?.latencyMs,
    });
    ctx.restore();

    if (showNailBiteOverlay) {
      ctx.save();
      const lineH = 16 * metrics.dpr;
      const padding = 8 * metrics.dpr;
      const badge = `nail-bite: ${nailBiteResult.state} (${nailBiteResult.score01.toFixed(2)})`;
      const badgeW = 270 * metrics.dpr;
      const badgeH = 36 * metrics.dpr;
      const badgeX = metrics.canvasW - badgeW - 8 * metrics.dpr;
      const badgeY = 8 * metrics.dpr;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
      ctx.fillStyle = '#ffffff';
      ctx.font = `${Math.max(12, Math.round(12 * metrics.dpr))}px monospace`;
      ctx.fillText(badge, badgeX + padding, badgeY + lineH + 2 * metrics.dpr);

      const mouth = nailBiteResult.debug?.mouth;
      const handPoint = nailBiteResult.debug?.handPoint;
      if (mouth && handPoint) {
        const mouthCanvas = transform.videoPxToCanvasPx(mouth);
        const handCanvas = transform.videoPxToCanvasPx(handPoint);
        ctx.strokeStyle = nailBiteResult.state === 'biting' ? '#ff3b30' : '#39ff88';
        ctx.lineWidth = Math.max(2, metrics.dpr * 2);
        ctx.beginPath();
        ctx.moveTo(mouthCanvas.x, mouthCanvas.y);
        ctx.lineTo(handCanvas.x, handCanvas.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.font = `${Math.max(12, Math.round(12 * metrics.dpr))}px monospace`;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    const lines = [
      `mode: ${getCurrentMode()}`,
      `faceRuns: ${faceRuns}`,
      `handRuns: ${handRuns}`,
      `lastFaceLatencyMs: ${typeof latest.face?.latencyMs === 'number' ? latest.face.latencyMs.toFixed(1) : 'n/a'}`,
      `lastHandLatencyMs: ${typeof latest.hand?.latencyMs === 'number' ? latest.hand.latencyMs.toFixed(1) : 'n/a'}`,
      `facePresent: ${String(inferenceScheduler?.isFacePresent() ?? false)}`,
    ];
    const lineH = 16 * metrics.dpr;
    const textPadding = 8 * metrics.dpr;
    const blockW = 290 * metrics.dpr;
    const blockH = lines.length * lineH + textPadding * 2;
    ctx.fillRect(8 * metrics.dpr, metrics.canvasH - blockH - 8 * metrics.dpr, blockW, blockH);
    ctx.fillStyle = '#ffffff';
    lines.forEach((line, i) => {
      ctx.fillText(line, 16 * metrics.dpr, metrics.canvasH - blockH + textPadding + lineH * (i + 1) - 8 * metrics.dpr);
    });
    ctx.restore();
  };

  const startInferenceLoop = async (): Promise<void> => {
    const generation = inferenceLoopGeneration + 1;
    inferenceLoopGeneration = generation;
    const isGenerationActive = (): boolean =>
      inferenceInput.checked && generation === inferenceLoopGeneration;

    if (camera.getState() !== 'streaming') {
      try {
        await camera.start(DEBUG_CAMERA_START_OPTIONS);
      } catch {
        inferenceInput.checked = false;
        updateInferenceReadout();
        return;
      }
    }

    await ensureVideoFrameReady();

    if (!isGenerationActive()) {
      return;
    }

    const mode = getCurrentMode();
    let faceDetector: FaceDetector;
    let handDetector: HandDetector;
    let warmupPromise: Promise<void> | null = null;

    if (mode === 'tfjs-face') {
      faceModelState = 'loading';
      faceLoadStartAtMs = performance.now();
      faceLoadedMs = null;
      handModelState = handTfjsInput.checked ? 'loading' : 'down';
      handLoadStartAtMs = handTfjsInput.checked ? performance.now() : null;
      handLoadedMs = null;
      updateModelStatusReadout();

      const tfjsDetector = new TfjsFaceDetector({ runtime: 'tfjs', maxFaces: 2, scoreThreshold: 0.5 });
      try {
        await tfjsDetector.load();
        faceModelState = 'loaded';
        faceLoadedMs = faceLoadStartAtMs === null ? null : performance.now() - faceLoadStartAtMs;
        updateModelStatusReadout();
      } catch (error) {
        faceModelState = 'down';
        faceLoadStartAtMs = null;
        faceLoadedMs = null;
        handModelState = 'down';
        handLoadStartAtMs = null;
        handLoadedMs = null;
        updateModelStatusReadout();
        const message = error instanceof Error ? error.message : String(error);
        errorLine.textContent =
          `Error: TFJS face load failed (${message}). Falling back to Fake mode.`;
        modeSelect.value = 'fake';
        updateModeControls();
        await startInferenceLoop();
        return;
      }

      tfjsFaceDetector = tfjsDetector;
      inferenceScheduler = new InferenceScheduler({ faceFps: 12, handFps: 6, faceGraceMs: 500 });
      faceDetector = tfjsDetector;
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        warmupPromise = tfjsDetector.detect(video).then(() => undefined).catch(() => undefined);
      }

      const switchableHandDetector = new SwitchableHandDetector(new NoopHandDetector());
      handDetector = switchableHandDetector;
      if (!handTfjsInput.checked) {
        handModelState = 'down';
        handLoadStartAtMs = null;
        handLoadedMs = null;
        if (startClickedAtMs !== null && startToModelsReadyMs === null) {
          startToModelsReadyMs = performance.now() - startClickedAtMs;
          updateStartupTimingReadout();
        }
        updateModelStatusReadout();
      } else {
        const tfjsHand = new TfjsHandDetector({ runtime: 'tfjs', maxHands: 2, modelType: 'full' });
        void tfjsHand
          .load()
          .then(() => {
            if (!isGenerationActive()) {
              tfjsHand.dispose();
              return;
            }

            handModelState = 'loaded';
            handLoadedMs = handLoadStartAtMs === null ? null : performance.now() - handLoadStartAtMs;
            if (startClickedAtMs !== null && startToModelsReadyMs === null) {
              startToModelsReadyMs = performance.now() - startClickedAtMs;
              updateStartupTimingReadout();
            }
            updateModelStatusReadout();
            tfjsHandDetector = tfjsHand;
            switchableHandDetector.setDelegate(
              new FallbackHandDetector(tfjsHand, () => {
                tfjsHand.dispose();
                if (tfjsHandDetector === tfjsHand) {
                  tfjsHandDetector = null;
                }
                switchableHandDetector.setDelegate(new NoopHandDetector());
                handTfjsInput.checked = false;
                handModelState = 'down';
                handLoadStartAtMs = null;
                handLoadedMs = null;
                updateModelStatusReadout();
              }),
            );
          })
          .catch((error) => {
            if (!isGenerationActive()) {
              tfjsHand.dispose();
              return;
            }

            handModelState = 'down';
            handLoadStartAtMs = null;
            handLoadedMs = null;
            if (startClickedAtMs !== null && startToModelsReadyMs === null) {
              startToModelsReadyMs = performance.now() - startClickedAtMs;
              updateStartupTimingReadout();
            }
            updateModelStatusReadout();
            const message = error instanceof Error ? error.message : String(error);
            errorLine.textContent =
              `Error: TFJS hand load failed (${message}). Falling back to no-op hand detector.`;
            handTfjsInput.checked = false;
            switchableHandDetector.setDelegate(new NoopHandDetector());
          });
      }
      fakeFaceDetector = null;
      fakeHandDetector = null;
    } else {
      faceModelState = 'down';
      handModelState = 'down';
      faceLoadStartAtMs = null;
      handLoadStartAtMs = null;
      faceLoadedMs = null;
      handLoadedMs = null;
      updateModelStatusReadout();
      fakeFaceDetector = new FakeFaceDetector({
        getSimulatedPresent: () => simulateFaceInput.checked,
        getMetrics: () => viewportManager.getMetrics(),
      });
      fakeHandDetector = new FakeHandDetector({
        getSimulatedPresent: () => simulateFaceInput.checked,
        getMetrics: () => viewportManager.getMetrics(),
      });
      inferenceScheduler = new InferenceScheduler({ faceFps: 12, handFps: 6, faceGraceMs: 500 });
      faceDetector = fakeFaceDetector;
      handDetector = fakeHandDetector;
      tfjsFaceDetector = null;
      tfjsHandDetector = null;
    }
    inferenceController = createInferenceController({
      scheduler: inferenceScheduler,
      faceDetector,
      handDetector,
    });

    fakeOverlayController.setEnabled(false);
    faceRuns = 0;
    handRuns = 0;
    lastFaceRanAtMs = null;
    lastHandRanAtMs = null;

    const runFrame = (): void => {
      if (!isGenerationActive()) {
        return;
      }

      if (inferenceInFlight) {
        inferenceRafId = requestAnimationFrame(runFrame);
        return;
      }

      if (warmupPromise) {
        inferenceInFlight = true;
        const pendingWarmup = warmupPromise;
        warmupPromise = null;
        void pendingWarmup.finally(() => {
          inferenceInFlight = false;
          if (isGenerationActive()) {
            inferenceRafId = requestAnimationFrame(runFrame);
          }
        });
        return;
      }

      inferenceInFlight = true;

      const nowMs = performance.now();
      const frame = video;
      const activeController = inferenceController;

      if (!activeController) {
        inferenceInFlight = false;
        inferenceRafId = requestAnimationFrame(runFrame);
        return;
      }

      void activeController
        .tick(nowMs, frame)
        .then(() => {
          if (!inferenceInput.checked || generation !== inferenceLoopGeneration) {
            return;
          }

          const latest = activeController.getLatest();
          if (
            startClickedAtMs !== null &&
            startToFirstFaceMs === null &&
            (latest.face?.faces.length ?? 0) > 0
          ) {
            startToFirstFaceMs = performance.now() - startClickedAtMs;
            updateStartupTimingReadout();
          }
          if (typeof latest.face?.ranAtMs === 'number' && latest.face.ranAtMs !== lastFaceRanAtMs) {
            lastFaceRanAtMs = latest.face.ranAtMs;
            faceRuns += 1;
          }
          if (typeof latest.hand?.ranAtMs === 'number' && latest.hand.ranAtMs !== lastHandRanAtMs) {
            lastHandRanAtMs = latest.hand.ranAtMs;
            handRuns += 1;
          }
          const lastError = latest.errors[latest.errors.length - 1];
          if (lastError) {
            errorLine.textContent = `Error: ${lastError.kind} detect failed - ${lastError.message}`;
          }

          const primaryFaceSnap = toPrimaryFaceSnapshot(latest.face, nowMs);
          const handSnap = toHandSnapshot(latest.hand, nowMs);
          nailBiteResult = nailBiteDetector.update(nowMs, primaryFaceSnap, handSnap);

          const freshMetrics = viewportManager.getMetrics();
          if (freshMetrics) {
            if (startClickedAtMs !== null && startToFirstOverlayMs === null) {
              startToFirstOverlayMs = performance.now() - startClickedAtMs;
              updateStartupTimingReadout();
            }
            renderInferenceOverlay(freshMetrics, latest, nailBiteOverlayInput.checked);
          } else {
            viewportManager.refresh();
          }
          updateInferenceReadout(latest);
          updateNailBiteReadout(nowMs, latest);
        })
        .finally(() => {
          inferenceInFlight = false;
          if (inferenceInput.checked && generation === inferenceLoopGeneration) {
            inferenceRafId = requestAnimationFrame(runFrame);
          }
        });
    };

    updateInferenceReadout();
    inferenceRafId = requestAnimationFrame(runFrame);
  };

  const renderFromMetrics = (metrics: ViewportMetrics | null): void => {
    fakeOverlayController.setMetrics(metrics);

    if (!metrics) {
      metricsLine.textContent = 'Metrics: waiting for video metadata';
      return;
    }

    metricsLine.textContent =
      `Metrics: video=${metrics.videoW}x${metrics.videoH}, css=${Math.round(metrics.canvasCssW)}x${Math.round(metrics.canvasCssH)}, ` +
      `backing=${metrics.canvasW}x${metrics.canvasH}, dpr=${metrics.dpr.toFixed(2)}, mirrorX=${String(metrics.mirrorX)}`;

    if (inferenceInput.checked) {
      return;
    }

    if (!fakeOverlayInput.checked) {
      drawDiagnostics(canvas, metrics);
      return;
    }
  };

  const unsubscribeState = camera.onStateChange((state) => {
    stateValue.textContent = state;
    syncControlsForState();
  });

  const unsubscribeError = camera.onError((error: CameraServiceError) => {
    errorLine.textContent = `Error: ${error.code} - ${error.message}`;
  });

  const unsubscribeMetrics = viewportManager.onChange((metrics) => {
    renderFromMetrics(metrics);
  });

  const handleStartClick = async (): Promise<void> => {
    errorLine.textContent = 'Error: none';
    startClickedAtMs = performance.now();
    startToModelsReadyMs = null;
    startToFirstOverlayMs = null;
    startToFirstFaceMs = null;
    updateStartupTimingReadout();
    try {
      await camera.start(DEBUG_CAMERA_START_OPTIONS);
      inferenceInput.checked = true;
      await startInferenceLoop();
    } catch {
      // surfaced via onError callback
    }
  };

  const handleStopClick = (): void => {
    inferenceInput.checked = false;
    stopInferenceLoop();
    camera.stop();
    fakeOverlayController.setEnabled(fakeOverlayInput.checked);
    renderFromMetrics(viewportManager.getMetrics());
    updateInferenceReadout();
    updateNailBiteReadout(performance.now(), inferenceController?.getLatest());
  };

  const applyMirrorMode = (): void => {
    const mirror = mirrorInput.checked;
    video.style.transform = mirror ? 'scaleX(-1)' : '';
    viewportManager.setMirrorX(mirror);
    renderFromMetrics(viewportManager.getMetrics());
  };

  const handleMirrorChange = (): void => {
    applyMirrorMode();
  };

  const handleFakeOverlayChange = (): void => {
    if (inferenceInput.checked) {
      fakeOverlayController.setEnabled(false);
      return;
    }

    fakeOverlayController.setEnabled(fakeOverlayInput.checked);
  };

  const handleInferenceChange = async (): Promise<void> => {
    if (!inferenceInput.checked) {
      stopInferenceLoop();
      fakeOverlayController.setEnabled(fakeOverlayInput.checked);
      renderFromMetrics(viewportManager.getMetrics());
      updateInferenceReadout();
      updateNailBiteReadout(performance.now(), inferenceController?.getLatest());
      return;
    }

    errorLine.textContent = 'Error: none';
    await startInferenceLoop();
  };

  const handleModeChange = async (): Promise<void> => {
    updateModeControls();
    const latest = inferenceController?.getLatest();
    updateInferenceReadout(latest);

    if (!inferenceInput.checked) {
      return;
    }

    stopInferenceLoop();
    errorLine.textContent = 'Error: none';
    await startInferenceLoop();
  };

  const handleSimulateFaceChange = (): void => {
    const latest = inferenceController?.getLatest();
    updateInferenceReadout(latest);
    updateNailBiteReadout(performance.now(), latest);
  };

  const handleHandTfjsChange = async (): Promise<void> => {
    const latest = inferenceController?.getLatest();
    updateInferenceReadout(latest);

    if (!inferenceInput.checked) {
      return;
    }

    stopInferenceLoop();
    errorLine.textContent = 'Error: none';
    await startInferenceLoop();
  };

  const handlePageHide = (): void => {
    stopInferenceLoop();
    fakeOverlayController.dispose();
    preview.detach();
    camera.stop();
    viewportManager.stop();
  };

  const startCalibration = (mode: 'neutral' | 'active'): void => {
    const nowMs = performance.now();
    if (activeCalibration !== null || !inferenceInput.checked) {
      updateNailBiteReadout(nowMs, inferenceController?.getLatest());
      return;
    }
    nailBiteDetector.startCalibration(mode, nowMs, 2000);
    activeCalibration = { mode, endAtMs: nowMs + 2000 };
    updateNailBiteReadout(nowMs, inferenceController?.getLatest());
  };

  const handleCalibrateNeutral = (): void => {
    startCalibration('neutral');
  };

  const handleCalibrateBiting = (): void => {
    startCalibration('active');
  };

  startButton.addEventListener('click', handleStartClick);
  stopButton.addEventListener('click', handleStopClick);
  mirrorInput.addEventListener('change', handleMirrorChange);
  fakeOverlayInput.addEventListener('change', handleFakeOverlayChange);
  inferenceInput.addEventListener('change', handleInferenceChange);
  modeSelect.addEventListener('change', handleModeChange);
  simulateFaceInput.addEventListener('change', handleSimulateFaceChange);
  handTfjsInput.addEventListener('change', handleHandTfjsChange);
  calibrateNeutralButton.addEventListener('click', handleCalibrateNeutral);
  calibrateBitingButton.addEventListener('click', handleCalibrateBiting);
  window.addEventListener('pagehide', handlePageHide);

  syncControlsForState();
  updateModeControls();
  lockDebugToggles();
  updateModelStatusReadout();
  updateStartupTimingReadout();
  applyMirrorMode();
  renderFromMetrics(viewportManager.getMetrics());
  updateInferenceReadout();
  updateNailBiteReadout(performance.now(), inferenceController?.getLatest());

  return () => {
    startButton.removeEventListener('click', handleStartClick);
    stopButton.removeEventListener('click', handleStopClick);
    mirrorInput.removeEventListener('change', handleMirrorChange);
    fakeOverlayInput.removeEventListener('change', handleFakeOverlayChange);
    inferenceInput.removeEventListener('change', handleInferenceChange);
    modeSelect.removeEventListener('change', handleModeChange);
    simulateFaceInput.removeEventListener('change', handleSimulateFaceChange);
    handTfjsInput.removeEventListener('change', handleHandTfjsChange);
    calibrateNeutralButton.removeEventListener('click', handleCalibrateNeutral);
    calibrateBitingButton.removeEventListener('click', handleCalibrateBiting);
    window.removeEventListener('pagehide', handlePageHide);

    unsubscribeState();
    unsubscribeError();
    unsubscribeMetrics();

    stopInferenceLoop();
    fakeOverlayController.dispose();
    viewportManager.stop();
    preview.detach();
    camera.stop();
  };
}
