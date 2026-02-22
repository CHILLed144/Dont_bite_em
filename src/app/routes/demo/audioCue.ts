type BitingSignal = {
  state: 'unknown' | 'not_biting' | 'biting';
  score01: number;
};

type WebkitWindow = Window &
  typeof globalThis & {
    webkitAudioContext?: typeof AudioContext;
  };

type DemoAudioCueDeps = {
  getSoundEnabled: () => boolean;
  getBitingSignal: () => BitingSignal;
  minIntervalMs?: number;
};

export function createDemoAudioCue(deps: DemoAudioCueDeps) {
  const { getSoundEnabled, getBitingSignal } = deps;
  const minIntervalMs = deps.minIntervalMs ?? 250;

  let audioContext: AudioContext | null = null;
  let lastBeepAtMs = -Infinity;

  const ensureAudioContext = (): AudioContext | null => {
    const AudioContextCtor =
      globalThis.AudioContext ??
      (globalThis as WebkitWindow).webkitAudioContext;
    if (!AudioContextCtor) {
      return null;
    }

    if (!audioContext || audioContext.state === 'closed') {
      audioContext = new AudioContextCtor();
    }

    if (audioContext.state === 'suspended') {
      void audioContext.resume().catch(() => undefined);
    }

    return audioContext;
  };

  const playCueBeep = (score01: number): void => {
    const ctx = ensureAudioContext();
    if (!ctx) {
      return;
    }

    try {
      const now = ctx.currentTime;
      const oscillator = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = 'square';
      overtone.type = 'triangle';
      oscillator.frequency.value = 740 + score01 * 360;
      overtone.frequency.value = 1120 + score01 * 420;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      oscillator.connect(gain);
      overtone.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(now);
      overtone.start(now + 0.01);
      oscillator.stop(now + 0.14);
      overtone.stop(now + 0.13);
    } catch {
      // Silent fallback for unsupported/blocked audio.
    }
  };

  const maybePlay = (nowMs: number): void => {
    const signal = getBitingSignal();
    if (!getSoundEnabled() || signal.state !== 'biting') {
      return;
    }

    const intervalMs = Math.max(
      minIntervalMs,
      750 - signal.score01 * 500,
    );
    if (nowMs - lastBeepAtMs < intervalMs) {
      return;
    }

    lastBeepAtMs = nowMs;
    playCueBeep(signal.score01);
  };

  const resetCadence = (): void => {
    lastBeepAtMs = -Infinity;
  };

  const prime = (): void => {
    ensureAudioContext();
  };

  const dispose = (): void => {
    if (audioContext && audioContext.state !== 'closed') {
      void audioContext.close().catch(() => undefined);
    }
    audioContext = null;
    resetCadence();
  };

  return {
    maybePlay,
    resetCadence,
    prime,
    dispose,
  };
}
