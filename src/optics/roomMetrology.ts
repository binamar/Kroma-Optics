export interface Point2D {
  x: number; // normalized 0..1 left-to-right
  y: number; // normalized 0..1 top-to-bottom
}

export interface RoomMetrologyResult {
  widthMeters: number;
  lengthMeters: number;
  areaSqMeters: number;
  areaSqFeet: number;
  perimeterMeters: number;
  aspectRatio: number;
  estimatedFovDeg: number;
  edgeLengthsMeters: [number, number, number, number]; // top, right, bottom, left
}

export const DEFAULT_ROOM_QUAD: [Point2D, Point2D, Point2D, Point2D] = [
  { x: 0.25, y: 0.52 }, // top-left
  { x: 0.75, y: 0.52 }, // top-right
  { x: 0.88, y: 0.88 }, // bottom-right
  { x: 0.12, y: 0.88 }, // bottom-left
];

/**
 * Solves an 8x8 linear system A * x = b using Gaussian elimination with partial pivoting.
 */
function solveLinear8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = row;
      }
    }
    if (maxVal < 1e-9) return null;

    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Computes planar perspective homography H mapping unit square:
 * (0,0)->p0, (1,0)->p1, (1,1)->p2, (0,1)->p3
 * where p_i are in centered isotropic image coordinates.
 */
function computeUnitSquareHomography(pts: [Point2D, Point2D, Point2D, Point2D]): number[] | null {
  const src: Point2D[] = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];

  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const { x: u, y: v } = src[i];
    const { x, y } = pts[i];
    A.push([u, v, 1, 0, 0, 0, -x * u, -x * v]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -y * u, -y * v]);
    b.push(y);
  }

  const h = solveLinear8(A, b);
  if (!h) return null;
  return [...h, 1];
}

/**
 * Computes real-world metric dimensions and area from 4 perspective quad corners
 * and one calibrated reference edge length (top/front edge p0->p1 in meters).
 */
export function computeRoomMetrology(
  corners: [Point2D, Point2D, Point2D, Point2D],
  referenceWidthMeters: number,
  canvasAspect: number
): RoomMetrologyResult {
  const safeRef = Math.max(0.2, Math.min(50, referenceWidthMeters));
  const aspect = Math.max(0.4, Math.min(2.5, canvasAspect));

  // Convert normalized 0..1 coords to centered isotropic image coordinates
  const iso: [Point2D, Point2D, Point2D, Point2D] = [
    { x: (corners[0].x - 0.5) * aspect, y: 0.5 - corners[0].y },
    { x: (corners[1].x - 0.5) * aspect, y: 0.5 - corners[1].y },
    { x: (corners[2].x - 0.5) * aspect, y: 0.5 - corners[2].y },
    { x: (corners[3].x - 0.5) * aspect, y: 0.5 - corners[3].y },
  ];

  const H = computeUnitSquareHomography(iso);

  let aspectRatio = 1.25;
  let f = 0.95; // default ~55 deg vertical FOV

  if (H) {
    // Column 1 (u-direction) and Column 2 (v-direction) of H
    const h1x = H[0], h1y = H[3], h1z = H[6];
    const h2x = H[1], h2y = H[4], h2z = H[7];

    // Auto-estimate focal length f from orthogonality of rectangle edges in 3D:
    // (h1x*h2x + h1y*h2y)/f^2 + h1z*h2z = 0
    const zProd = h1z * h2z;
    if (Math.abs(zProd) > 1e-4) {
      const fSq = -(h1x * h2x + h1y * h2y) / zProd;
      if (fSq > 0.35 && fSq < 3.5) {
        f = Math.sqrt(fSq);
      }
    }

    const norm1 = Math.hypot(h1x / f, h1y / f, h1z);
    const norm2 = Math.hypot(h2x / f, h2y / f, h2z);

    if (norm1 > 1e-6 && norm2 > 1e-6) {
      aspectRatio = Math.max(0.2, Math.min(6.0, norm2 / norm1));
    }
  }

  const widthMeters = safeRef;
  const lengthMeters = Number((widthMeters * aspectRatio).toFixed(2));
  const areaSqMeters = Number((widthMeters * lengthMeters).toFixed(2));
  const areaSqFeet = Number((areaSqMeters * 10.7639).toFixed(1));
  const perimeterMeters = Number((2 * (widthMeters + lengthMeters)).toFixed(2));
  const estimatedFovDeg = Math.round((2 * Math.atan(0.5 / f) * 180) / Math.PI);

  return {
    widthMeters: Number(widthMeters.toFixed(2)),
    lengthMeters,
    areaSqMeters,
    areaSqFeet,
    perimeterMeters,
    aspectRatio: Number(aspectRatio.toFixed(2)),
    estimatedFovDeg,
    edgeLengthsMeters: [
      Number(widthMeters.toFixed(2)),
      lengthMeters,
      Number(widthMeters.toFixed(2)),
      lengthMeters,
    ],
  };
}

/**
 * Evaluates bilinear/perspective grid points inside the 4 quad corners for crisp SVG overlay rendering.
 */
export function buildQuadGridLines(
  corners: [Point2D, Point2D, Point2D, Point2D],
  divisions = 4
): Array<{ x1: number; y1: number; x2: number; y2: number }> {
  const iso = corners;
  const H = computeUnitSquareHomography(iso);
  const lines: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

  const project = (u: number, v: number): Point2D => {
    if (!H) {
      // Fallback bilinear interpolation
      const topX = corners[0].x * (1 - u) + corners[1].x * u;
      const topY = corners[0].y * (1 - u) + corners[1].y * u;
      const botX = corners[3].x * (1 - u) + corners[2].x * u;
      const botY = corners[3].y * (1 - u) + corners[2].y * u;
      return {
        x: topX * (1 - v) + botX * v,
        y: topY * (1 - v) + botY * v,
      };
    }
    const w = H[6] * u + H[7] * v + H[8];
    return {
      x: (H[0] * u + H[1] * v + H[2]) / w,
      y: (H[3] * u + H[4] * v + H[5]) / w,
    };
  };

  for (let i = 1; i < divisions; i++) {
    const t = i / divisions;
    const hStart = project(0, t);
    const hEnd = project(1, t);
    lines.push({ x1: hStart.x, y1: hStart.y, x2: hEnd.x, y2: hEnd.y });

    const vStart = project(t, 0);
    const vEnd = project(t, 1);
    lines.push({ x1: vStart.x, y1: vStart.y, x2: vEnd.x, y2: vEnd.y });
  }

  return lines;
}
