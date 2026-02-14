# Viewport Debug Manual Smoke

## Page
- Run dev server and open the app root.
- The page title should be `ViewportDebug`.

## Checks
- Start camera shows diagnostics:
  - Click `Start`.
  - Video stream appears.
  - Canvas overlay shows drawn video-region rectangle, corner markers, and metrics text.
- Resize keeps alignment:
  - Resize browser width/height.
  - Overlay rectangle and markers stay aligned with the visible video content.
- Mirror toggle keeps alignment:
  - Toggle `MirrorX` on and off.
  - Video flips horizontally.
  - Overlay diagnostics remain aligned with the mirrored/unmirrored display.
- Retina / high-DPR crispness:
  - On a high-DPR display, diagnostics should stay sharp (not blurry) and aligned.
- Optional mobile orientation:
  - On mobile, rotate orientation.
  - Overlay remains aligned after layout settles.

## Cleanup
- Click `Stop` and confirm stream stops.
- Navigate away/reload and confirm no camera leak.
