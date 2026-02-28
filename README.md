# Don't Bite 'Em - In-Browser AI Face Detector

Course project for **Advanced Programming** (University of Pisa), developed for assignment:
**B10 - AI-Assisted Face Detector Web Application (In-Browser)**.

## Project Goal
Build a browser-based application that:
1. Requests user camera access.
2. Runs face detection fully client-side.
3. Renders detection overlays (bounding boxes/keypoints) on live video.
4. Includes at least one extra feature and documents privacy behavior.

## What This Project Implements
- Client-side face detection with TensorFlow.js (`@tensorflow-models/face-detection`).
- Extra feature: Client-side hand detection (`@tensorflow-models/hand-pose-detection`) used for a nail-biting proximity signal.
- Live camera stream with overlay rendering on top of video.

## Privacy
- Inference runs in the browser only.
- Video frames and face/hand detections are not sent to any backend by app logic.
- Network activity is expected only for initial app/model asset loading.

## Tech Stack
- TypeScript
- Vite
- Vitest
- TensorFlow.js WebGL backend
- TFJS Face Detection + Hand Pose Detection models

## Project Structure
- `src/main.ts`: app shell entry for Demo route.
- `src/debugMain.ts`: app shell entry for Debug route.
- `src/app/routes/demoRoute.ts`: main user-facing composition.
- `src/app/routes/debugRoute.ts`: debug composition (`ViewportDebug`, `CameraDebug`).
- `src/engine/createDetectionEngine.ts`: camera + model + inference loop orchestration.
- `src/services/cameraService.ts`: camera lifecycle, permission/errors, device handling.
- `src/render/ViewportTransform.ts`: pure coordinate mapping (video px <-> canvas px).
- `src/render/OverlayRenderer.ts`: pure overlay drawing from detection data.
- `src/runtime/*`: scheduling, gating, controller, debug logging utilities.
- `src/contracts/*`: shared detection/frame/inference type contracts.
- `src/features/nailBite/NailBiteDetector.ts`: hand-to-mouth scoring/state logic.
- `tests/*`: unit tests for runtime, engine, rendering, services, and ML wrappers.

## Architecture Notes
- Canonical coordinates are stored in **source video pixel coordinates**.
- Rendering uses `ViewportTransform` to map into canvas coordinates (including mirror/letterbox handling).
- Inference cadence is managed by `InferenceScheduler` and coordinated by `InferenceController`.
- Shared contracts in `src/contracts/*` are the source of truth across engine/runtime/render/ML modules.

## Setup
### Prerequisites
- Node.js 18+ (recommended modern LTS)
- npm
- A secure context for camera use (localhost or HTTPS)

### Install
```bash
npm i
```

## Run
### Demo app
```bash
npm run dev
```
Open the local Vite URL (typically `http://localhost:5173`).

### Debug surface
With dev server running, open:
- `http://localhost:5173/debug.html`

## Build
```bash
npm run build
```

## Tests
```bash
npm test
```

## Manual Smoke Checklist
Top-level and module smoke docs are in `docs/`:
- `docs/MANUAL_SMOKE.md`
- `docs/manual-smoke-camera.md`
- `docs/manual-smoke-demo.md`
- `docs/manual-smoke-viewport.md`
