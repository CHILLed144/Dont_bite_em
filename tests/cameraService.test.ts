import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CameraService,
  type CameraErrorCode,
  type CameraServiceError,
} from '../src/services/cameraService';

type MockTrack = MediaStreamTrack & {
  stop: ReturnType<typeof vi.fn>;
  getSettings: ReturnType<typeof vi.fn>;
  getCapabilities?: ReturnType<typeof vi.fn>;
  triggerEnded: () => void;
};

function createMockTrack(id: string): MockTrack {
  let endedListener: (() => void) | null = null;

  return {
    id,
    kind: 'video',
    label: `track-${id}`,
    enabled: true,
    muted: false,
    readyState: 'live',
    onended: null,
    onmute: null,
    onunmute: null,
    contentHint: '',
    applyConstraints: vi.fn(),
    clone: vi.fn(),
    getCapabilities: vi.fn(() => ({ width: { max: 1920 } })),
    getConstraints: vi.fn(() => ({})),
    getSettings: vi.fn(() => ({ width: 1280, height: 720 })),
    removeEventListener: vi.fn((event: string, callback: EventListener) => {
      if (event === 'ended' && endedListener === callback) {
        endedListener = null;
      }
    }),
    addEventListener: vi.fn((event: string, callback: EventListener) => {
      if (event === 'ended') {
        endedListener = callback as () => void;
      }
    }),
    dispatchEvent: vi.fn(() => true),
    stop: vi.fn(),
    triggerEnded: () => endedListener?.(),
  } as unknown as MockTrack;
}

function createMockStream(trackIds: string[]): MediaStream {
  const tracks = trackIds.map((id) => createMockTrack(id));

  return {
    id: `stream-${trackIds.join('-')}`,
    active: true,
    onaddtrack: null,
    onremovetrack: null,
    addTrack: vi.fn(),
    clone: vi.fn(),
    getAudioTracks: vi.fn(() => []),
    getTrackById: vi.fn((id: string) => tracks.find((track) => track.id === id) ?? null),
    getTracks: vi.fn(() => tracks),
    getVideoTracks: vi.fn(() => tracks),
    removeTrack: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
  } as unknown as MediaStream;
}

describe('CameraService', () => {
  const originalNavigator = globalThis.navigator;
  const originalSecureContext = globalThis.isSecureContext;

  const getUserMedia = vi.fn();
  const enumerateDevices = vi.fn();

  beforeEach(() => {
    getUserMedia.mockReset();
    enumerateDevices.mockReset();

    Object.defineProperty(globalThis, 'isSecureContext', {
      value: true,
      configurable: true,
    });

    Object.defineProperty(globalThis, 'navigator', {
      value: {
        mediaDevices: {
          getUserMedia,
          enumerateDevices,
        },
      },
      configurable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true,
    });

    Object.defineProperty(globalThis, 'isSecureContext', {
      value: originalSecureContext,
      configurable: true,
    });
  });

  it('transitions idle -> requesting -> streaming, then stop -> idle', async () => {
    const service = new CameraService();
    const stream = createMockStream(['a']);
    getUserMedia.mockResolvedValueOnce(stream);

    const states: string[] = [];
    service.onStateChange((state) => states.push(state));

    expect(service.getState()).toBe('idle');

    await service.start();

    expect(service.getState()).toBe('streaming');
    expect(states).toEqual(['requesting', 'streaming']);

    service.stop();

    expect(service.getState()).toBe('idle');
    expect(states).toEqual(['requesting', 'streaming', 'idle']);
  });

  it('stop() stops all tracks and clears stream', async () => {
    const service = new CameraService();
    const stream = createMockStream(['a', 'b']);
    getUserMedia.mockResolvedValueOnce(stream);

    await service.start();
    const tracks = stream.getTracks() as MockTrack[];

    service.stop();

    expect(tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(tracks[1].stop).toHaveBeenCalledTimes(1);
    expect(service.getStream()).toBeNull();
  });

  it('does not leak tracks across repeated start/stop', async () => {
    const service = new CameraService();
    const firstStream = createMockStream(['first']);
    const secondStream = createMockStream(['second']);

    getUserMedia
      .mockResolvedValueOnce(firstStream)
      .mockResolvedValueOnce(secondStream);

    await service.start();
    service.stop();

    await service.start();
    service.stop();

    const firstTrack = firstStream.getTracks()[0] as MockTrack;
    const secondTrack = secondStream.getTracks()[0] as MockTrack;

    expect(firstTrack.stop).toHaveBeenCalledTimes(1);
    expect(secondTrack.stop).toHaveBeenCalledTimes(1);
    expect(service.getStream()).toBeNull();
  });

  it('maps known getUserMedia errors to CameraServiceError codes', async () => {
    const service = new CameraService();
    const cases: Array<{ name: string; code: CameraErrorCode }> = [
      { name: 'NotAllowedError', code: 'PERMISSION_DENIED' },
      { name: 'NotFoundError', code: 'NO_DEVICE' },
      { name: 'NotReadableError', code: 'DEVICE_IN_USE' },
      { name: 'OverconstrainedError', code: 'CONSTRAINTS_UNSATISFIED' },
    ];

    for (const item of cases) {
      getUserMedia.mockRejectedValueOnce({ name: item.name, message: 'boom' });

      const errors: CameraServiceError[] = [];
      service.onError((error) => errors.push(error));

      await expect(service.start()).rejects.toMatchObject({ code: item.code });
      expect(errors.at(-1)?.code).toBe(item.code);
      expect(service.getState()).toBe('error');
    }
  });

  it('attaches stream to video, tolerates play rejection, and clears srcObject on stop', async () => {
    const service = new CameraService();
    const stream = createMockStream(['video']);
    getUserMedia.mockResolvedValueOnce(stream);

    const video = {
      srcObject: null as MediaStream | null,
      play: vi.fn().mockRejectedValue(new Error('autoplay blocked')),
    } as unknown as HTMLVideoElement;

    service.attachVideoElement(video);

    await expect(service.start()).resolves.toBe(stream);

    expect(video.srcObject).toBe(stream);
    expect(video.play).toHaveBeenCalledTimes(1);

    service.stop();

    expect(video.srcObject).toBeNull();
  });

  it('detaches video element reference so future starts do not mutate old element', async () => {
    const service = new CameraService();
    const video = {
      srcObject: null as MediaStream | null,
      play: vi.fn().mockResolvedValue(undefined),
    } as unknown as HTMLVideoElement;

    service.attachVideoElement(video);
    service.detachVideoElement();

    const stream = createMockStream(['x']);
    getUserMedia.mockResolvedValueOnce(stream);

    await service.start();

    expect(video.srcObject).toBeNull();
    expect(video.play).not.toHaveBeenCalled();
  });

  it('lists only video input devices', async () => {
    const service = new CameraService();
    enumerateDevices.mockResolvedValueOnce([
      { kind: 'audioinput', deviceId: 'a' },
      { kind: 'videoinput', deviceId: 'v1' },
      { kind: 'videoinput', deviceId: 'v2' },
    ]);

    const devices = await service.listVideoDevices();
    expect(devices).toHaveLength(2);
    expect(devices[0].deviceId).toBe('v1');
    expect(devices[1].deviceId).toBe('v2');
  });

  it('transitions to error if active video track ends unexpectedly', async () => {
    const service = new CameraService();
    const stream = createMockStream(['ended']);
    getUserMedia.mockResolvedValueOnce(stream);

    const video = {
      srcObject: null as MediaStream | null,
      play: vi.fn().mockResolvedValue(undefined),
    } as unknown as HTMLVideoElement;

    const errors: CameraServiceError[] = [];
    service.onError((error) => errors.push(error));
    service.attachVideoElement(video);

    await service.start();
    const track = stream.getVideoTracks()[0] as MockTrack;

    track.triggerEnded();

    expect(service.getState()).toBe('error');
    expect(service.getStream()).toBeNull();
    expect(video.srcObject).toBeNull();
    expect(errors.at(-1)).toMatchObject({
      code: 'UNKNOWN',
      message: 'Camera stream ended unexpectedly.',
    });
  });
});
