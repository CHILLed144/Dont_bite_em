# In-browser Face Detection App (Client-side only)

## Hard constraints
- All inference runs in the browser. No server-side frame/face processing.
- Privacy: after initial app + model assets load, do not send frames or face data to any server.
- Must: request camera permission, show live video, overlay detection results.
- Extra feature required (snapshot, stats, toggle, or nail-bite heuristic).

## Architecture rules
- Single responsibility modules.
- Detectors output data only; renderers draw only.
- Always declare coordinate space (normalized vs video px vs canvas px).
- Use a scheduler (don’t infer every animation frame by default).

## Agent workflow rules
- Minimal diffs; do not refactor unrelated code.
- Do not add dependencies or change tooling unless asked explicitly.
- Deterministic logic gets unit tests.
- ML wrappers: contract + fixture tests (coarse assertions, not exact pixels).
- Always output: files changed + test commands + manual smoke checklist if browser APIs involved.

## Definition of done for a task
- Tests pass (at minimum unit tests).
- No leaked camera tracks after stop.
- Clear verification steps and known limitations.
