import type { HandDetector, VideoFrameSource } from '../runtime/InferenceController';
import type { HandDetectionResult } from '../contracts';

export class NoopHandDetector implements HandDetector {
  async detect(_frame: VideoFrameSource): Promise<HandDetectionResult> {
    return { hands: [] };
  }
}

export class SwitchableHandDetector implements HandDetector {
  private inner: HandDetector;

  constructor(inner: HandDetector = new NoopHandDetector()) {
    this.inner = inner;
  }

  swap(real: HandDetector): void {
    this.inner = real;
  }

  async detect(frame: VideoFrameSource): Promise<HandDetectionResult> {
    return this.inner.detect(frame);
  }
}

export class FallbackHandDetector implements HandDetector {
  private failed = false;

  constructor(
    private readonly primary: HandDetector,
    private readonly secondary: HandDetector = new NoopHandDetector(),
  ) {}

  async detect(frame: VideoFrameSource): Promise<HandDetectionResult> {
    if (this.failed) {
      return this.secondary.detect(frame);
    }

    try {
      return await this.primary.detect(frame);
    } catch {
      this.failed = true;
      return this.secondary.detect(frame);
    }
  }
}
