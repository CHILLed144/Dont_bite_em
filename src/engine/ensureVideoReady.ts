function haveCurrentDataReadyState(): number {
  if (typeof HTMLMediaElement === 'undefined') {
    return 2;
  }

  return HTMLMediaElement.HAVE_CURRENT_DATA;
}

export async function ensureVideoReady(video: HTMLVideoElement, timeoutMs = 5000): Promise<void> {
  const playResult = video.play();
  if (playResult && typeof playResult.catch === 'function') {
    await playResult.catch(() => undefined);
  }

  const haveCurrentData = haveCurrentDataReadyState();
  const isReady = (): boolean => (
    video.readyState >= haveCurrentData &&
    video.videoWidth > 0 &&
    video.videoHeight > 0
  );

  if (isReady()) {
    return;
  }

  const startedAtMs = performance.now();
  await new Promise<void>((resolve, reject) => {
    const waitForFrame = (): void => {
      if (isReady()) {
        resolve();
        return;
      }

      const timedOut = performance.now() - startedAtMs >= timeoutMs;
      if (timedOut) {
        reject(new Error(`Timed out waiting for video to become ready after ${timeoutMs}ms.`));
        return;
      }

      requestAnimationFrame(waitForFrame);
    };

    waitForFrame();
  });
}
