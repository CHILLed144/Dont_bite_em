import { type CameraService } from './cameraService';

type State = 'idle' | 'requesting' | 'streaming' | 'error';

function isStreaming(state: State): boolean {
  return state === 'streaming';
}

export class VideoPreviewBinder {
  private readonly camera: CameraService;
  private readonly videoEl: HTMLVideoElement;
  private unsubscribeState: (() => void) | null = null;

  constructor(camera: CameraService, videoEl: HTMLVideoElement) {
    this.camera = camera;
    this.videoEl = videoEl;
  }

  attach(): void {
    if (this.unsubscribeState) {
      return;
    }

    this.unsubscribeState = this.camera.onStateChange((state) => {
      if (isStreaming(state)) {
        this.attachStream();
        return;
      }

      this.clear();
    });

    if (isStreaming(this.camera.getState())) {
      this.attachStream();
    } else {
      this.clear();
    }
  }

  detach(): void {
    if (this.unsubscribeState) {
      this.unsubscribeState();
      this.unsubscribeState = null;
    }

    this.clear();
  }

  private attachStream(): void {
    const stream = this.camera.getStream();
    if (!stream) {
      this.clear();
      return;
    }

    this.videoEl.srcObject = stream;
    const playResult = this.videoEl.play();
    if (playResult && typeof playResult.catch === 'function') {
      playResult.catch(() => undefined);
    }
  }

  private clear(): void {
    this.videoEl.srcObject = null;
  }
}
