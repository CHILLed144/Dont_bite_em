function formatCssPx(value: number): string {
  return `${value}px`;
}

export function syncCanvasSize(
  canvasEl: HTMLCanvasElement,
  cssW: number,
  cssH: number,
  canvasW: number,
  canvasH: number,
): void {
  const cssWidth = formatCssPx(cssW);
  const cssHeight = formatCssPx(cssH);

  if (canvasEl.style.width !== cssWidth) {
    canvasEl.style.width = cssWidth;
  }

  if (canvasEl.style.height !== cssHeight) {
    canvasEl.style.height = cssHeight;
  }

  // Avoid unnecessary backing-store resets because assigning width/height clears bitmap.
  if (canvasEl.width !== canvasW) {
    canvasEl.width = canvasW;
  }

  if (canvasEl.height !== canvasH) {
    canvasEl.height = canvasH;
  }
}

export function getVideoCssSize(videoEl: HTMLVideoElement): {
  cssW: number;
  cssH: number;
} {
  const rect = videoEl.getBoundingClientRect();
  return {
    cssW: Math.max(0, rect.width),
    cssH: Math.max(0, rect.height),
  };
}
