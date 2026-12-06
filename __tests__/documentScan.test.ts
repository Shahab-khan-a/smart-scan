/**
 * Tests for pure TypeScript document detection & perspective warp
 * (src/services/documentScan.ts).
 */

import {
  deskewImage,
  detectDocumentCorners,
  estimateDocumentSkewAngle,
  orderQuadCorners,
  warpPerspective,
} from '../src/services/documentScan';
import type { PixelImage } from '../src/services/enhance';

function pointInConvexQuad(
  px: number,
  py: number,
  pts: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }],
): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
    if (cross === 0) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

describe('documentScan', () => {
  it('orders arbitrary 4 corners into TL, TR, BR, BL', () => {
    const ordered = orderQuadCorners([
      { x: 200, y: 300 },
      { x: 20, y: 30 },
      { x: 30, y: 280 },
      { x: 190, y: 40 },
    ]);
    expect(ordered.topLeft).toEqual({ x: 20, y: 30 });
    expect(ordered.topRight).toEqual({ x: 190, y: 40 });
    expect(ordered.bottomRight).toEqual({ x: 200, y: 300 });
    expect(ordered.bottomLeft).toEqual({ x: 30, y: 280 });
  });

  it('detects a tilted shadowed paper on a wooden desk and warps out background', () => {
    const width = 200;
    const height = 240;
    const data = new Uint8ClampedArray(width * height * 4);
    const poly: [
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
    ] = [
      { x: 30, y: 40 },
      { x: 165, y: 25 },
      { x: 185, y: 205 },
      { x: 25, y: 215 },
    ];

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (pointInConvexQuad(x, y, poly)) {
          // Half lit paper, half shadowed paper + dark text bars inside.
          const inShadow = x + y > 220;
          const isText = y > 70 && y < 170 && y % 16 < 3 && x > 55 && x < 145;
          const v = isText ? 40 : inShadow ? 130 : 230;
          data[i] = v;
          data[i + 1] = v;
          data[i + 2] = inShadow && !isText ? v + 6 : v;
        } else {
          // Warm brown wood desk background.
          data[i] = 140;
          data[i + 1] = 88;
          data[i + 2] = 48;
        }
        data[i + 3] = 255;
      }
    }

    const img: PixelImage = { data, width, height };
    const detected = detectDocumentCorners(img);
    expect(detected).not.toBeNull();
    expect(detected!.confidence).toBeGreaterThan(0.5);

    const warped = warpPerspective(img, detected!.quad, 800);
    expect(warped.width).toBeGreaterThan(100);
    expect(warped.height).toBeGreaterThan(130);

    // Every corner of the warped document should be paper, not brown wood desk (R - B > 40).
    const sampleCorner = (cx: number, cy: number) => {
      const idx = (cy * warped.width + cx) * 4;
      const r = warped.data[idx];
      const b = warped.data[idx + 2];
      return r - b;
    };
    expect(sampleCorner(5, 5)).toBeLessThan(25);
    expect(sampleCorner(warped.width - 6, 5)).toBeLessThan(25);
    expect(sampleCorner(5, warped.height - 6)).toBeLessThan(25);
    expect(sampleCorner(warped.width - 6, warped.height - 6)).toBeLessThan(25);
  });

  it('returns null on a flat uniform image with no document boundary', () => {
    const data = new Uint8ClampedArray(64 * 64 * 4).fill(180);
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
    expect(detectDocumentCorners({ data, width: 64, height: 64 })).toBeNull();
  });

  it('handles a document with one edge touching/clipped at the frame border', () => {
    const width = 180;
    const height = 220;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        // Paper touches bottom border (y >= 20) and is angled on left/top/right.
        const inPaper = x >= 22 && x <= 160 && y >= 25;
        if (inPaper) {
          data[i] = 225;
          data[i + 1] = 225;
          data[i + 2] = 225;
        } else {
          data[i] = 120;
          data[i + 1] = 75;
          data[i + 2] = 45;
        }
        data[i + 3] = 255;
      }
    }
    const img: PixelImage = { data, width, height };
    const detected = detectDocumentCorners(img);
    expect(detected).not.toBeNull();
    const warped = warpPerspective(img, detected!.quad, 800);
    expect(warped.width).toBeGreaterThan(100);
    expect(warped.height).toBeGreaterThan(140);
  });

  it('estimates skew angle and levels a rotated text document via deskewImage', () => {
    const width = 160;
    const height = 160;
    const data = new Uint8ClampedArray(width * height * 4);
    const tiltRad = (6 * Math.PI) / 180;
    const cosT = Math.cos(tiltRad);
    const sinT = Math.sin(tiltRad);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        // Map (x, y) back into document coordinates rotated +6 deg.
        const u = (x - 80) * cosT + (y - 80) * sinT + 80;
        const v = -(x - 80) * sinT + (y - 80) * cosT + 80;
        const isLine = u >= 24 && u <= 136 && v >= 24 && v <= 136 && Math.round(v) % 16 === 0;
        const val = isLine ? 30 : 235;
        const i = (y * width + x) * 4;
        data[i] = val;
        data[i + 1] = val;
        data[i + 2] = val;
        data[i + 3] = 255;
      }
    }

    const skewed: PixelImage = { data, width, height };
    const est = estimateDocumentSkewAngle(skewed);
    expect(Math.abs(est.angleDeg)).toBeGreaterThan(3.5);
    expect(est.confidence).toBeGreaterThan(0.15);

    const leveled = deskewImage(skewed, est.angleDeg);
    // Measure row projection variance before vs after leveling: horizontal lines align tightly after deskew.
    const rowDarkEnergy = (img: PixelImage) => {
      let e = 0;
      let prev = 0;
      for (let y = 20; y < img.height - 20; y++) {
        let darkCount = 0;
        for (let x = 20; x < img.width - 20; x++) {
          if (img.data[(y * img.width + x) * 4] < 140) darkCount++;
        }
        if (y > 20) e += (darkCount - prev) * (darkCount - prev);
        prev = darkCount;
      }
      return e;
    };
    expect(rowDarkEnergy(leveled)).toBeGreaterThan(rowDarkEnergy(skewed) * 2);
  });
});
