import {
  CameraService,
  type CameraServiceError,
} from '../../services/cameraService';
import { VideoPreviewBinder } from '../../services/videoPreviewBinder';
import { createViewportTransform } from '../../render/ViewportTransform';
import { ViewportManager, type ViewportMetrics } from '../../ui/ViewportManager';
import { createFakeOverlayController } from './fakeOverlayController';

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

  controls.append(startButton, stopButton, mirrorLabel, fakeOverlayLabel);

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

  root.replaceChildren(title, controls, stateLine, errorLine, stage, metricsLine);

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

  const syncControlsForState = (): void => {
    const state = camera.getState();
    startButton.hidden = state === 'streaming';
    startButton.disabled = state === 'requesting';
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
    try {
      await camera.start({ facingMode: 'user', audio: false });
    } catch {
      // surfaced via onError callback
    }
  };

  const handleStopClick = (): void => {
    camera.stop();
    renderFromMetrics(viewportManager.getMetrics());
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
    fakeOverlayController.setEnabled(fakeOverlayInput.checked);
  };

  const handlePageHide = (): void => {
    fakeOverlayController.dispose();
    preview.detach();
    camera.stop();
    viewportManager.stop();
  };

  startButton.addEventListener('click', handleStartClick);
  stopButton.addEventListener('click', handleStopClick);
  mirrorInput.addEventListener('change', handleMirrorChange);
  fakeOverlayInput.addEventListener('change', handleFakeOverlayChange);
  window.addEventListener('pagehide', handlePageHide);

  syncControlsForState();
  applyMirrorMode();
  renderFromMetrics(viewportManager.getMetrics());

  return () => {
    startButton.removeEventListener('click', handleStartClick);
    stopButton.removeEventListener('click', handleStopClick);
    mirrorInput.removeEventListener('change', handleMirrorChange);
    fakeOverlayInput.removeEventListener('change', handleFakeOverlayChange);
    window.removeEventListener('pagehide', handlePageHide);

    unsubscribeState();
    unsubscribeError();
    unsubscribeMetrics();

    fakeOverlayController.dispose();
    viewportManager.stop();
    preview.detach();
    camera.stop();
  };
}
