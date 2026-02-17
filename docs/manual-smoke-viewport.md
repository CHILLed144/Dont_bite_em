# Viewport Debug Manual Smoke

## Page
- Run dev server and open the app root.
- The page title should be `ViewportDebug`.

## Checks
- Start camera shows diagnostics:
  - Click `Start`.
  - Video stream appears.
  - Canvas overlay shows drawn video-region rectangle, corner markers, and metrics text.
- Fake overlay draws in video coordinates:
  - Enable `Fake overlay`.
  - A face rectangle and points appear on top of the video.
  - Landmarks and hand keypoints are visible and stable.
- Resize keeps alignment:
  - Resize browser width/height.
  - Overlay rectangle/markers and fake overlay points stay aligned with the visible video content.
- Mirror toggle keeps alignment:
  - Toggle `MirrorX` on and off.
  - Video flips horizontally.
  - Overlay diagnostics and fake overlay flip and remain aligned with the mirrored/unmirrored display.
- Retina / high-DPR crispness:
  - On a high-DPR display, diagnostics and fake overlay points should stay sharp (not blurry) and aligned.
- Optional mobile orientation:
  - On mobile, rotate orientation.
  - Overlay remains aligned after layout settles.

## Cleanup
- Click `Stop` and confirm stream stops.
- Navigate away/reload and confirm no camera leak.
