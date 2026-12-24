import type { CameraErrorCode, CameraState } from '../../../services/cameraService';
import type { DemoRouteDom } from './dom';

type StreamSignal = {
  state: 'unknown' | 'not_biting' | 'biting';
  score01: number;
};

type DemoUiStateDeps = {
  dom: Pick<
    DemoRouteDom,
    | 'floatingButtons'
    | 'soundButton'
    | 'soundIcon'
    | 'overlayButton'
    | 'overlayIcon'
    | 'streamBadge'
    | 'stateOverlay'
    | 'stateIcon'
    | 'stateTitle'
    | 'stateText'
    | 'stateSpinner'
    | 'stateButton'
  >;
  getCameraState: () => CameraState;
  getCameraErrorCode: () => CameraErrorCode | null;
  getSoundEnabled: () => boolean;
  getOverlayVisible: () => boolean;
  getStreamSignal: () => StreamSignal;
};

export function createDemoUiState(deps: DemoUiStateDeps) {
  const {
    dom,
    getCameraState,
    getCameraErrorCode,
    getSoundEnabled,
    getOverlayVisible,
    getStreamSignal,
  } = deps;

  const updateFloatingButtons = (): void => {
    const isStreaming = getCameraState() === 'streaming';
    const soundEnabled = getSoundEnabled();
    const overlayVisible = getOverlayVisible();

    dom.floatingButtons.hidden = !isStreaming;
    dom.soundButton.disabled = !isStreaming;
    dom.overlayButton.disabled = !isStreaming;

    dom.soundIcon.textContent = soundEnabled ? 'volume_up' : 'volume_off';
    const soundTitle = soundEnabled ? 'Disable sound' : 'Enable sound';
    dom.soundButton.title = soundTitle;
    dom.soundButton.setAttribute('aria-label', soundTitle);
    dom.soundButton.setAttribute('aria-pressed', String(soundEnabled));

    dom.overlayIcon.textContent = overlayVisible ? 'visibility' : 'visibility_off';
    const overlayTitle = overlayVisible ? 'Hide overlay' : 'Show overlay';
    dom.overlayButton.title = overlayTitle;
    dom.overlayButton.setAttribute('aria-label', overlayTitle);
    dom.overlayButton.setAttribute('aria-pressed', String(overlayVisible));
  };

  const updateStreamBadge = (): void => {
    const isStreaming = getCameraState() === 'streaming';
    dom.streamBadge.hidden = !isStreaming;
    if (!isStreaming) {
      dom.streamBadge.textContent = '';
      dom.streamBadge.dataset.level = 'unknown';
      return;
    }

    const signal = getStreamSignal();
    let level: 'unknown' | 'ok' | 'warning' | 'danger' = 'unknown';
    if (signal.state === 'biting') {
      level = 'danger';
    } else if (signal.state === 'not_biting') {
      level = signal.score01 >= 0.45 ? 'warning' : 'ok';
    }

    dom.streamBadge.dataset.level = level;
    dom.streamBadge.textContent =   //this is incredibly useless
      level === 'danger'
        ? 'DANGER'
        : level === 'warning'
          ? 'WARNING'
          : level === 'ok'
            ? 'OK'
            : 'UNKNOWN';
  };

  const updateViewportStateOverlay = (): void => {
    const state = getCameraState();
    const showOverlay = state !== 'streaming';
    dom.stateOverlay.hidden = !showOverlay;
    if (!showOverlay) {
      return;
    }

    const errorCode = getCameraErrorCode();
    const isPermissionDenied = errorCode === 'PERMISSION_DENIED';
    dom.stateOverlay.dataset.state = state === 'error' ? (isPermissionDenied ? 'denied' : 'error') : state;
    dom.stateSpinner.hidden = state !== 'requesting';
    dom.stateButton.hidden = state === 'requesting';
    dom.stateIcon.hidden = state === 'requesting';

    if (state === 'requesting') {
      dom.stateTitle.textContent = 'Waiting for permission...';
      dom.stateText.textContent = 'Allow camera access in your browser to continue.';
      dom.stateButton.textContent = '';
      return;
    }

    if (state === 'error') {
      dom.stateIcon.textContent = 'gpp_bad';
      if (isPermissionDenied) {
        dom.stateTitle.textContent = 'Camera permission denied';
        dom.stateText.textContent =
          'Use the browser lock icon to allow camera access, then try again.';
      } else {
        dom.stateTitle.textContent = 'Camera unavailable';
        dom.stateText.textContent = 'Camera could not start for a non-permission reason. Try again.';
      }
      dom.stateButton.textContent = 'Try again';
      return;
    }

    dom.stateIcon.textContent = 'videocam';
    dom.stateTitle.textContent = 'Enable camera to start';
    dom.stateText.textContent = '';
    dom.stateButton.textContent = 'Enable camera';
  };

  const updateAll = (): void => {
    updateFloatingButtons();
    updateViewportStateOverlay();
    updateStreamBadge();
  };

  return {
    updateFloatingButtons,
    updateStreamBadge,
    updateViewportStateOverlay,
    updateAll,
  };
}
