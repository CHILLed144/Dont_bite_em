import { describe, expect, it, vi } from 'vitest';
import type { CameraService } from '../src/services/cameraService';
import { VideoPreviewBinder } from '../src/services/videoPreviewBinder';

type CameraState = 'idle' | 'requesting' | 'streaming' | 'error';

function createCameraStub(initialState: CameraState = 'idle') {
  let state = initialState;
  let stream: MediaStream | null = null;
  const listeners = new Set<(next: CameraState) => void>();

  return {
    camera: {
      getState: () => state,
      getStream: () => stream,
      onStateChange: (cb: (next: CameraState) => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    } as unknown as CameraService,
    setStream: (next: MediaStream | null) => {
      stream = next;
    },
    emitState: (next: CameraState) => {
      state = next;
      for (const listener of listeners) {
        listener(next);
      }
    },
  };
}

function createVideoStub() {
  return {
    srcObject: null as MediaStream | null,
    play: vi.fn().mockResolvedValue(undefined),
  } as unknown as HTMLVideoElement;
}

describe('VideoPreviewBinder', () => {
  it('attaches stream to video when state is streaming', () => {
    const { camera, setStream, emitState } = createCameraStub();
    const video = createVideoStub();
    const binder = new VideoPreviewBinder(camera, video);
    const stream = { id: 'stream-a' } as MediaStream;

    binder.attach();
    setStream(stream);
    emitState('streaming');

    expect(video.srcObject).toBe(stream);
    expect(video.play).toHaveBeenCalledTimes(1);
  });

  it('clears srcObject when stream stops or on detach', () => {
    const { camera, setStream, emitState } = createCameraStub('streaming');
    const video = createVideoStub();
    const stream = { id: 'stream-b' } as MediaStream;
    setStream(stream);

    const binder = new VideoPreviewBinder(camera, video);
    binder.attach();
    expect(video.srcObject).toBe(stream);

    emitState('idle');
    expect(video.srcObject).toBeNull();

    binder.detach();
    expect(video.srcObject).toBeNull();
  });

  it('tolerates video.play rejection', () => {
    const { camera, setStream } = createCameraStub('streaming');
    const video = {
      srcObject: null as MediaStream | null,
      play: vi.fn().mockRejectedValue(new Error('autoplay blocked')),
    } as unknown as HTMLVideoElement;
    setStream({ id: 'stream-c' } as MediaStream);

    const binder = new VideoPreviewBinder(camera, video);
    expect(() => binder.attach()).not.toThrow();
    expect(video.play).toHaveBeenCalledTimes(1);
  });
});
