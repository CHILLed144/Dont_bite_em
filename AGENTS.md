# In-browser Face Detector (client-side only)

## Non-negotiables
- All inference runs in-browser. No server-side processing of frames.
- Privacy: after initial app/model asset load, do not transmit video frames / face data.
- Do not add dependencies without asking.

## Architecture (high level)
- CameraService: getUserMedia lifecycle + state + errors + device listing. No rendering.
- ViewportTransform: pure coordinate mapping (video px <-> canvas px), handles mirror + letterbox.
- OverlayRenderer: draws boxes/keypoints/stats from pure data. Models never draw.
- Scheduler: inference cadence + hysteresis gating.
- ML wrappers (TFJS): FaceDetector, FaceLandmarks, HandPose -> canonical outputs in *video pixel coordinates*.
- NailBiteDetector: pure logic (hand-to-mouth), outputs score/state; no rendering.
- App shell: route-level composition with `Demo` and `Debug` surfaces.

## Coordinate convention
- Canonical detections are in source video pixel coords (before any mirror/fit). Rendering uses ViewportTransform.

## Contract cohesion (required)
- Shared domain contracts must live in `src/contracts/*` and be reused across modules.
- Do not duplicate detection shape types (`bbox`, `keypoints`, face/hand payloads) in ML wrappers, runtime controllers, or renderers.
- `TfjsFaceDetector`, `InferenceController`, and `OverlayRenderer` must depend on the same detection contract source of truth.
- Shared frame and inference snapshot contracts must be imported from `src/contracts/*` (no local redefinitions).

## Routing + composition (required)
- Keep page composition in route mount modules under `src/app/routes/*`.
- `main.ts` should coordinate app shell state and route mounting only; avoid feature logic there.
- Debug tools (`ViewportDebug`, `CameraDebug`) should be composed by the Debug route without refactoring their internal behavior unless explicitly scoped.

## Debug logging policy (required)
- Use `src/runtime/debugLogger.ts` for non-error diagnostics.
- Debug logging must be off by default and enabled only in Debug surfaces/routes.
- Do not add ad-hoc `console.debug` calls in runtime/ML modules.

## Workflow / DoD
- One task = one module or one bugfix. Prefer tests first for deterministic logic.
- ML modules: contract tests + fixture tests with coarse assertions (not exact coords).
- Definition of done: tests pass, minimal diff, note manual smoke steps if automation is unreliable.

## Commands
- install: npm i
- dev: npm run dev
- test: npm test
