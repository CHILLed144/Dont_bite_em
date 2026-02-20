import type {
  BBoxVideoPx,
  FaceDetection,
  HandDetection,
  KeypointVideoPx,
} from '../contracts/detections';

type DrawOptions = {
  showScores?: boolean;
  showKeypointNames?: boolean;
};

type StatsOverlay = {
  fps?: number;
  faceMs?: number;
  handMs?: number;
};

type ViewportTransformLike = {
  videoPxToCanvasPx: (p: KeypointVideoPx) => { x: number; y: number };
  rectVideoPxToCanvasPx: (r: BBoxVideoPx) => BBoxVideoPx;
};

const DEFAULT_TEXT_X = 8;
const DEFAULT_TEXT_Y = 16;
const DEFAULT_TEXT_LINE_H = 16;
const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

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

  drawFaces(faces: FaceDetection[], opts?: DrawOptions): void {
    for (const face of faces) {
      const mapped = this.transform.rectVideoPxToCanvasPx(face.bbox);
      this.ctx.strokeRect(mapped.x, mapped.y, mapped.w, mapped.h);

      if (opts?.showScores && typeof face.score === 'number') {
        this.ctx.fillText(face.score.toFixed(2), mapped.x, Math.max(12, mapped.y - 4));
      }

      const facePoints = face.keypoints;
      if (!facePoints) {
        continue;
      }

      for (const facePoint of facePoints) {
        const mappedPoint = this.transform.videoPxToCanvasPx(facePoint);
        this.drawPoint(mappedPoint.x, mappedPoint.y);

        if (opts?.showKeypointNames && facePoint.name) {
          this.ctx.fillText(facePoint.name, mappedPoint.x + 4, mappedPoint.y - 4);
        }
      }
    }
  }

  drawHands(hands: HandDetection[], _opts?: DrawOptions): void {
    for (const hand of hands) {
      const mappedKeypoints = hand.keypoints.map((keypoint) => this.transform.videoPxToCanvasPx(keypoint));

      for (const [fromIdx, toIdx] of HAND_CONNECTIONS) {
        const fromPoint = mappedKeypoints[fromIdx];
        const toPoint = mappedKeypoints[toIdx];
        if (!fromPoint || !toPoint) {
          continue;
        }

        this.ctx.beginPath();
        this.ctx.moveTo(fromPoint.x, fromPoint.y);
        this.ctx.lineTo(toPoint.x, toPoint.y);
        this.ctx.stroke();
      }

      for (const mappedPoint of mappedKeypoints) {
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
