type Point = { x: number; y: number; name?: string };
type Rect = { x: number; y: number; w: number; h: number };

type FaceOverlay = {
  bbox: Rect;
  score?: number;
  landmarks?: Point[];
};

type HandOverlay = {
  keypoints: Point[];
};

type DrawOptions = {
  showScores?: boolean;
  showLandmarkNames?: boolean;
};

type StatsOverlay = {
  fps?: number;
  faceMs?: number;
  handMs?: number;
};

type ViewportTransformLike = {
  videoPxToCanvasPx: (p: { x: number; y: number }) => { x: number; y: number };
  rectVideoPxToCanvasPx: (r: Rect) => Rect;
};

const DEFAULT_TEXT_X = 8;
const DEFAULT_TEXT_Y = 16;
const DEFAULT_TEXT_LINE_H = 16;

export class OverlayRenderer {
  private ctx: CanvasRenderingContext2D;
  private transform: ViewportTransformLike;

  constructor(ctx: CanvasRenderingContext2D, transform: ViewportTransformLike) {
    this.ctx = ctx;
    this.transform = transform;
  }

  setTransform(transform: ViewportTransformLike): void {
    this.transform = transform;
  }

  clear(): void {
    this.ctx.clearRect(0, 0, this.ctx.canvas.width, this.ctx.canvas.height);
  }

  drawFaces(faces: FaceOverlay[], opts?: DrawOptions): void {
    for (const face of faces) {
      const mapped = this.transform.rectVideoPxToCanvasPx(face.bbox);
      this.ctx.strokeRect(mapped.x, mapped.y, mapped.w, mapped.h);

      if (opts?.showScores && typeof face.score === 'number') {
        this.ctx.fillText(face.score.toFixed(2), mapped.x, Math.max(12, mapped.y - 4));
      }

      if (!face.landmarks) {
        continue;
      }

      for (const landmark of face.landmarks) {
        const mappedPoint = this.transform.videoPxToCanvasPx(landmark);
        this.drawPoint(mappedPoint.x, mappedPoint.y);

        if (opts?.showLandmarkNames && landmark.name) {
          this.ctx.fillText(landmark.name, mappedPoint.x + 4, mappedPoint.y - 4);
        }
      }
    }
  }

  drawHands(hands: HandOverlay[], _opts?: DrawOptions): void {
    for (const hand of hands) {
      for (const keypoint of hand.keypoints) {
        const mappedPoint = this.transform.videoPxToCanvasPx(keypoint);
        this.drawPoint(mappedPoint.x, mappedPoint.y);
      }
    }
  }

  drawStats(stats: StatsOverlay, _opts?: DrawOptions): void {
    const lines: string[] = [];
    if (typeof stats.fps === 'number') lines.push(`FPS: ${stats.fps.toFixed(1)}`);
    if (typeof stats.faceMs === 'number') lines.push(`Face: ${stats.faceMs.toFixed(1)}ms`);
    if (typeof stats.handMs === 'number') lines.push(`Hand: ${stats.handMs.toFixed(1)}ms`);

    lines.forEach((line, i) => {
      this.ctx.fillText(line, DEFAULT_TEXT_X, DEFAULT_TEXT_Y + i * DEFAULT_TEXT_LINE_H);
    });
  }

  private drawPoint(x: number, y: number): void {
    this.ctx.beginPath();
    this.ctx.arc(x, y, 2, 0, Math.PI * 2);
    this.ctx.fill();
  }
}

