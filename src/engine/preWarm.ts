import { TfjsFaceDetector } from '../ml/TfjsFaceDetector';
import type { VideoFrameSource } from '../contracts';
import type { FaceDetector } from '../runtime/InferenceController';

export type PreWarmPhase =
  | 'idle'
  | 'loading-model'
  | 'compiling-shaders'
  | 'ready'
  | 'error';

export interface PreWarmStatus {
  phase: PreWarmPhase;
  error: Error | null;
}

export interface PreWarmResult {
  faceDetector: FaceDetector;
  shadersCompiled: boolean;
}

export interface PreWarmHandle {
  result: Promise<PreWarmResult>;
  status(): PreWarmStatus;
}

function toError(error: unknown): Error {
  if (error instanceof Error) {
    return error;
  }

  return new Error(String(error));
}

export function startPreWarm(): PreWarmHandle {
  let currentStatus: PreWarmStatus = { phase: 'idle', error: null };

  const setStatus = (phase: PreWarmPhase, error: Error | null = null): void => {
    currentStatus = { phase, error };
  };

  setStatus('loading-model');

  const result = (async (): Promise<PreWarmResult> => {
    const faceDetector = new TfjsFaceDetector({ runtime: 'tfjs', maxFaces: 2, scoreThreshold: 0.5 });
    await faceDetector.load();

    setStatus('compiling-shaders');

    let shadersCompiled = false;
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#808080';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      // TfjsFaceDetector currently type-checks VIDEO-like inputs, so canvas pre-warm may fail.
      // We still attempt detect(canvas) and downgrade to shadersCompiled=false on failure.
      try {
        await faceDetector.detect(canvas as unknown as VideoFrameSource);
        shadersCompiled = true;
      } catch {
        shadersCompiled = false;
      }
    }

    setStatus('ready');
    return { faceDetector, shadersCompiled };
  })().catch((error: unknown) => {
    const normalizedError = toError(error);
    setStatus('error', normalizedError);
    throw normalizedError;
  });

  return {
    result,
    status: () => ({ ...currentStatus }),
  };
}
