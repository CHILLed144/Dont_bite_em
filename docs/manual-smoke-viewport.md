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
- Inference (fake) scheduling + gating:
  - Set `Mode` to `Fake`.
  - Enable `Inference`.
  - Enable `Simulate face present`.
  - `faceRuns` increases at about 12/s.
  - `facePresent` becomes `true`.
- Grace/hysteresis behavior:
  - Disable `Simulate face present`.
  - `handRuns` stops increasing.
  - `facePresent` remains `true` for about 500ms, then turns `false`.
- Retina / high-DPR crispness:
  - On a high-DPR display, diagnostics and fake overlay points should stay sharp (not blurry) and aligned.
- Optional mobile orientation:
  - On mobile, rotate orientation.
  - Overlay remains aligned after layout settles.
- Repeated toggle stability:
  - Toggle `Mode` between `TFJS Face` and `Fake` repeatedly while `Inference` is enabled.
  - Confirm there is no duplicate-loop behavior, no stuck camera, and no console spam.
  - Toggle `Inference` on/off several times.
  - Confirm overlays render correctly each time and there is no duplicate-loop behavior or console spam.
- TFJS face mode:
  - Start camera, set `Mode` to `TFJS Face`, and enable `Inference`.
  - Face boxes and keypoints (including mouth point when available) appear and align with the visible face.
  - Resize the viewport and toggle `MirrorX`; boxes and keypoints remain aligned.
  - `faceRuns` roughly follows scheduler face FPS and UI remains responsive.
- TFJS hand mode in ViewportDebug:
  - Start camera, set `Mode` to `TFJS Face`, and enable `Inference`.
  - Toggle `Hand detector: TFJS` on.
  - Show a hand in frame; hand keypoints should appear and align with the visible hand.
  - Confirm UI remains responsive and performance is acceptable while face + hand are active.
  - Turn away or hide the face; after the face grace window, `handRuns` should stop increasing.
  - Toggle `Hand detector: TFJS` on/off repeatedly while inference is running.
  - Confirm there are no duplicate inference loops, no stuck camera, and no persistent overlay artifacts.

## Cleanup
- Click `Stop` and confirm stream stops.
- Navigate away/reload and confirm no camera leak.
