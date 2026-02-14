# Services rules
- Services must not touch DOM rendering/canvas.
- Expose state via callbacks/events; keep modules deterministic where possible.
- Prefer pure unit tests with mocked browser APIs.
