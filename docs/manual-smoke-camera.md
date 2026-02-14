# Camera Debug Manual Smoke Checklist

This is the detailed camera module smoke checklist.
Top-level smoke index: `docs/MANUAL_SMOKE.md`

1. Allow permission: click `Start`, allow camera permission, verify video appears and state becomes `streaming`.
2. Deny permission: click `Start`, deny camera permission, verify state becomes `error` and the shown error code/message is mapped (for example `PERMISSION_DENIED`).
3. Start/Stop repeated 5 times: click `Start` then `Stop` five times, verify no leftover active tracks and camera LED turns off after each stop.
4. Refresh page while streaming: click `Start` and confirm streaming, refresh the page, verify camera stops cleanly and LED is not stuck on.
