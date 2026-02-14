export type CameraState = 'idle' | 'requesting' | 'streaming' | 'error';

export type CameraErrorCode =
  | 'PERMISSION_DENIED'
  | 'NO_DEVICE'
  | 'DEVICE_IN_USE'
  | 'CONSTRAINTS_UNSATISFIED'
  | 'NOT_SECURE_CONTEXT'
  | 'NOT_SUPPORTED'
  | 'UNKNOWN';

export type CameraServiceError = {
  code: CameraErrorCode;
  message: string;
  raw?: unknown;
};

export type CameraStartOptions = {
  deviceId?: string;
  facingMode?: 'user' | 'environment';
  width?: number;
  height?: number;
  frameRate?: number;
  audio?: boolean;
};

export type CameraInfo = {
  state: CameraState;
  trackSettings?: MediaTrackSettings;
  trackCapabilities?: MediaTrackCapabilities;
};

type StateListener = (state: CameraState) => void;
type ErrorListener = (error: CameraServiceError) => void;

export class CameraService {
  private state: CameraState = 'idle';
  private stream: MediaStream | null = null;
  private videoElement: HTMLVideoElement | null = null;
  private activeVideoTrack: MediaStreamTrack | null = null;
  private activeVideoTrackEndedListener: (() => void) | null = null;
  private readonly stateListeners = new Set<StateListener>();
  private readonly errorListeners = new Set<ErrorListener>();

  public getState(): CameraState {
    return this.state;
  }

  public getStream(): MediaStream | null {
    return this.stream;
  }

  public getInfo(): CameraInfo {
    const track = this.stream?.getVideoTracks()[0];
    const capabilitiesFn = track?.getCapabilities;

    return {
      state: this.state,
      trackSettings: track?.getSettings(),
      trackCapabilities:
        typeof capabilitiesFn === 'function'
          ? (capabilitiesFn.call(track) as MediaTrackCapabilities)
          : undefined,
    };
  }

  public async start(opts: CameraStartOptions = {}): Promise<MediaStream> {
    try {
      this.assertSupported();
    } catch (error) {
      const mapped = this.mapError(error);
      this.applyError(mapped);
      throw mapped;
    }

    if (this.stream) {
      this.stopInternal();
    }

    this.setState('requesting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        this.buildConstraints(opts),
      );

      this.stream = stream;
      this.attachTrackEndedListener(stream);
      this.setState('streaming');
      this.attachCurrentStreamToVideo();
      return stream;
    } catch (error) {
      const mapped = this.mapError(error);
      this.applyError(mapped);
      throw mapped;
    }
  }

  public stop(): void {
    if (!this.stream) {
      if (this.state !== 'idle') {
        this.setState('idle');
      }
      this.clearVideoElementStream();
      return;
    }

    this.stopInternal();
    this.setState('idle');
  }

  public async listVideoDevices(): Promise<MediaDeviceInfo[]> {
    this.assertSupported();
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((device) => device.kind === 'videoinput');
  }

  public onStateChange(cb: StateListener): () => void {
    this.stateListeners.add(cb);
    return () => {
      this.stateListeners.delete(cb);
    };
  }

  public onError(cb: ErrorListener): () => void {
    this.errorListeners.add(cb);
    return () => {
      this.errorListeners.delete(cb);
    };
  }

  public attachVideoElement(video: HTMLVideoElement): void {
    this.videoElement = video;
    if (this.stream) {
      this.attachCurrentStreamToVideo();
    }
  }

  public detachVideoElement(): void {
    this.videoElement = null;
  }

  private stopInternal(): void {
    const current = this.stream;
    if (!current) {
      return;
    }

    this.detachTrackEndedListener();

    for (const track of current.getTracks()) {
      track.stop();
    }

    this.stream = null;
    this.clearVideoElementStream();
  }

  private attachCurrentStreamToVideo(): void {
    if (!this.videoElement || !this.stream) {
      return;
    }

    this.videoElement.srcObject = this.stream;

    const playResult = this.videoElement.play();
    if (playResult && typeof playResult.catch === 'function') {
      playResult.catch(() => undefined);
    }
  }

  private clearVideoElementStream(): void {
    if (this.videoElement) {
      this.videoElement.srcObject = null;
    }
  }

  private attachTrackEndedListener(stream: MediaStream): void {
    this.detachTrackEndedListener();

    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack) {
      return;
    }

    const endedListener = () => {
      if (this.stream !== stream) {
        return;
      }

      this.applyError({
        code: 'UNKNOWN',
        message: 'Camera stream ended unexpectedly.',
        raw: { name: 'TrackEndedError' },
      });
    };

    videoTrack.addEventListener('ended', endedListener);
    this.activeVideoTrack = videoTrack;
    this.activeVideoTrackEndedListener = endedListener;
  }

  private detachTrackEndedListener(): void {
    if (!this.activeVideoTrack || !this.activeVideoTrackEndedListener) {
      this.activeVideoTrack = null;
      this.activeVideoTrackEndedListener = null;
      return;
    }

    this.activeVideoTrack.removeEventListener(
      'ended',
      this.activeVideoTrackEndedListener,
    );
    this.activeVideoTrack = null;
    this.activeVideoTrackEndedListener = null;
  }

  private setState(state: CameraState): void {
    this.state = state;
    for (const listener of this.stateListeners) {
      listener(state);
    }
  }

  private applyError(error: CameraServiceError): void {
    this.stopInternal();
    this.setState('error');
    for (const listener of this.errorListeners) {
      listener(error);
    }
  }

  private assertSupported(): void {
    if (typeof isSecureContext !== 'undefined' && !isSecureContext) {
      throw {
        code: 'NOT_SECURE_CONTEXT',
        message: 'Camera access requires a secure context (HTTPS).',
      };
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof navigator.mediaDevices.enumerateDevices !== 'function'
    ) {
      throw {
        code: 'NOT_SUPPORTED',
        message: 'MediaDevices API is not supported in this environment.',
      };
    }
  }

  private buildConstraints(opts: CameraStartOptions): MediaStreamConstraints {
    const video: MediaTrackConstraints = {};

    if (opts.deviceId) {
      video.deviceId = { exact: opts.deviceId };
    }

    if (opts.facingMode) {
      video.facingMode = opts.facingMode;
    }

    if (typeof opts.width === 'number') {
      video.width = { ideal: opts.width };
    }

    if (typeof opts.height === 'number') {
      video.height = { ideal: opts.height };
    }

    if (typeof opts.frameRate === 'number') {
      video.frameRate = { ideal: opts.frameRate };
    }

    return {
      video,
      audio: opts.audio ?? false,
    };
  }

  private mapError(raw: unknown): CameraServiceError {
    if (
      typeof raw === 'object' &&
      raw !== null &&
      'code' in raw &&
      (raw as { code?: unknown }).code === 'NOT_SECURE_CONTEXT'
    ) {
      return raw as CameraServiceError;
    }

    if (
      typeof raw === 'object' &&
      raw !== null &&
      'code' in raw &&
      (raw as { code?: unknown }).code === 'NOT_SUPPORTED'
    ) {
      return raw as CameraServiceError;
    }

    const name = this.extractErrorName(raw);

    switch (name) {
      case 'NotAllowedError':
        return {
          code: 'PERMISSION_DENIED',
          message: 'Permission to access camera was denied.',
          raw,
        };
      case 'NotFoundError':
        return {
          code: 'NO_DEVICE',
          message: 'No camera device was found.',
          raw,
        };
      case 'NotReadableError':
        return {
          code: 'DEVICE_IN_USE',
          message: 'Camera is in use by another application.',
          raw,
        };
      case 'OverconstrainedError':
        return {
          code: 'CONSTRAINTS_UNSATISFIED',
          message: 'Requested camera constraints cannot be satisfied.',
          raw,
        };
      default:
        return {
          code: 'UNKNOWN',
          message: 'Unexpected camera error.',
          raw,
        };
    }
  }

  private extractErrorName(raw: unknown): string | null {
    if (typeof raw !== 'object' || raw === null) {
      return null;
    }

    if ('name' in raw && typeof (raw as { name?: unknown }).name === 'string') {
      return (raw as { name: string }).name;
    }

    return null;
  }
}
