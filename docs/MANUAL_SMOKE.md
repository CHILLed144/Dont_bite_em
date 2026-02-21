# Manual Smoke Checks

This is the top-level manual smoke checklist for the app.
Use it as a quick pass/fail runbook, then follow module checklists for deeper coverage.

## Core App Smoke (Quick)

1. Camera can start and stream video.
2. Camera can stop and releases the device cleanly.
3. Permission denial shows a clear error and recovery path.

Detailed camera procedure: `docs/manual-smoke-camera.md`
Detailed demo procedure: `docs/manual-smoke-demo.md`

## Overlay Alignment (Later)

1. Fake bbox/keypoints draw correctly and remain aligned on resize.

## Privacy (Later)

1. After initial app/model asset load, inference/processing does not trigger new network requests.

## Checklist Conventions

1. Keep this file short and cross-module.
2. Add one `docs/manual-smoke-<module>.md` file per subsystem when checks are more than a few bullets.
3. Avoid duplicating detailed steps here; link to the module checklist instead.
