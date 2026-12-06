/**
 * Clean Scan — pure TypeScript document boundary detection & perspective warp.
 *
 * Works identically on Web, iOS, and Android with zero native dependencies:
 *   1. Downscales the image to a ~320px working buffer.
 *   2. Generates candidate paper-foreground masks (luminance/chroma paper score
 *      with multiple threshold levels + border-color distance).
 *   3. Extracts the main document connected component, computes its convex hull,
 *      simplifies to 4 sides, fits straight lines to each edge (ignoring curled
 *      corner tips) and intersects adjacent lines to obtain 4 sub-pixel corners.
 *   4. Applies an inverse projective homography with bilinear interpolation to
 *      deskew and crop out surrounding table/desk background.
 */

import { sampleBicubicRGBA } from './deblur';
import { assertValidImage, clamp, type PixelImage } from './enhance';

export interface Point2D {
  x: number;
  y: number;
}

export interface DocumentQuad {
  topLeft: Point2D;
  topRight: Point2D;
  bottomRight: Point2D;
  bottomLeft: Point2D;
}

export interface DocumentDetectionResult {
  quad: DocumentQuad;
  /** Confidence in [0, 1]; >= 0.45 indicates a clear document boundary. */
  confidence: number;
}

const WORK_MAX_DIM = 320;

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                    */
/* ------------------------------------------------------------------ */

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Order 4 arbitrary corner points as [topLeft, topRight, bottomRight, bottomLeft]. */
export function orderQuadCorners(points: Point2D[]): DocumentQuad {
  if (points.length !== 4) {
    throw new Error(`Expected 4 corner points, got ${points.length}.`);
  }
  const bySum = [...points].sort((a, b) => a.x + a.y - (b.x + b.y));
  const topLeft = bySum[0];
  const bottomRight = bySum[3];
  const remaining = [bySum[1], bySum[2]].sort((a, b) => a.y - a.x - (b.y - b.x));
  const topRight = remaining[0];
  const bottomLeft = remaining[1];
  return { topLeft, topRight, bottomRight, bottomLeft };
}

export function quadToArray(q: DocumentQuad): [Point2D, Point2D, Point2D, Point2D] {
  return [q.topLeft, q.topRight, q.bottomRight, q.bottomLeft];
}

function polygonArea(pts: Point2D[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) * 0.5;
}

function isConvexQuad(pts: [Point2D, Point2D, Point2D, Point2D]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const c = pts[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-3) return false;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

function minQuadAngleDeg(pts: [Point2D, Point2D, Point2D, Point2D]): number {
  let minDeg = 180;
  for (let i = 0; i < 4; i++) {
    const prev = pts[(i + 3) % 4];
    const curr = pts[i];
    const next = pts[(i + 1) % 4];
    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < 1 || len2 < 1) return 0;
    const cos = clamp((v1x * v2x + v1y * v2y) / (len1 * len2), -1, 1);
    const deg = (Math.acos(cos) * 180) / Math.PI;
    if (deg < minDeg) minDeg = deg;
  }
  return minDeg;
}

/** Andrew's monotone chain convex hull (returns CCW points). */
function convexHull(points: Point2D[]): Point2D[] {
  if (points.length <= 3) return points.slice();
  const sorted = [...points].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const cross = (o: Point2D, a: Point2D, b: Point2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Point2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * Reduce a convex polygon to 4 vertices by iteratively dropping whichever
 * vertex causes the smallest triangle area loss.
 */
function simplifyHullToQuad(hull: Point2D[]): Point2D[] | null {
  if (hull.length < 4) return null;
  const pts = hull.slice();
  while (pts.length > 4) {
    let minLoss = Infinity;
    let dropIdx = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length];
      const b = pts[i];
      const c = pts[(i + 1) % pts.length];
      const loss = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) * 0.5;
      if (loss < minLoss) {
        minLoss = loss;
        dropIdx = i;
      }
    }
    pts.splice(dropIdx, 1);
  }
  return pts;
}

interface Line2D {
  /** Normalized normal (nx, ny) such that nx*x + ny*y + c = 0. */
  nx: number;
  ny: number;
  c: number;
}

function fitLineTLS(pts: Point2D[]): Line2D | null {
  if (pts.length < 2) return null;
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
  }
  mx /= pts.length;
  my /= pts.length;

  let cxx = 0;
  let cyy = 0;
  let cxy = 0;
  for (const p of pts) {
    const dx = p.x - mx;
    const dy = p.y - my;
    cxx += dx * dx;
    cyy += dy * dy;
    cxy += dx * dy;
  }
  // Smallest eigenvector of 2x2 covariance matrix gives the line normal.
  const trace = cxx + cyy;
  const det = cxx * cyy - cxy * cxy;
  const disc = Math.sqrt(Math.max(0, trace * trace * 0.25 - det));
  const lambdaMin = trace * 0.5 - disc;
  let nx: number;
  let ny: number;
  if (Math.abs(cxy) > 1e-6) {
    nx = lambdaMin - cyy;
    ny = cxy;
  } else if (cxx <= cyy) {
    nx = 1;
    ny = 0;
  } else {
    nx = 0;
    ny = 1;
  }
  const len = Math.hypot(nx, ny);
  if (len < 1e-8) return null;
  nx /= len;
  ny /= len;
  return { nx, ny, c: -(nx * mx + ny * my) };
}

function intersectLines(l1: Line2D, l2: Line2D): Point2D | null {
  const det = l1.nx * l2.ny - l2.nx * l1.ny;
  if (Math.abs(det) < 1e-4) return null;
  const x = (l1.ny * l2.c - l2.ny * l1.c) / det;
  const y = (l2.nx * l1.c - l1.nx * l2.c) / det;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function pointToSegmentDist(p: Point2D, a: Point2D, b: Point2D): { dist: number; t: number } {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  if (len2 < 1e-6) return { dist: dist(p, a), t: 0 };
  const t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2;
  const projX = a.x + clamp(t, 0, 1) * vx;
  const projY = a.y + clamp(t, 0, 1) * vy;
  return { dist: Math.hypot(p.x - projX, p.y - projY), t };
}

/* ------------------------------------------------------------------ */
/* Working-buffer image analysis                                       */
/* ------------------------------------------------------------------ */

interface WorkingData {
  w: number;
  h: number;
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  lum: Float32Array;
  paperScore: Float32Array;
  grad: Float32Array;
}

function buildWorkingData(image: PixelImage): WorkingData {
  const longest = Math.max(image.width, image.height);
  const scale = longest > WORK_MAX_DIM ? WORK_MAX_DIM / longest : 1;
  const w = Math.max(8, Math.round(image.width * scale));
  const h = Math.max(8, Math.round(image.height * scale));
  const n = w * h;

  const rRaw = new Float32Array(n);
  const gRaw = new Float32Array(n);
  const bRaw = new Float32Array(n);

  for (let y = 0; y < h; y++) {
    const sy = Math.min(image.height - 1, Math.floor((y + 0.5) * (image.height / h)));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(image.width - 1, Math.floor((x + 0.5) * (image.width / w)));
      const srcIdx = (sy * image.width + sx) * 4;
      const dstIdx = y * w + x;
      rRaw[dstIdx] = image.data[srcIdx];
      gRaw[dstIdx] = image.data[srcIdx + 1];
      bRaw[dstIdx] = image.data[srcIdx + 2];
    }
  }

  // 3x3 box blur to suppress text strokes and wood grain.
  const smooth = (src: Float32Array): Float32Array => {
    const out = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      const ym = Math.max(0, y - 1);
      const yp = Math.min(h - 1, y + 1);
      for (let x = 0; x < w; x++) {
        const xm = Math.max(0, x - 1);
        const xp = Math.min(w - 1, x + 1);
        out[y * w + x] =
          (src[ym * w + xm] +
            src[ym * w + x] +
            src[ym * w + xp] +
            src[y * w + xm] +
            src[y * w + x] +
            src[y * w + xp] +
            src[yp * w + xm] +
            src[yp * w + x] +
            src[yp * w + xp]) /
          9;
      }
    }
    return out;
  };

  const r = smooth(rRaw);
  const g = smooth(gRaw);
  const b = smooth(bRaw);
  const lum = new Float32Array(n);
  const paperScore = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const l = 0.299 * r[i] + 0.587 * g[i] + 0.114 * b[i];
    const maxC = Math.max(r[i], g[i], b[i]);
    const minC = Math.min(r[i], g[i], b[i]);
    const chroma = maxC - minC;
    lum[i] = l;
    paperScore[i] = clamp(l - 1.05 * chroma, 0, 255);
  }

  // Color-aware Sobel gradient magnitude.
  const grad = new Float32Array(n);
  const sobelMax = (x: number, y: number): number => {
    const xm = x - 1;
    const xp = x + 1;
    const ym = y - 1;
    const yp = y + 1;
    let best = 0;
    for (const ch of [r, g, b]) {
      const gx =
        -ch[ym * w + xm] +
        ch[ym * w + xp] -
        2 * ch[y * w + xm] +
        2 * ch[y * w + xp] -
        ch[yp * w + xm] +
        ch[yp * w + xp];
      const gy =
        -ch[ym * w + xm] -
        2 * ch[ym * w + x] -
        ch[ym * w + xp] +
        ch[yp * w + xm] +
        2 * ch[yp * w + x] +
        ch[yp * w + xp];
      const m = Math.hypot(gx, gy) * 0.25;
      if (m > best) best = m;
    }
    return best;
  };
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      grad[y * w + x] = sobelMax(x, y);
    }
  }

  return { w, h, r, g, b, lum, paperScore, grad };
}

function otsuThreshold(values: Float32Array): number {
  const hist = new Uint32Array(256);
  let total = values.length;
  for (let i = 0; i < total; i++) {
    const v = clamp(Math.round(values[i]), 0, 255);
    hist[v]++;
  }
  let sumAll = 0;
  for (let t = 0; t < 256; t++) sumAll += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let best = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVar) {
      maxVar = between;
      best = t;
    }
  }
  return best;
}

/** 3x3 morphological closing (dilate then erode) to fill text/table gaps. */
function closeMask(mask: Uint8Array, w: number, h: number, radius = 2): Uint8Array {
  const dil = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      let on = 0;
      for (let yy = y0; yy <= y1 && !on; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          if (mask[yy * w + xx]) {
            on = 1;
            break;
          }
        }
      }
      dil[y * w + x] = on;
    }
  }
  const er = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      let on = 1;
      for (let yy = y0; yy <= y1 && on; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          if (!dil[yy * w + xx]) {
            on = 0;
            break;
          }
        }
      }
      er[y * w + x] = on;
    }
  }
  return er;
}

interface ComponentInfo {
  area: number;
  boundary: Point2D[];
  cx: number;
  cy: number;
}

function extractTopComponents(mask: Uint8Array, w: number, h: number): ComponentInfo[] {
  const labels = new Int32Array(w * h);
  const queue = new Int32Array(w * h);
  const components: ComponentInfo[] = [];
  let nextLabel = 1;

  for (let idx = 0; idx < w * h; idx++) {
    if (!mask[idx] || labels[idx] !== 0) continue;
    const label = nextLabel++;
    labels[idx] = label;
    let head = 0;
    let tail = 0;
    queue[tail++] = idx;

    let area = 0;
    let sumX = 0;
    let sumY = 0;
    const boundary: Point2D[] = [];

    while (head < tail) {
      const curr = queue[head++];
      const cx = curr % w;
      const cy = Math.floor(curr / w);
      area++;
      sumX += cx;
      sumY += cy;

      let isBorder = cx === 0 || cy === 0 || cx === w - 1 || cy === h - 1;
      const neighbors = [
        cx > 0 ? curr - 1 : -1,
        cx < w - 1 ? curr + 1 : -1,
        cy > 0 ? curr - w : -1,
        cy < h - 1 ? curr + w : -1,
      ];
      for (const nb of neighbors) {
        if (nb === -1) continue;
        if (!mask[nb]) {
          isBorder = true;
        } else if (labels[nb] === 0) {
          labels[nb] = label;
          queue[tail++] = nb;
        }
      }
      if (isBorder) {
        boundary.push({ x: cx, y: cy });
      }
    }

    const frac = area / (w * h);
    if (frac >= 0.08 && frac <= 0.97 && boundary.length >= 16) {
      components.push({
        area,
        boundary,
        cx: sumX / area,
        cy: sumY / area,
      });
    }
  }

  components.sort((a, b) => b.area - a.area);
  return components.slice(0, 2);
}

/**
 * Fit 4 straight edges to the component boundary (avoiding curled corners)
 * and refine by snapping toward strong color gradients along each side.
 */
function fitQuadToComponent(
  comp: ComponentInfo,
  data: WorkingData,
): { quad: [Point2D, Point2D, Point2D, Point2D]; confidence: number } | null {
  const hull = convexHull(comp.boundary);
  const simple = simplifyHullToQuad(hull);
  if (!simple) return null;

  const ordered = quadToArray(orderQuadCorners(simple));
  const band = Math.max(3, Math.round(Math.min(data.w, data.h) * 0.035));

  const lines: Line2D[] = [];
  for (let side = 0; side < 4; side++) {
    const a = ordered[side];
    const b = ordered[(side + 1) % 4];
    const segPoints: Point2D[] = [];
    for (const p of comp.boundary) {
      const { dist: d, t } = pointToSegmentDist(p, a, b);
      // Exclude the outer 12% near each corner so folded/curled tips don't skew the edge.
      if (d <= band && t >= 0.12 && t <= 0.88) {
        segPoints.push(p);
      }
    }
    const fitted = segPoints.length >= 6 ? fitLineTLS(segPoints) : fitLineTLS([a, b]);
    if (!fitted) return null;
    lines.push(fitted);
  }

  const c0 = intersectLines(lines[3], lines[0]);
  const c1 = intersectLines(lines[0], lines[1]);
  const c2 = intersectLines(lines[1], lines[2]);
  const c3 = intersectLines(lines[2], lines[3]);
  if (!c0 || !c1 || !c2 || !c3) return null;

  // Allow partially off-screen corners up to 28% beyond the frame before clamping.
  const margin = Math.max(data.w, data.h) * 0.28;
  const rawCorners = [c0, c1, c2, c3];
  for (const c of rawCorners) {
    if (c.x < -margin || c.x > data.w - 1 + margin || c.y < -margin || c.y > data.h - 1 + margin) {
      return null;
    }
  }

  const clampedCorners: [Point2D, Point2D, Point2D, Point2D] = [
    { x: clamp(c0.x, 0, data.w - 1), y: clamp(c0.y, 0, data.h - 1) },
    { x: clamp(c1.x, 0, data.w - 1), y: clamp(c1.y, 0, data.h - 1) },
    { x: clamp(c2.x, 0, data.w - 1), y: clamp(c2.y, 0, data.h - 1) },
    { x: clamp(c3.x, 0, data.w - 1), y: clamp(c3.y, 0, data.h - 1) },
  ];

  const orderedQuad = quadToArray(orderQuadCorners(clampedCorners));
  if (!isConvexQuad(orderedQuad)) return null;

  const qArea = polygonArea(orderedQuad);
  const imgArea = data.w * data.h;
  const areaFrac = qArea / imgArea;
  if (areaFrac < 0.1 || areaFrac > 0.97) return null;

  const minAngle = minQuadAngleDeg(orderedQuad);
  if (minAngle < 42) return null;

  const wTop = dist(orderedQuad[0], orderedQuad[1]);
  const wBot = dist(orderedQuad[3], orderedQuad[2]);
  const hLeft = dist(orderedQuad[0], orderedQuad[3]);
  const hRight = dist(orderedQuad[1], orderedQuad[2]);
  const avgW = (wTop + wBot) * 0.5;
  const avgH = (hLeft + hRight) * 0.5;
  if (avgW < 10 || avgH < 10) return null;
  const aspect = Math.max(avgW, avgH) / Math.min(avgW, avgH);
  if (aspect > 4.2) return null;

  // Score the quad by gradient edge support, interior-vs-exterior contrast, and rectangularity.
  let edgeGradSum = 0;
  let edgeSamples = 0;
  let contrastSum = 0;
  let contrastSamples = 0;
  const stepOut = Math.max(3, Math.round(Math.min(data.w, data.h) * 0.025));

  for (let side = 0; side < 4; side++) {
    const a = orderedQuad[side];
    const b = orderedQuad[(side + 1) % 4];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 4) continue;
    // Inward normal (quad is ordered TL->TR->BR->BL clockwise in screen coords).
    const inX = -dy / len;
    const inY = dx / len;

    const samples = 24;
    for (let s = 1; s < samples; s++) {
      const t = s / samples;
      const px = Math.round(a.x + dx * t);
      const py = Math.round(a.y + dy * t);
      if (px >= 1 && px < data.w - 1 && py >= 1 && py < data.h - 1) {
        let localMax = 0;
        for (let oy = -2; oy <= 2; oy++) {
          for (let ox = -2; ox <= 2; ox++) {
            const xx = clamp(px + ox, 0, data.w - 1);
            const yy = clamp(py + oy, 0, data.h - 1);
            const g = data.grad[yy * data.w + xx];
            if (g > localMax) localMax = g;
          }
        }
        edgeGradSum += Math.min(1, localMax / 45);
        edgeSamples++;
      }

      const ix = Math.round(a.x + dx * t + inX * stepOut);
      const iy = Math.round(a.y + dy * t + inY * stepOut);
      const ox = Math.round(a.x + dx * t - inX * stepOut);
      const oy = Math.round(a.y + dy * t - inY * stepOut);
      if (
        ix >= 0 &&
        ix < data.w &&
        iy >= 0 &&
        iy < data.h &&
        ox >= 0 &&
        ox < data.w &&
        oy >= 0 &&
        oy < data.h
      ) {
        const inIdx = iy * data.w + ix;
        const outIdx = oy * data.w + ox;
        const rgbDiff = Math.hypot(
          data.r[inIdx] - data.r[outIdx],
          data.g[inIdx] - data.g[outIdx],
          data.b[inIdx] - data.b[outIdx],
        );
        contrastSum += Math.min(1, rgbDiff / 90);
        contrastSamples++;
      }
    }
  }

  const edgeScore = edgeSamples > 0 ? edgeGradSum / edgeSamples : 0;
  const contrastScore = contrastSamples > 0 ? contrastSum / contrastSamples : 0;
  const rectangularity = clamp(comp.area / qArea, 0, 1);
  const angleScore = clamp((minAngle - 40) / 50, 0, 1);

  const confidence =
    0.35 * edgeScore + 0.30 * contrastScore + 0.25 * rectangularity + 0.10 * angleScore;

  return { quad: orderedQuad, confidence };
}

function buildMaskFromThreshold(values: Float32Array, threshold: number): Uint8Array {
  const mask = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i++) {
    if (values[i] >= threshold) mask[i] = 1;
  }
  return mask;
}

function buildBorderDistanceValues(data: WorkingData): Float32Array {
  const borderR: number[] = [];
  const borderG: number[] = [];
  const borderB: number[] = [];
  const ring = Math.max(2, Math.round(Math.min(data.w, data.h) * 0.04));

  for (let y = 0; y < data.h; y++) {
    for (let x = 0; x < data.w; x++) {
      if (x < ring || x >= data.w - ring || y < ring || y >= data.h - ring) {
        const i = y * data.w + x;
        borderR.push(data.r[i]);
        borderG.push(data.g[i]);
        borderB.push(data.b[i]);
      }
    }
  }
  const median = (arr: number[]) => {
    arr.sort((a, b) => a - b);
    return arr[Math.floor(arr.length / 2)] ?? 0;
  };
  const bgR = median(borderR);
  const bgG = median(borderG);
  const bgB = median(borderB);

  const dists = new Float32Array(data.w * data.h);
  for (let i = 0; i < dists.length; i++) {
    const d = Math.hypot(data.r[i] - bgR, data.g[i] - bgG, data.b[i] - bgB);
    dists[i] = clamp(d * 0.65, 0, 255);
  }
  return dists;
}

/**
 * Detect the 4 corners of the document in `image` (in pixel coordinates of `image`).
 * Returns `null` when no clear rectangular document boundary is found.
 */
export function detectDocumentCorners(image: PixelImage): DocumentDetectionResult | null {
  assertValidImage(image);
  if (image.width < 16 || image.height < 16) return null;

  const data = buildWorkingData(image);
  const otsuPaper = otsuThreshold(data.paperScore);
  const borderDist = buildBorderDistanceValues(data);
  const otsuBorder = otsuThreshold(borderDist);

  // Contrast-stretched paperScore handles low-light shots where raw values are compressed.
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.paperScore.length; i++) {
    hist[clamp(Math.round(data.paperScore[i]), 0, 255)]++;
  }
  const pct = (frac: number) => {
    const target = Math.max(1, Math.round(data.paperScore.length * frac));
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= target) return v;
    }
    return 255;
  };
  const pLo = pct(0.02);
  const pHi = pct(0.98);
  const stretchedPaper = new Float32Array(data.paperScore.length);
  const span = Math.max(1, pHi - pLo);
  for (let i = 0; i < data.paperScore.length; i++) {
    stretchedPaper[i] = clamp(((data.paperScore[i] - pLo) * 255) / span, 0, 255);
  }
  const otsuStretched = otsuThreshold(stretchedPaper);

  const candidateMasks: Uint8Array[] = [
    buildMaskFromThreshold(data.paperScore, otsuPaper),
    buildMaskFromThreshold(data.paperScore, Math.max(15, otsuPaper * 0.78)),
    buildMaskFromThreshold(data.paperScore, Math.min(230, otsuPaper * 1.15)),
    buildMaskFromThreshold(stretchedPaper, otsuStretched),
    buildMaskFromThreshold(borderDist, otsuBorder),
    buildMaskFromThreshold(borderDist, Math.max(12, otsuBorder * 0.8)),
  ];

  let best: { quad: [Point2D, Point2D, Point2D, Point2D]; confidence: number } | null = null;

  for (const rawMask of candidateMasks) {
    const closed = closeMask(rawMask, data.w, data.h, 2);
    const comps = extractTopComponents(closed, data.w, data.h);
    for (const comp of comps) {
      const candidate = fitQuadToComponent(comp, data);
      if (!candidate) continue;
      if (!best || candidate.confidence > best.confidence) {
        best = candidate;
      }
    }
  }

  if (!best || best.confidence < 0.42) {
    return null;
  }

  const sx = image.width / data.w;
  const sy = image.height / data.h;
  const rawScaled: Point2D[] = best.quad.map((p) => ({
    x: clamp(p.x * sx, 0, image.width - 1),
    y: clamp(p.y * sy, 0, image.height - 1),
  }));
  // Slight 1.2% inward inset trims 1-2px desk border slivers along page edges.
  const cx = rawScaled.reduce((acc, p) => acc + p.x, 0) / 4;
  const cy = rawScaled.reduce((acc, p) => acc + p.y, 0) / 4;
  const inset = 0.016;
  const scaled: Point2D[] = rawScaled.map((p) => ({
    x: clamp(Math.round(p.x + (cx - p.x) * inset), 0, image.width - 1),
    y: clamp(Math.round(p.y + (cy - p.y) * inset), 0, image.height - 1),
  }));

  return {
    quad: orderQuadCorners(scaled),
    confidence: best.confidence,
  };
}

/* ------------------------------------------------------------------ */
/* Perspective warp (inverse homography + bilinear interpolation)      */
/* ------------------------------------------------------------------ */

function solveLinear8(A: number[][], b: number[]): number[] {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const diag = M[col][col];
    if (Math.abs(diag) < 1e-10) {
      throw new Error('Degenerate document corners cannot be perspective-warped.');
    }
    for (let j = col; j <= n; j++) M[col][j] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Perspective-warp the quadrilateral `quad` from `image` into an upright
 * rectangle with bilinear interpolation. Preserves aspect ratio and caps
 * the longest side at `maxDimension` (default 1600).
 */
export function warpPerspective(
  image: PixelImage,
  quad: DocumentQuad,
  maxDimension = 1600,
): PixelImage {
  assertValidImage(image);
  const { topLeft, topRight, bottomRight, bottomLeft } = orderQuadCorners([
    quad.topLeft,
    quad.topRight,
    quad.bottomRight,
    quad.bottomLeft,
  ]);

  const widthTop = dist(topLeft, topRight);
  const widthBot = dist(bottomLeft, bottomRight);
  const heightLeft = dist(topLeft, bottomLeft);
  const heightRight = dist(topRight, bottomRight);

  let outW = Math.max(2, Math.round(Math.max(widthTop, widthBot)));
  let outH = Math.max(2, Math.round(Math.max(heightLeft, heightRight)));
  const longest = Math.max(outW, outH);
  if (longest > maxDimension) {
    const scale = maxDimension / longest;
    outW = Math.max(2, Math.round(outW * scale));
    outH = Math.max(2, Math.round(outH * scale));
  }

  // Destination (u, v) corners -> Source (x, y) corners.
  const dstPts: [number, number][] = [
    [0, 0],
    [outW - 1, 0],
    [outW - 1, outH - 1],
    [0, outH - 1],
  ];
  const srcPts: [number, number][] = [
    [topLeft.x, topLeft.y],
    [topRight.x, topRight.y],
    [bottomRight.x, bottomRight.y],
    [bottomLeft.x, bottomLeft.y],
  ];

  const A: number[][] = [];
  const rhs: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = dstPts[i];
    const [x, y] = srcPts[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    rhs.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    rhs.push(y);
  }
  const [h0, h1, h2, h3, h4, h5, h6, h7] = solveLinear8(A, rhs);

  const out = new Uint8ClampedArray(outW * outH * 4);
  const inW = image.width;
  const inH = image.height;
  const src = image.data;

  for (let v = 0; v < outH; v++) {
    for (let u = 0; u < outW; u++) {
      const denom = h6 * u + h7 * v + 1;
      const sx = clamp((h0 * u + h1 * v + h2) / denom, 0, inW - 1);
      const sy = clamp((h3 * u + h4 * v + h5) / denom, 0, inH - 1);

      const [r, g, b] = sampleBicubicRGBA(src, inW, inH, sx, sy);
      const dstIdx = (v * outW + u) * 4;
      out[dstIdx] = r;
      out[dstIdx + 1] = g;
      out[dstIdx + 2] = b;
      out[dstIdx + 3] = 255;
    }
  }

  return { data: out, width: outW, height: outH };
}

/* ------------------------------------------------------------------ */
/* Automatic fine rotation / deskew for tilted document photos         */
/* ------------------------------------------------------------------ */

export interface SkewEstimate {
  /** Clockwise/counter-clockwise rotation needed (deg in [-15, 15]) to level text lines. */
  angleDeg: number;
  /** Relative improvement in horizontal line alignment at `angleDeg` over 0 deg. */
  confidence: number;
}

/**
 * Estimate slight page skew angle (in [-15, 15] degrees) using horizontal
 * projection profile energy of dark text/rule pixels. Useful when a camera
 * photo crops tightly without visible outer desk borders for 4-corner warp.
 */
export function estimateDocumentSkewAngle(image: PixelImage): SkewEstimate {
  assertValidImage(image);
  const w0 = image.width;
  const h0 = image.height;
  if (Math.min(w0, h0) < 32) {
    return { angleDeg: 0, confidence: 0 };
  }

  const maxWork = 220;
  const scale = Math.min(1, maxWork / Math.max(w0, h0));
  const w = Math.max(24, Math.round(w0 * scale));
  const h = Math.max(24, Math.round(h0 * scale));
  const lum = new Float32Array(w * h);
  const src = image.data;

  for (let y = 0; y < h; y++) {
    const sy = Math.min(h0 - 1, Math.floor((y + 0.5) / scale));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(w0 - 1, Math.floor((x + 0.5) / scale));
      const i = (sy * w0 + sx) * 4;
      lum[y * w + x] = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
    }
  }

  // Extract candidate ink pixels from local contrast inside the central 80% region.
  const xs: number[] = [];
  const ys: number[] = [];
  const ws: number[] = [];
  const marginX = Math.max(2, Math.floor(w * 0.08));
  const marginY = Math.max(2, Math.floor(h * 0.08));
  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;

  for (let y = marginY; y < h - marginY; y++) {
    for (let x = marginX; x < w - marginX; x++) {
      const p = y * w + x;
      const localAvg =
        (lum[(y - 2) * w + x] + lum[(y + 2) * w + x] + lum[y * w + x - 2] + lum[y * w + x + 2]) * 0.25;
      const drop = localAvg - lum[p];
      if (drop >= 14) {
        xs.push(x - cx);
        ys.push(y - cy);
        ws.push(Math.min(80, drop));
      }
    }
  }

  if (xs.length < 24) {
    return { angleDeg: 0, confidence: 0 };
  }

  const binsLen = h + 64;
  const binCenter = Math.floor(binsLen * 0.5);
  const bins = new Float32Array(binsLen);

  const scoreAngle = (deg: number): number => {
    bins.fill(0);
    const rad = (deg * Math.PI) / 180;
    const sinA = Math.sin(rad);
    const cosA = Math.cos(rad);
    for (let i = 0; i < xs.length; i++) {
      const ry = Math.round(xs[i] * sinA + ys[i] * cosA + binCenter);
      if (ry >= 0 && ry < binsLen) {
        bins[ry] += ws[i];
      }
    }
    let energy = 0;
    for (let r = 1; r < binsLen; r++) {
      const diff = bins[r] - bins[r - 1];
      energy += diff * diff;
    }
    return energy;
  };

  const zeroScore = scoreAngle(0);
  let bestAngle = 0;
  let bestScore = zeroScore;

  // Coarse 1.0 deg scan over [-15, +15].
  for (let deg = -15; deg <= 15; deg += 1) {
    const sc = deg === 0 ? zeroScore : scoreAngle(deg);
    if (sc > bestScore) {
      bestScore = sc;
      bestAngle = deg;
    }
  }

  // Fine 0.25 deg refinement around coarse peak.
  const lo = Math.max(-15, bestAngle - 1);
  const hi = Math.min(15, bestAngle + 1);
  for (let deg = lo; deg <= hi + 1e-6; deg += 0.25) {
    const rounded = Math.round(deg * 100) / 100;
    const sc = scoreAngle(rounded);
    if (sc > bestScore) {
      bestScore = sc;
      bestAngle = rounded;
    }
  }

  const confidence = bestScore > 0 ? clamp((bestScore - zeroScore) / bestScore, 0, 1) : 0;
  if (Math.abs(bestAngle) < 0.7 || confidence < 0.08) {
    return { angleDeg: 0, confidence: 0 };
  }
  return { angleDeg: bestAngle, confidence };
}

/**
 * Rotate `image` by `angleDeg` around its center with bicubic interpolation,
 * filling exposed edge triangles with the median border paper color.
 */
export function deskewImage(image: PixelImage, angleDeg: number): PixelImage {
  assertValidImage(image);
  if (Math.abs(angleDeg) < 0.35 || Math.min(image.width, image.height) < 16) {
    return {
      data: new Uint8ClampedArray(image.data),
      width: image.width,
      height: image.height,
    };
  }

  const w = image.width;
  const h = image.height;
  const src = image.data;

  // Sample border perimeter to avoid black corner wedges after rotation.
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  const stepX = Math.max(1, Math.floor(w / 32));
  const stepY = Math.max(1, Math.floor(h / 32));
  for (let x = 0; x < w; x += stepX) {
    for (const y of [0, h - 1]) {
      const i = (y * w + x) * 4;
      sumR += src[i];
      sumG += src[i + 1];
      sumB += src[i + 2];
      count++;
    }
  }
  for (let y = 0; y < h; y += stepY) {
    for (const x of [0, w - 1]) {
      const i = (y * w + x) * 4;
      sumR += src[i];
      sumG += src[i + 1];
      sumB += src[i + 2];
      count++;
    }
  }
  const fillR = count > 0 ? Math.round(sumR / count) : 255;
  const fillG = count > 0 ? Math.round(sumG / count) : 255;
  const fillB = count > 0 ? Math.round(sumB / count) : 255;

  const rad = (-angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;

  const out = new Uint8ClampedArray(src.length);
  for (let y = 0; y < h; y++) {
    const dy = y - cy;
    for (let x = 0; x < w; x++) {
      const dx = x - cx;
      const sx = dx * cosA - dy * sinA + cx;
      const sy = dx * sinA + dy * cosA + cy;
      const dst = (y * w + x) * 4;
      if (sx < 0 || sx > w - 1 || sy < 0 || sy > h - 1) {
        out[dst] = fillR;
        out[dst + 1] = fillG;
        out[dst + 2] = fillB;
        out[dst + 3] = 255;
      } else {
        const [r, g, b] = sampleBicubicRGBA(src, w, h, sx, sy);
        out[dst] = r;
        out[dst + 1] = g;
        out[dst + 2] = b;
        out[dst + 3] = 255;
      }
    }
  }
  return { data: out, width: w, height: h };
}
