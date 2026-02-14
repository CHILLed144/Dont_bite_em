export type FitMode = 'contain';

export type ViewportTransformOptions = {
  mirrorX?: boolean;
  fit?: FitMode;
};

type Point = { x: number; y: number };
type Rect = { x: number; y: number; w: number; h: number };

type CreateViewportTransformArgs = {
  videoW: number;
  videoH: number;
  canvasW: number;
  canvasH: number;
  opts?: ViewportTransformOptions;
};

type ViewportParams = {
  scale: number;
  offsetX: number;
  offsetY: number;
  drawW: number;
  drawH: number;
  mirrorX: boolean;
};

function assertPositiveSize(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be > 0`);
  }
}

export function createViewportTransform(args: CreateViewportTransformArgs) {
  const { videoW, videoH, canvasW, canvasH, opts } = args;

  assertPositiveSize('videoW', videoW);
  assertPositiveSize('videoH', videoH);
  assertPositiveSize('canvasW', canvasW);
  assertPositiveSize('canvasH', canvasH);

  const fit = opts?.fit ?? 'contain';
  if (fit !== 'contain') {
    throw new Error(`Unsupported fit mode: ${fit}`);
  }

  const mirrorX = opts?.mirrorX ?? false;
  const scale = Math.min(canvasW / videoW, canvasH / videoH);
  const drawW = videoW * scale;
  const drawH = videoH * scale;
  const offsetX = (canvasW - drawW) / 2;
  const offsetY = (canvasH - drawH) / 2;

  function videoPxToCanvasPx(p: Point): Point {
    const xWithinDraw = mirrorX ? drawW - p.x * scale : p.x * scale;
    return {
      x: offsetX + xWithinDraw,
      y: offsetY + p.y * scale,
    };
  }

  function canvasPxToVideoPx(p: Point): Point {
    const drawX = p.x - offsetX;
    const videoXUnmirrored = drawX / scale;

    return {
      x: mirrorX ? videoW - videoXUnmirrored : videoXUnmirrored,
      y: (p.y - offsetY) / scale,
    };
  }

  function rectVideoPxToCanvasPx(r: Rect): Rect {
    const leftTop = videoPxToCanvasPx({ x: r.x, y: r.y });
    const rightBottom = videoPxToCanvasPx({ x: r.x + r.w, y: r.y + r.h });

    const x = Math.min(leftTop.x, rightBottom.x);
    const y = Math.min(leftTop.y, rightBottom.y);
    const w = Math.abs(rightBottom.x - leftTop.x);
    const h = Math.abs(rightBottom.y - leftTop.y);

    return { x, y, w, h };
  }

  function getParams(): ViewportParams {
    return {
      scale,
      offsetX,
      offsetY,
      drawW,
      drawH,
      mirrorX,
    };
  }

  return {
    videoPxToCanvasPx,
    canvasPxToVideoPx,
    rectVideoPxToCanvasPx,
    getParams,
  };
}
