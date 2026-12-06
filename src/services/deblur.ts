/**
 * Clean Scan — pure TypeScript on-device text deblurring & super-resolution.
 *
 * Implements:
 *   1. 2D Radix-2 FFT Wiener deconvolution on overlapping 128x128 tiles with
 *      mirror boundary reflection and a local min/max ringing clamp so soft,
 *      out-of-focus text and table borders sharpen without haloing or speckle.
 *   2. Catmull-Rom bicubic super-resolution upscaling (`upscaleBicubic2x`) for
 *      low-resolution cropped documents, paired with Wiener text restoration.
 */

import { assertValidImage, clamp, type PixelImage } from './enhance';

/* ------------------------------------------------------------------ */
/* 1D & 2D Radix-2 Cooley-Tukey FFT                                    */
/* ------------------------------------------------------------------ */

function fft1d(re: Float64Array, im: Float64Array, invert: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((2 * Math.PI) / len) * (invert ? 1 : -1);
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;

        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;

        const nextRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextRe;
      }
    }
  }

  if (invert) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

function fft2d(re: Float64Array, im: Float64Array, size: number, invert: boolean): void {
  const rowRe = new Float64Array(size);
  const rowIm = new Float64Array(size);
  for (let y = 0; y < size; y++) {
    const off = y * size;
    for (let x = 0; x < size; x++) {
      rowRe[x] = re[off + x];
      rowIm[x] = im[off + x];
    }
    fft1d(rowRe, rowIm, invert);
    for (let x = 0; x < size; x++) {
      re[off + x] = rowRe[x];
      im[off + x] = rowIm[x];
    }
  }

  const colRe = new Float64Array(size);
  const colIm = new Float64Array(size);
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const idx = y * size + x;
      colRe[y] = re[idx];
      colIm[y] = im[idx];
    }
    fft1d(colRe, colIm, invert);
    for (let y = 0; y < size; y++) {
      const idx = y * size + x;
      re[idx] = colRe[y];
      im[idx] = colIm[y];
    }
  }
}

/* ------------------------------------------------------------------ */
/* Wiener Deconvolution on luminance with ringing suppression          */
/* ------------------------------------------------------------------ */

const TILE_SIZE = 128;
const TILE_PAD = 16;
const TILE_STEP = TILE_SIZE - TILE_PAD * 2; // 96px valid core per tile

function mirrorCoord(i: number, n: number): number {
  if (n <= 1) return 0;
  let k = i;
  while (k < 0 || k >= n) {
    if (k < 0) k = -k;
    if (k >= n) k = 2 * n - 2 - k;
  }
  return k;
}

function buildGaussianPsfSpectrum(
  size: number,
  sigmaX: number,
  sigmaY: number = sigmaX,
): { hRe: Float64Array; hIm: Float64Array } {
  const hRe = new Float64Array(size * size);
  const hIm = new Float64Array(size * size);
  const radiusX = Math.min(8, Math.ceil(sigmaX * 3));
  const radiusY = Math.min(8, Math.ceil(sigmaY * 3));
  const twoSx2 = 2 * sigmaX * sigmaX;
  const twoSy2 = 2 * sigmaY * sigmaY;
  let sum = 0;

  for (let dy = -radiusY; dy <= radiusY; dy++) {
    const wy = (dy + size) % size;
    for (let dx = -radiusX; dx <= radiusX; dx++) {
      const wx = (dx + size) % size;
      const val = Math.exp(-(dx * dx) / twoSx2 - (dy * dy) / twoSy2);
      hRe[wy * size + wx] = val;
      sum += val;
    }
  }
  if (sum > 0) {
    for (let i = 0; i < hRe.length; i++) hRe[i] /= sum;
  }
  fft2d(hRe, hIm, size, false);
  return { hRe, hIm };
}

export type BlurKind = 'sharp' | 'optical' | 'motion' | 'low-res';

export interface BlurAnalysis {
  /** 0 = razor sharp, 1 = heavily blurred. */
  blurScore: number;
  /** Estimated flat-region noise std-dev (0..50+). */
  noiseLevel: number;
  /** True when genuine optical/motion softness is detected without excessive noise. */
  isBlurry: boolean;
  /** Classified blur cause. */
  blurType: BlurKind;
  /** Dominant blur axis angle in degrees (0 = horizontal, 90 = vertical) for motion blur. */
  motionAngleDeg: number;
  /** Directional anisotropy ratio in [0, 1]. */
  directionalRatio: number;
}

/**
 * Measure edge transition sharpness, directional blur anisotropy, low-res
 * risk, and flat-region noise on luminance.
 */
export function estimateDocumentBlur(image: PixelImage): BlurAnalysis {
  assertValidImage(image);
  const w = image.width;
  const h = image.height;
  if (w < 8 || h < 8) {
    return {
      blurScore: 0,
      noiseLevel: 0,
      isBlurry: false,
      blurType: 'sharp',
      motionAngleDeg: 0,
      directionalRatio: 0,
    };
  }
  const n = w * h;
  const lum = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    lum[p] = 0.299 * image.data[i] + 0.587 * image.data[i + 1] + 0.114 * image.data[i + 2];
  }

  let edgeCount = 0;
  let steepRatioSum = 0;
  let steepXSum = 0;
  let steepXCount = 0;
  let steepYSum = 0;
  let steepYCount = 0;
  let flatCount = 0;
  let flatLapSum = 0;

  const step = Math.max(1, Math.floor(Math.min(w, h) / 400));
  for (let y = 3; y < h - 3; y += step) {
    const row = y * w;
    for (let x = 3; x < w - 3; x += step) {
      const p = row + x;
      const gx1 = Math.abs(lum[p + 1] - lum[p - 1]) * 0.5;
      const gy1 = Math.abs(lum[p + w] - lum[p - w]) * 0.5;
      const g1 = Math.max(gx1, gy1);

      const gx3 = Math.abs(lum[p + 3] - lum[p - 3]) * 0.5;
      const gy3 = Math.abs(lum[p + 3 * w] - lum[p - 3 * w]) * 0.5;
      const g3 = Math.max(gx3, gy3);

      if (g1 >= 14 && g3 >= 24) {
        edgeCount++;
        steepRatioSum += Math.min(1, g1 / g3);
        if (gx1 >= 14 && gx3 >= 24) {
          steepXSum += Math.min(1, gx1 / gx3);
          steepXCount++;
        }
        if (gy1 >= 14 && gy3 >= 24) {
          steepYSum += Math.min(1, gy1 / gy3);
          steepYCount++;
        }
      } else if (g3 < 8) {
        const lap = Math.abs(4 * lum[p] - lum[p - 1] - lum[p + 1] - lum[p - w] - lum[p + w]);
        flatLapSum += lap;
        flatCount++;
      }
    }
  }

  const avgSteepness = edgeCount > 10 ? steepRatioSum / edgeCount : 1;
  const blurScore = clamp((0.72 - avgSteepness) / 0.45, 0, 1);
  const noiseLevel = flatCount > 20 ? (flatLapSum / flatCount) * 0.45 : 0;

  const avgSteepX = steepXCount > 5 ? steepXSum / steepXCount : avgSteepness;
  const avgSteepY = steepYCount > 5 ? steepYSum / steepYCount : avgSteepness;
  const directionalRatio = clamp(Math.abs(avgSteepX - avgSteepY) / Math.max(0.15, avgSteepness), 0, 1);
  const motionAngleDeg = avgSteepX < avgSteepY ? 0 : 90;

  const isLowRes = Math.max(w, h) < 700;
  const isBlurry = edgeCount > 10 && blurScore >= 0.24 && noiseLevel < 15;

  let blurType: BlurKind = 'sharp';
  if (isBlurry) {
    if (directionalRatio >= 0.25) blurType = 'motion';
    else if (isLowRes) blurType = 'low-res';
    else blurType = 'optical';
  }

  return {
    blurScore,
    noiseLevel,
    isBlurry,
    blurType,
    motionAngleDeg,
    directionalRatio,
  };
}

/**
 * Apply 2D FFT Wiener deconvolution to a single-channel luminance buffer,
 * followed by a tight local min/max ringing clamp so edges sharpen cleanly
 * without overshoot halos or background speckle.
 */
export function wienerDeblurGray(
  lum: Float32Array,
  width: number,
  height: number,
  sigmaX = 0.85,
  nsr = 0.085,
  sigmaY: number = sigmaX,
): Float32Array {
  if (width < 4 || height < 4 || (sigmaX <= 0.1 && sigmaY <= 0.1)) {
    return Float32Array.from(lum);
  }

  const { hRe, hIm } = buildGaussianPsfSpectrum(TILE_SIZE, sigmaX, sigmaY);
  // Precompute Wiener filter G = H* / (|H|^2 + K)
  const gRe = new Float64Array(TILE_SIZE * TILE_SIZE);
  const gIm = new Float64Array(TILE_SIZE * TILE_SIZE);
  for (let i = 0; i < gRe.length; i++) {
    const hr = hRe[i];
    const hi = hIm[i];
    const denom = hr * hr + hi * hi + nsr;
    gRe[i] = hr / denom;
    gIm[i] = -hi / denom;
  }

  const out = new Float32Array(lum.length);
  const tileRe = new Float64Array(TILE_SIZE * TILE_SIZE);
  const tileIm = new Float64Array(TILE_SIZE * TILE_SIZE);

  for (let ty = 0; ty < height; ty += TILE_STEP) {
    for (let tx = 0; tx < width; tx += TILE_STEP) {
      const originX = tx - TILE_PAD;
      const originY = ty - TILE_PAD;

      for (let y = 0; y < TILE_SIZE; y++) {
        const sy = mirrorCoord(originY + y, height);
        const rowOff = y * TILE_SIZE;
        for (let x = 0; x < TILE_SIZE; x++) {
          const sx = mirrorCoord(originX + x, width);
          tileRe[rowOff + x] = lum[sy * width + sx];
          tileIm[rowOff + x] = 0;
        }
      }

      fft2d(tileRe, tileIm, TILE_SIZE, false);
      for (let i = 0; i < tileRe.length; i++) {
        const ar = tileRe[i];
        const ai = tileIm[i];
        const br = gRe[i];
        const bi = gIm[i];
        tileRe[i] = ar * br - ai * bi;
        tileIm[i] = ar * bi + ai * br;
      }
      fft2d(tileRe, tileIm, TILE_SIZE, true);

      const copyH = Math.min(TILE_STEP, height - ty);
      const copyW = Math.min(TILE_STEP, width - tx);
      for (let y = 0; y < copyH; y++) {
        const dy = ty + y;
        const srcRow = (y + TILE_PAD) * TILE_SIZE;
        for (let x = 0; x < copyW; x++) {
          const dx = tx + x;
          out[dy * width + dx] = tileRe[srcRow + x + TILE_PAD];
        }
      }
    }
  }

  // Ringing-suppression clamp: keep restored luminance within a tight margin
  // of its local 3x3 input bounds so flat areas never develop waves/speckles.
  const clamped = new Float32Array(lum.length);
  for (let y = 0; y < height; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(width - 1, x + 1);
      let minL = 255;
      let maxL = 0;
      for (let yy = ym; yy <= yp; yy++) {
        for (let xx = xm; xx <= xp; xx++) {
          const v = lum[yy * width + xx];
          if (v < minL) minL = v;
          if (v > maxL) maxL = v;
        }
      }
      const spread = maxL - minL;
      // Tight overshoot clamp to prevent halos and ringing around text strokes.
      const margin = Math.min(12, spread * 0.14);
      const idx = y * width + x;
      clamped[idx] = clamp(out[idx], Math.max(0, minL - margin), Math.min(255, maxL + margin));
    }
  }

  return clamped;
}

/**
 * Apply conservative Wiener deconvolution to an RGBA PixelImage (luminance
 * channel only, preserving color ratios). When `onlyIfBlurry` is true, skips
 * deconvolution automatically if the document is already sharp or noisy.
 */
export function wienerDeblurImage(
  image: PixelImage,
  strength: number,
  onlyIfBlurry = false,
): PixelImage {
  assertValidImage(image);
  const s = clamp(strength, 0, 100) / 100;
  if (s === 0 || image.width < 8 || image.height < 8) {
    return {
      data: new Uint8ClampedArray(image.data),
      width: image.width,
      height: image.height,
    };
  }
  let blurAnalysis: BlurAnalysis | null = null;
  if (onlyIfBlurry) {
    blurAnalysis = estimateDocumentBlur(image);
    if (!blurAnalysis.isBlurry) {
      return {
        data: new Uint8ClampedArray(image.data),
        width: image.width,
        height: image.height,
      };
    }
  }

  const n = image.width * image.height;
  const lum = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    lum[p] = 0.299 * image.data[i] + 0.587 * image.data[i + 1] + 0.114 * image.data[i + 2];
  }

  const baseSigma = 0.65 + s * 0.35; // Conservative 0.65..1.00px PSF
  let sigmaX = baseSigma;
  let sigmaY = baseSigma;
  if (blurAnalysis?.blurType === 'motion') {
    if (blurAnalysis.motionAngleDeg === 0) sigmaX = baseSigma * 1.25;
    else sigmaY = baseSigma * 1.25;
  }
  const nsr = Math.max(0.075, 0.12 - s * 0.045); // Strong noise regularization
  const restoredLum = wienerDeblurGray(lum, image.width, image.height, sigmaX, nsr, sigmaY);

  const out = new Uint8ClampedArray(image.data.length);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const oldL = lum[p];
    const newL = oldL * (1 - s) + restoredLum[p] * s;
    const delta = newL - oldL;
    out[i] = clamp(Math.round(image.data[i] + delta), 0, 255);
    out[i + 1] = clamp(Math.round(image.data[i + 1] + delta), 0, 255);
    out[i + 2] = clamp(Math.round(image.data[i + 2] + delta), 0, 255);
    out[i + 3] = image.data[i + 3];
  }

  return { data: out, width: image.width, height: image.height };
}

/* ------------------------------------------------------------------ */
/* Catmull-Rom Bicubic Super-Resolution Upscaling                      */
/* ------------------------------------------------------------------ */

function cubicWeight(t: number): number {
  const a = -0.5;
  const x = Math.abs(t);
  if (x <= 1) return (a + 2) * x * x * x - (a + 3) * x * x + 1;
  if (x < 2) return a * x * x * x - 5 * a * x * x + 8 * a * x - 4 * a;
  return 0;
}

/**
 * Sample an RGBA PixelImage at floating-point `(sx, sy)` using Catmull-Rom
 * bicubic interpolation. Exported so perspective dewarping can also use it.
 */
export function sampleBicubicRGBA(
  src: Uint8ClampedArray,
  inW: number,
  inH: number,
  sx: number,
  sy: number,
): [number, number, number] {
  const ix = Math.floor(sx);
  const iy = Math.floor(sy);
  const fx = sx - ix;
  const fy = sy - iy;

  const wx0 = cubicWeight(fx + 1);
  const wx1 = cubicWeight(fx);
  const wx2 = cubicWeight(1 - fx);
  const wx3 = cubicWeight(2 - fx);
  const wx = [wx0, wx1, wx2, wx3];

  const wy0 = cubicWeight(fy + 1);
  const wy1 = cubicWeight(fy);
  const wy2 = cubicWeight(1 - fy);
  const wy3 = cubicWeight(2 - fy);
  const wy = [wy0, wy1, wy2, wy3];

  let r = 0;
  let g = 0;
  let b = 0;

  for (let m = 0; m < 4; m++) {
    const yy = clamp(iy - 1 + m, 0, inH - 1);
    const wY = wy[m];
    let rr = 0;
    let gg = 0;
    let bb = 0;
    for (let k = 0; k < 4; k++) {
      const xx = clamp(ix - 1 + k, 0, inW - 1);
      const wX = wx[k];
      const idx = (yy * inW + xx) * 4;
      rr += src[idx] * wX;
      gg += src[idx + 1] * wX;
      bb += src[idx + 2] * wX;
    }
    r += rr * wY;
    g += gg * wY;
    b += bb * wY;
  }

  return [
    clamp(Math.round(r), 0, 255),
    clamp(Math.round(g), 0, 255),
    clamp(Math.round(b), 0, 255),
  ];
}

/**
 * Lightweight super-resolution for low-resolution cropped documents:
 * upscales by up to 2x (capped at `maxDimension`) using Catmull-Rom bicubic
 * interpolation and restores character strokes via Wiener deconvolution.
 */
export function upscaleDocumentSuperRes(
  image: PixelImage,
  maxDimension = 1600,
): PixelImage {
  assertValidImage(image);
  const longest = Math.max(image.width, image.height);
  const highResMode = maxDimension > 1600;
  const skipThreshold = highResMode ? Math.round(maxDimension * 0.75) : 1100;
  if (longest >= skipThreshold || longest <= 0) {
    return {
      data: new Uint8ClampedArray(image.data),
      width: image.width,
      height: image.height,
    };
  }

  const targetCap = highResMode ? maxDimension : 1400;
  const targetLongest = Math.min(maxDimension, Math.max(longest, Math.min(targetCap, longest * 2)));
  const scale = targetLongest / longest;
  if (scale <= 1.05) {
    return {
      data: new Uint8ClampedArray(image.data),
      width: image.width,
      height: image.height,
    };
  }

  const outW = Math.max(2, Math.round(image.width * scale));
  const outH = Math.max(2, Math.round(image.height * scale));
  const out = new Uint8ClampedArray(outW * outH * 4);

  const scaleX = (image.width - 1) / Math.max(1, outW - 1);
  const scaleY = (image.height - 1) / Math.max(1, outH - 1);

  for (let y = 0; y < outH; y++) {
    const sy = y * scaleY;
    for (let x = 0; x < outW; x++) {
      const sx = x * scaleX;
      const [r, g, b] = sampleBicubicRGBA(image.data, image.width, image.height, sx, sy);
      const dstIdx = (y * outW + x) * 4;
      out[dstIdx] = r;
      out[dstIdx + 1] = g;
      out[dstIdx + 2] = b;
      out[dstIdx + 3] = 255;
    }
  }

  // Follow upscaling with light Wiener deblurring to crisp up upscaled edges.
  return wienerDeblurImage({ data: out, width: outW, height: outH }, 55);
}

/* ------------------------------------------------------------------ */
/* Conservative Richardson-Lucy Text Deconvolution                     */
/* ------------------------------------------------------------------ */

function convolveSeparable3x3(
  src: Float32Array,
  w: number,
  h: number,
  k0: number,
  k1: number,
): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < w - 1 ? x + 1 : w - 1;
      tmp[row + x] = src[row + xm] * k1 + src[row + x] * k0 + src[row + xp] * k1;
    }
  }
  for (let y = 0; y < h; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      out[y * w + x] = tmp[ym * w + x] * k1 + tmp[y * w + x] * k0 + tmp[yp * w + x] * k1;
    }
  }
  return out;
}

/**
 * Conservative Richardson-Lucy deconvolution (capped at 1-4 iterations) on
 * luminance, with local min/max ringing clamp so soft printed strokes recover
 * edge definition without double edges, black ringing, or amplified noise.
 */
export function richardsonLucyDeblurImage(
  image: PixelImage,
  strength: number,
  iterations = 3,
): PixelImage {
  assertValidImage(image);
  const s = clamp(strength, 0, 100) / 100;
  const iters = Math.max(1, Math.min(4, Math.round(iterations)));
  if (s === 0 || image.width < 8 || image.height < 8) {
    return {
      data: new Uint8ClampedArray(image.data),
      width: image.width,
      height: image.height,
    };
  }

  const w = image.width;
  const h = image.height;
  const n = w * h;
  const orig = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    orig[p] = Math.max(1, 0.299 * image.data[i] + 0.587 * image.data[i + 1] + 0.114 * image.data[i + 2]);
  }

  // Mild Gaussian-like 3x3 separable PSF [0.22, 0.56, 0.22].
  const k0 = 0.56;
  const k1 = 0.22;
  let est = Float32Array.from(orig);
  const ratio = new Float32Array(n);

  for (let it = 0; it < iters; it++) {
    const conv = convolveSeparable3x3(est, w, h, k0, k1);
    for (let p = 0; p < n; p++) {
      ratio[p] = orig[p] / Math.max(1, conv[p]);
    }
    const corr = convolveSeparable3x3(ratio, w, h, k0, k1);
    for (let p = 0; p < n; p++) {
      est[p] = clamp(est[p] * corr[p], 0, 255);
    }
  }

  // Tight ringing clamp + edge-aware blend.
  const out = new Uint8ClampedArray(image.data.length);
  for (let y = 0; y < h; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < w - 1 ? x + 1 : w - 1;
      let minL = 255;
      let maxL = 0;
      for (let yy = ym; yy <= yp; yy++) {
        for (let xx = xm; xx <= xp; xx++) {
          const v = orig[yy * w + xx];
          if (v < minL) minL = v;
          if (v > maxL) maxL = v;
        }
      }
      const p = y * w + x;
      const margin = Math.min(12, (maxL - minL) * 0.14);
      const clampedL = clamp(est[p], Math.max(0, minL - margin), Math.min(255, maxL + margin));
      const newL = orig[p] * (1 - s) + clampedL * s;
      const delta = newL - orig[p];
      const off = p * 4;
      out[off] = clamp(Math.round(image.data[off] + delta), 0, 255);
      out[off + 1] = clamp(Math.round(image.data[off + 1] + delta), 0, 255);
      out[off + 2] = clamp(Math.round(image.data[off + 2] + delta), 0, 255);
      out[off + 3] = image.data[off + 3];
    }
  }

  return { data: out, width: w, height: h };
}
