import {
  CameraService,
  type CameraServiceError,
} from '../../services/cameraService';
import { VideoPreviewBinder } from '../../services/videoPreviewBinder';

export function mountCameraDebug(root: HTMLElement): () => void {
  const camera = new CameraService();

  const title = document.createElement('h1');
  title.textContent = 'Camera Debug';

  const stateLine = document.createElement('p');
  const stateValue = document.createElement('span');
  stateValue.textContent = camera.getState();
  stateLine.textContent = 'State: ';
  stateLine.append(stateValue);

  const errorLine = document.createElement('p');
  errorLine.textContent = 'Error: none';

  const video = document.createElement('video');
  video.autoplay = false;
  video.playsInline = true;
  video.muted = true;

  const startButton = document.createElement('button');
  startButton.type = 'button';
  startButton.textContent = 'Start';

  const stopButton = document.createElement('button');
  stopButton.type = 'button';
  stopButton.textContent = 'Stop';

  const controls = document.createElement('div');
  controls.append(startButton, stopButton);

  root.replaceChildren(title, controls, stateLine, errorLine, video);

  const preview = new VideoPreviewBinder(camera, video);
  preview.attach();

  const syncControlsForState = (): void => {
    const state = camera.getState();
    startButton.hidden = state === 'streaming';
    startButton.disabled = state === 'requesting';
  };

  const unsubscribeState = camera.onStateChange((state) => {
    stateValue.textContent = state;
    syncControlsForState();
  });

  const unsubscribeError = camera.onError((error: CameraServiceError) => {
    errorLine.textContent = `Error: ${error.code} - ${error.message}`;
  });

  const handleStartClick = async (): Promise<void> => {
    errorLine.textContent = 'Error: none';

    try {
      await camera.start({ facingMode: 'user', audio: false });
    } catch {
      // Error is surfaced through onError callback.
    }
  };

  const handleStopClick = async (): Promise<void> => {
    await camera.stop();
  };

  startButton.addEventListener('click', handleStartClick);
  stopButton.addEventListener('click', handleStopClick);
  syncControlsForState();

  const handlePageHide = (): void => {
    preview.detach();
    camera.stop();
  };

  window.addEventListener('pagehide', handlePageHide);

  return () => {
    startButton.removeEventListener('click', handleStartClick);
    stopButton.removeEventListener('click', handleStopClick);
    window.removeEventListener('pagehide', handlePageHide);

    unsubscribeState();
    unsubscribeError();

    preview.detach();
    camera.stop();
  };
}
