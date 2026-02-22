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
  floatingButtons: HTMLDivElement;
  soundButton: HTMLButtonElement;
  soundIcon: HTMLSpanElement;
  overlayButton: HTMLButtonElement;
  overlayIcon: HTMLSpanElement;
  streamBadge: HTMLDivElement;
};

export function createDemoRouteDom(): DemoRouteDom {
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
    floatingButtons,
    soundButton,
    soundIcon,
    overlayButton,
    overlayIcon,
    streamBadge,
  };
}
