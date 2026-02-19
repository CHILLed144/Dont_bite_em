# Architecture

## Purpose
In-browser face detection and overlay rendering with privacy-first constraints:
- inference runs client-side only,
- canonical detections remain in video-pixel coordinates,
- rendering is isolated from model logic.

## App surfaces
The app shell exposes two route-level surfaces:
- `Demo`: deliverable user-facing experience.
- `Debug`: engineering tools (`ViewportDebug`, `CameraDebug`).

Route composition lives in:
- `src/app/routes/demoRoute.ts`
- `src/app/routes/debugRoute.ts`

`src/main.ts` should remain a shell coordinator only (route state, mount/unmount wiring).

## Module map
- `src/services/cameraService.ts`
  - Owns camera lifecycle, permission/state transitions, and device errors.
- `src/render/ViewportTransform.ts`
  - Pure coordinate transform between video pixels and canvas pixels.
- `src/render/OverlayRenderer.ts`
  - Draws faces/hands/stats from pure data. No model calls.
- `src/ml/TfjsFaceDetector.ts`
  - TFJS wrapper that returns canonical face detections in video-pixel coords.
- `src/runtime/inferenceScheduler.ts`
  - Cadence + hysteresis gating (hand gated by face presence).
- `src/runtime/InferenceController.ts`
  - Orchestrates detector execution order/cadence and exposes latest snapshot/errors.
- `src/runtime/debugLogger.ts`
  - Debug logging gate and scoped logger utility.

## Contracts (source of truth)
Shared contracts live under `src/contracts/*`:
- `detections.ts`
  - `BBoxVideoPx`, `KeypointVideoPx`, `FaceDetection`, `HandDetection`, detector result types.
- `frames.ts`
  - `VideoFrameSource` inference input boundary type.
- `inference.ts`
  - `InferenceSnapshot`, face/hand snapshots, and inference errors.
- `index.ts`
  - Barrel exports for contract imports.

Rule: do not redefine these shapes in feature/runtime/ML modules.

## Runtime inference flow
1. Camera provides frame source.
2. `InferenceController.tick(nowMs, frame)` samples scheduler eligibility once per task at tick start.
3. Tasks execute in deterministic order (`face` then `hand`) when eligible.
4. Face observation updates scheduler hysteresis state.
5. Controller publishes `InferenceSnapshot` (`face`, `hand`, `errors`).
6. UI/debug routes render via `OverlayRenderer` with `ViewportTransform`.

## Logging policy
- Diagnostics go through `createDebugLogger(scope)`.
- Logging is disabled by default.
- Debug route enables logging for its mounted lifetime and restores prior state on cleanup.

## Testing strategy
- Deterministic runtime logic has focused unit tests (`scheduler`, `controller`, transforms, renderers).
- ML wrapper tests assert canonical contract behavior with coarse geometry assertions.
- Behavioral regressions are prevented via sequence/order assertions in controller tests.
