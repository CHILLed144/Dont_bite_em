export type DemoRouteDom = {
  page: HTMLDivElement;
  detectionInput: HTMLInputElement;
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  stateOverlay: HTMLDivElement;
  stateIcon: HTMLSpanElement;
  stateTitle: HTMLParagraphElement;
  stateText: HTMLParagraphElement;
  stateSpinner: HTMLDivElement;
  stateButton: HTMLButtonElement;
  spinnerOverlay: HTMLDivElement;
  spinnerText: HTMLParagraphElement;
  floatingButtons: HTMLDivElement;
  soundButton: HTMLButtonElement;
  soundIcon: HTMLSpanElement;
  overlayButton: HTMLButtonElement;
  overlayIcon: HTMLSpanElement;
  streamBadge: HTMLDivElement;
  modelStatusPanel: HTMLDivElement;
  faceModelDot: HTMLSpanElement;
  faceModelText: HTMLSpanElement;
  handModelDot: HTMLSpanElement;
  handModelText: HTMLSpanElement;
};

export function createDemoRouteDom(): DemoRouteDom {
  const page = document.createElement('div');
  page.className = 'demoPage';

  const title = document.createElement('pre');
  title.className = 'demoTitle';
  title.textContent = "DON'T BITE 'EM!!";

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

  const spinnerOverlay = document.createElement('div');
  spinnerOverlay.className = 'prewarm-overlay';
  spinnerOverlay.style.display = 'none';

  const spinnerDot = document.createElement('div');
  spinnerDot.className = 'prewarm-spinner';

  const spinnerText = document.createElement('p');
  spinnerText.className = 'prewarm-text';
  spinnerText.textContent = 'Preparing detection...';

  spinnerOverlay.append(spinnerDot, spinnerText);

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
  viewportLayers.append(video, canvas, overlayUI, spinnerOverlay);
  viewportCard.append(viewportLayers);

  const privacyNote = document.createElement('p');
  privacyNote.className = 'demo-privacy';
  privacyNote.textContent = 'All processing runs in your browser. No frames are sent to a server.';

  const modelStatusPanel = document.createElement('div');
  modelStatusPanel.className = 'vp-model-status demo-model-status';
  const faceStatusRow = document.createElement('p');
  faceStatusRow.className = 'vp-model-row';
  const faceStatusLabel = document.createElement('span');
  faceStatusLabel.textContent = 'Face model';
  const faceModelDot = document.createElement('span');
  faceModelDot.className = 'vp-model-dot';
  faceModelDot.dataset.state = 'down';
  const faceModelText = document.createElement('span');
  faceModelText.className = 'vp-model-text';
  faceModelText.textContent = 'down';
  faceStatusRow.append(faceStatusLabel, faceModelDot, faceModelText);
  const handStatusRow = document.createElement('p');
  handStatusRow.className = 'vp-model-row';
  const handStatusLabel = document.createElement('span');
  handStatusLabel.textContent = 'Hand model';
  const handModelDot = document.createElement('span');
  handModelDot.className = 'vp-model-dot';
  handModelDot.dataset.state = 'down';
  const handModelText = document.createElement('span');
  handModelText.className = 'vp-model-text';
  handModelText.textContent = 'down';
  handStatusRow.append(handStatusLabel, handModelDot, handModelText);
  modelStatusPanel.append(faceStatusRow, handStatusRow);

  page.append(title, viewportCard, modelStatusPanel, privacyNote);

  return {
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
    spinnerOverlay,
    spinnerText,
    floatingButtons,
    soundButton,
    soundIcon,
    overlayButton,
    overlayIcon,
    streamBadge,
    modelStatusPanel,
    faceModelDot,
    faceModelText,
    handModelDot,
    handModelText,
  };
}
