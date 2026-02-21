import type { FaceInferenceSnapshot, HandInferenceSnapshot, KeypointVideoPx } from '../../contracts';

export type NailBiteState = 'unknown' | 'not_biting' | 'biting';

export type NailBiteResult = {
  state: NailBiteState;
  score01: number;
  distanceNorm?: number;
  thresholds: { enter: number; exit: number };
  debug?: {
    mouth?: { x: number; y: number };
    handPoint?: { x: number; y: number };
    faceSize?: number;
    inCalibration?: boolean;
    samples?: { neutral?: number; active?: number };
  };
};

export type CalibrationMode = 'neutral' | 'active';

export type NailBiteDetectorConfig = {
  enter: number;
  exit: number;
  alpha: number;
  minFaceSizePx: number;
  calibrationExitMargin: number;
};

export type NailBiteDetector = {
  update: (nowMs: number, faceSnap: FaceInferenceSnapshot, handSnap: HandInferenceSnapshot) => NailBiteResult;
  startCalibration: (mode: CalibrationMode, nowMs: number, durationMs: number) => void;
  reset: () => void;
  getConfig: () => NailBiteDetectorConfig;
  getState: () => NailBiteResult;
};

const DEFAULT_CONFIG: NailBiteDetectorConfig = {
  enter: 0.35,
  exit: 0.45,
  alpha: 0.3,
  minFaceSizePx: 1,
  calibrationExitMargin: 0.08,
};

type ActiveCalibration = {
  mode: CalibrationMode;
  startMs: number;
  endMs: number;
};

type InternalState = {
  state: NailBiteState;
  emaDistanceNorm: number | null;
  calibration: ActiveCalibration | null;
  samplesNeutral: number[];
  samplesActive: number[];
};

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${name} must be finite`);
  }
}

function assertPositive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be > 0`);
  }
}

function assertNonNegative(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be >= 0`);
  }
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function normalizeName(name: string | undefined): string {
  return (name ?? '').trim().toLowerCase();
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) {
    throw new Error('percentile requires at least one value');
  }

  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * p;
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);

  if (lower === upper) {
    return sorted[lower];
  }

  const ratio = pos - lower;
  return sorted[lower] + (sorted[upper] - sorted[lower]) * ratio;
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function isMouthCenterKeypoint(keypoint: KeypointVideoPx): boolean {
  const name = normalizeName(keypoint.name);
  if (!name) {
    return false;
  }
  return name.includes('mouth') && (name.includes('center') || name.includes('centre') || name.includes('mid'));
}

function pickMouthPoint(faceSnap: FaceInferenceSnapshot): { mouth?: { x: number; y: number }; faceSize?: number } {
  const face = faceSnap.faces[0];
  if (!face) {
    return {};
  }

  const keypoints = face.keypoints ?? [];
  const mouthKeypoint = keypoints.find(isMouthCenterKeypoint);
  if (!mouthKeypoint) {
    return {};
  }

  const faceSize = Math.max(face.bbox.w, face.bbox.h);
  return {
    mouth: { x: mouthKeypoint.x, y: mouthKeypoint.y },
    faceSize,
  };
}

function isFingertip(keypoint: KeypointVideoPx): boolean {
  const name = normalizeName(keypoint.name);
  return (
    name === 'thumb_tip' ||
    name === 'index_finger_tip' ||
    name === 'index_tip' ||
    name === 'middle_finger_tip' ||
    name === 'middle_tip' ||
    name === 'ring_finger_tip' ||
    name === 'ring_tip' ||
    name === 'pinky_finger_tip' ||
    name === 'pinky_tip' ||
    name === 'little_finger_tip' ||
    name === 'little_tip'
  );
}

function pickHandPoint(handSnap: HandInferenceSnapshot, mouth: { x: number; y: number }): { x: number; y: number } | undefined {
  const fingertipCandidates: KeypointVideoPx[] = [];
  const allKeypoints: KeypointVideoPx[] = [];

  for (const hand of handSnap.hands) {
    fingertipCandidates.push(...hand.keypoints.filter(isFingertip));
    allKeypoints.push(...hand.keypoints);
  }

  const candidates = fingertipCandidates.length > 0 ? fingertipCandidates : allKeypoints;
  if (candidates.length === 0) {
    return undefined;
  }

  let nearest = candidates[0];
  let nearestDistance = distance(mouth, nearest);

  for (let i = 1; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const candidateDistance = distance(mouth, candidate);
    if (candidateDistance < nearestDistance) {
      nearest = candidate;
      nearestDistance = candidateDistance;
    }
  }

  return { x: nearest.x, y: nearest.y };
}

function computeScore01(distanceNorm: number, enter: number, exit: number): number {
  if (distanceNorm <= enter) {
    return 1;
  }
  if (distanceNorm >= exit) {
    return 0;
  }
  return clamp01((exit - distanceNorm) / (exit - enter));
}

function assertConfig(config: NailBiteDetectorConfig): void {
  assertFinite('enter', config.enter);
  assertFinite('exit', config.exit);
  assertFinite('alpha', config.alpha);
  assertPositive('minFaceSizePx', config.minFaceSizePx);
  assertNonNegative('calibrationExitMargin', config.calibrationExitMargin);

  if (!(config.alpha > 0 && config.alpha <= 1)) {
    throw new Error('alpha must be in (0, 1]');
  }
  if (!(config.enter < config.exit)) {
    throw new Error('enter must be < exit');
  }
}

function createInitialState(): InternalState {
  return {
    state: 'unknown',
    emaDistanceNorm: null,
    calibration: null,
    samplesNeutral: [],
    samplesActive: [],
  };
}

export function createNailBiteDetector(config?: Partial<NailBiteDetectorConfig>): NailBiteDetector {
  const merged: NailBiteDetectorConfig = {
    ...DEFAULT_CONFIG,
    ...config,
  };
  assertConfig(merged);

  const defaultThresholds = { enter: merged.enter, exit: merged.exit };
  let thresholds = { ...defaultThresholds };
  let state = createInitialState();

  const maybeApplyCalibrationThresholds = (): void => {
    if (state.samplesNeutral.length === 0 || state.samplesActive.length === 0) {
      return;
    }

    const activeP10 = percentile(state.samplesActive, 0.1);
    const neutralP90 = percentile(state.samplesNeutral, 0.9);

    if (activeP10 >= neutralP90) {
      thresholds = { ...defaultThresholds };
      return;
    }

    const enter = (activeP10 + neutralP90) / 2;
    const exit = enter + merged.calibrationExitMargin;
    thresholds = { enter, exit };
  };

  const pushCalibrationSample = (nowMs: number, distanceNorm: number | undefined): void => {
    const calibration = state.calibration;
    if (!calibration) {
      return;
    }

    if (distanceNorm !== undefined && nowMs >= calibration.startMs && nowMs <= calibration.endMs) {
      if (calibration.mode === 'neutral') {
        state.samplesNeutral.push(distanceNorm);
      } else {
        state.samplesActive.push(distanceNorm);
      }
    }

    if (nowMs >= calibration.endMs) {
      state.calibration = null;
      maybeApplyCalibrationThresholds();
    }
  };

  const buildResult = (props: {
    score01: number;
    distanceNorm?: number;
    mouth?: { x: number; y: number };
    handPoint?: { x: number; y: number };
    faceSize?: number;
  }): NailBiteResult => ({
    state: state.state,
    score01: props.score01,
    distanceNorm: props.distanceNorm,
    thresholds: { ...thresholds },
    debug: {
      mouth: props.mouth,
      handPoint: props.handPoint,
      faceSize: props.faceSize,
      inCalibration: state.calibration !== null,
      samples: {
        neutral: state.samplesNeutral.length,
        active: state.samplesActive.length,
      },
    },
  });

  return {
    update(nowMs, faceSnap, handSnap) {
      const { mouth, faceSize } = pickMouthPoint(faceSnap);

      if (!mouth || faceSize === undefined) {
        state.state = 'unknown';
        pushCalibrationSample(nowMs, undefined);
        return buildResult({ score01: 0 });
      }

      const handPoint = pickHandPoint(handSnap, mouth);
      if (!handPoint) {
        state.state = 'not_biting';
        pushCalibrationSample(nowMs, undefined);
        return buildResult({ score01: 0, mouth, faceSize });
      }

      const safeFaceSize = Math.max(faceSize, merged.minFaceSizePx);
      const rawDistanceNorm = distance(mouth, handPoint) / safeFaceSize;
      state.emaDistanceNorm =
        state.emaDistanceNorm === null
          ? rawDistanceNorm
          : merged.alpha * rawDistanceNorm + (1 - merged.alpha) * state.emaDistanceNorm;

      const distanceNorm = state.emaDistanceNorm;
      pushCalibrationSample(nowMs, distanceNorm);

      if (state.state === 'unknown') {
        state.state = distanceNorm <= thresholds.enter ? 'biting' : 'not_biting';
      } else if (state.state === 'biting') {
        if (distanceNorm >= thresholds.exit) {
          state.state = 'not_biting';
        }
      } else if (distanceNorm <= thresholds.enter) {
        state.state = 'biting';
      }

      return buildResult({
        score01: computeScore01(distanceNorm, thresholds.enter, thresholds.exit),
        distanceNorm,
        mouth,
        handPoint,
        faceSize: safeFaceSize,
      });
    },

    startCalibration(mode, nowMs, durationMs) {
      if (mode !== 'neutral' && mode !== 'active') {
        throw new Error('mode must be neutral or active');
      }
      assertPositive('durationMs', durationMs);
      assertFinite('nowMs', nowMs);

      state.calibration = {
        mode,
        startMs: nowMs,
        endMs: nowMs + durationMs,
      };
    },

    reset() {
      state = createInitialState();
      thresholds = { ...defaultThresholds };
    },

    getConfig() {
      return {
        ...merged,
        enter: thresholds.enter,
        exit: thresholds.exit,
      };
    },

    getState() {
      return {
        state: state.state,
        score01:
          state.emaDistanceNorm === null
            ? 0
            : computeScore01(state.emaDistanceNorm, thresholds.enter, thresholds.exit),
        distanceNorm: state.emaDistanceNorm ?? undefined,
        thresholds: { ...thresholds },
        debug: {
          inCalibration: state.calibration !== null,
          samples: {
            neutral: state.samplesNeutral.length,
            active: state.samplesActive.length,
          },
        },
      };
    },
  };
}
