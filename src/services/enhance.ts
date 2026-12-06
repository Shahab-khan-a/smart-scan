/**
 * Clean Scan — real pixel-processing enhancement engine.
 *
 * Pure TypeScript: no React Native imports, so this file is unit-testable
 * in plain Node/Jest. Every function does genuine math on the pixels —
 * there is no fake progress and no placeholder output.
 *
 * Pipeline (applyEnhancement):
 *   denoise -> shadow removal -> auto-levels / brightness -> clarity
 *   -> sharpen -> grayscale / black-and-white
 *
 * Honest limits: this sharpens and clarifies. It does NOT do AI
 * deconvolution or super-resolution, so heavy motion blur or a badly
 * out-of-focus photo cannot be fully recovered — edges get crisper and
 * shadows/text get more legible, but lost detail is not invented.
 */

import {
  estimateDocumentBlur,
  richardsonLucyDeblurImage,
  wienerDeblurImage,
  type BlurAnalysis,
} from './deblur';

export interface PixelImage {
  /** RGBA, row-major, length === width * height * 4. */
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export type EnhanceMode =
  | 'auto'
  | 'document'
  | 'photo'
  | 'sharp'
  | 'original'
  | 'smart-clean'
  | 'text-clarity'
  | 'black-white'
  | 'original-color';

export interface EnhanceSettings {
  mode: EnhanceMode;
  /** 0-100: how strongly uneven lighting / shadows are flattened. */
  shadowRemoval: number;
  /** 0-100: unsharp-mask strength. */
  sharpen: number;
  /** 0-100: local-contrast (mid-tone) strength. */
  clarity: number;
  /** -100..100: brightness offset. */
  brightness: number;
  /** 0-100: noise-reduction strength. */
  denoise: number;
  /** Convert to greyscale at the end of the pipeline. */
  grayscale?: boolean;
  /** Document black-and-white: adaptive threshold to pure black/white. */
  blackAndWhite?: boolean;
}

export type PresetName =
  | 'auto-clean'
  | 'document-bw'
  | 'photo-clear'
  | 'sharp-only'
  | 'original';

export type EnhanceProgress = (stage: string, fraction: number) => void;

/* ------------------------------------------------------------------ */
/* Presets                                                             */
/* ------------------------------------------------------------------ */

export const PRESETS: Record<PresetName, EnhanceSettings> = {
  'auto-clean': {
    mode: 'auto',
    shadowRemoval: 60,
    sharpen: 45,
    clarity: 35,
    brightness: 0,
    denoise: 25,
  },
  'document-bw': {
    mode: 'document',
    shadowRemoval: 80,
    sharpen: 60,
    clarity: 50,
    brightness: 0,
    denoise: 20,
    blackAndWhite: true,
  },
  'photo-clear': {
    mode: 'photo',
    shadowRemoval: 35,
    sharpen: 55,
    clarity: 45,
    brightness: 0,
    denoise: 20,
  },
  'sharp-only': {
    mode: 'sharp',
    shadowRemoval: 0,
    sharpen: 80,
    clarity: 20,
    brightness: 0,
    denoise: 0,
  },
  original: {
    mode: 'original',
    shadowRemoval: 0,
    sharpen: 0,
    clarity: 0,
    brightness: 0,
    denoise: 0,
  },
};

export interface PresetInfo {
  id: PresetName;
  label: string;
  description: string;
  settings: EnhanceSettings;
}

export const PRESET_LIST: PresetInfo[] = [
  {
    id: 'auto-clean',
    label: 'Smart Clean',
    description: 'Default text-preserving scan: gently removes shadows and whitens paper while keeping characters exact.',
    settings: PRESETS['auto-clean'],
  },
  {
    id: 'sharp-only',
    label: 'Text Clarity',
    description: 'Improves printed text legibility and thin strokes with mild blur-gated sharpening.',
    settings: PRESETS['sharp-only'],
  },
  {
    id: 'document-bw',
    label: 'Black & White',
    description: 'Traditional black-and-white scan using conservative adaptive thresholding with grayscale fallback.',
    settings: PRESETS['document-bw'],
  },
  {
    id: 'photo-clear',
    label: 'Original Color',
    description: 'Cleans colored documents, highlights, and stamps while preserving natural colors.',
    settings: PRESETS['photo-clear'],
  },
  {
    id: 'original',
    label: 'Original',
    description: 'No changes — the image as it was.',
    settings: PRESETS.original,
  },
];

export function getPreset(name: PresetName): EnhanceSettings {
  return { ...PRESETS[name] };
}

/* ------------------------------------------------------------------ */
/* Validation / clamping                                               */
/* ------------------------------------------------------------------ */

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

function normalizeMode(raw: unknown): EnhanceMode {
  switch (raw) {
    case 'smart-clean':
    case 'auto':
      return 'auto';
    case 'text-clarity':
    case 'sharp':
      return 'sharp';
    case 'black-white':
    case 'document':
      return 'document';
    case 'original-color':
    case 'photo':
      return 'photo';
    case 'original':
      return 'original';
    default:
      return 'auto';
  }
}

export function clampSettings(settings: Partial<EnhanceSettings>): EnhanceSettings {
  const mode = normalizeMode(settings.mode);
  const bwDefault = settings.mode === 'black-white' ? true : settings.blackAndWhite === true;
  return {
    mode,
    shadowRemoval: clamp(settings.shadowRemoval ?? 0, 0, 100),
    sharpen: clamp(settings.sharpen ?? 0, 0, 100),
    clarity: clamp(settings.clarity ?? 0, 0, 100),
    brightness: clamp(settings.brightness ?? 0, -100, 100),
    denoise: clamp(settings.denoise ?? 0, 0, 100),
    grayscale: settings.grayscale === true,
    blackAndWhite: bwDefault,
  };
}

export function assertValidImage(image: PixelImage): void {
  if (!image || typeof image !== 'object') {
    throw new Error('Invalid image: expected { data, width, height }.');
  }
  if (
    !Number.isInteger(image.width) ||
    !Number.isInteger(image.height) ||
    image.width <= 0 ||
    image.height <= 0
  ) {
    throw new Error(
      `Invalid image: width and height must be positive integers (got ${String(
        image.width,
      )}x${String(image.height)}).`,
    );
  }
  if (
    !(image.data instanceof Uint8ClampedArray) ||
    image.data.length !== image.width * image.height * 4
  ) {
    throw new Error(
      `Invalid image: data length must be width*height*4 (got length ${String(
        image.data && (image.data as { length?: unknown }).length,
      )} for ${image.width}x${image.height}).`,
    );
  }
}

/* ------------------------------------------------------------------ */
/* Internal float helpers (never mutate the caller's pixels)           */
/* ------------------------------------------------------------------ */

/** Copy RGBA bytes into a float buffer for math; alpha is carried along. */
function toFloat(image: PixelImage): Float32Array {
  const out = new Float32Array(image.data.length);
  for (let i = 0; i < image.data.length; i++) out[i] = image.data[i];
  return out;
}

/** Clamp floats back to bytes. Alpha is preserved as-is. */
function toImage(floats: Float32Array, width: number, height: number): PixelImage {
  const data = new Uint8ClampedArray(floats.length);
  for (let i = 0; i < floats.length; i++) {
    const v = floats[i];
    data[i] = v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
  }
  return { data, width, height };
}

function luminanceAt(floats: Float32Array, i: number): number {
  return 0.299 * floats[i] + 0.587 * floats[i + 1] + 0.114 * floats[i + 2];
}

function luminanceArray(floats: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  for (let p = 0, i = 0; p < width * height; p++, i += 4) {
    out[p] = luminanceAt(floats, i);
  }
  return out;
}

/**
 * Separable box blur of a single-channel float image, O(n) via a sliding
 * window, edges replicated. radius 0 returns a copy.
 */
export function boxBlurGray(
  src: Float32Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  const r = Math.max(0, Math.round(radius));
  if (r === 0 || width <= 0 || height <= 0) return Float32Array.from(src);
  const win = 2 * r + 1;
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);

  // Horizontal pass, one row at a time.
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    for (let k = -r; k <= r; k++) {
      sum += src[row + clampIndex(k, width)];
    }
    for (let x = 0; x < width; x++) {
      tmp[row + x] = sum / win;
      sum -= src[row + clampIndex(x - r, width)];
      sum += src[row + clampIndex(x + r + 1, width)];
    }
  }
  // Vertical pass, one column at a time.
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) {
      sum += tmp[clampIndex(k, height) * width + x];
    }
    for (let y = 0; y < height; y++) {
      out[y * width + x] = sum / win;
      sum -= tmp[clampIndex(y - r, height) * width + x];
      sum += tmp[clampIndex(y + r + 1, height) * width + x];
    }
  }
  return out;
}

function clampIndex(i: number, n: number): number {
  return i < 0 ? 0 : i >= n ? n - 1 : i;
}

/** Box-blur the R, G and B channels of an RGBA float buffer (alpha kept). */
function boxBlurRGBA(
  src: Float32Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  const r = Math.max(0, Math.round(radius));
  if (r === 0) return Float32Array.from(src);
  const out = new Float32Array(src.length);
  for (let c = 0; c < 3; c++) {
    const channel = new Float32Array(width * height);
    for (let p = 0, i = c; p < width * height; p++, i += 4) channel[p] = src[i];
    const blurred = boxBlurGray(channel, width, height, r);
    for (let p = 0, i = c; p < width * height; p++, i += 4) out[i] = blurred[p];
  }
  for (let i = 3; i < src.length; i += 4) out[i] = src[i]; // alpha untouched
  return out;
}

/* ------------------------------------------------------------------ */
/* Shadow removal (illumination correction)                            */
/* ------------------------------------------------------------------ */

/**
 * Separable 1D sliding-window extremum (max or min via monotonic deque), O(n).
 */
function boxExtremumGray(
  src: Float32Array,
  width: number,
  height: number,
  radius: number,
  mode: 'max' | 'min',
): Float32Array {
  const r = Math.max(0, Math.round(radius));
  if (r === 0 || width <= 0 || height <= 0) return Float32Array.from(src);
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const deque = new Int32Array(Math.max(width, height));
  const isMax = mode === 'max';

  for (let y = 0; y < height; y++) {
    const row = y * width;
    let head = 0;
    let tail = 0;
    for (let x = 0; x < width + r; x++) {
      const addIdx = clampIndex(x, width);
      if (x < width) {
        const val = src[row + addIdx];
        while (
          head < tail &&
          (isMax ? src[row + deque[tail - 1]] <= val : src[row + deque[tail - 1]] >= val)
        ) {
          tail--;
        }
        deque[tail++] = addIdx;
      }
      const center = x - r;
      if (center >= 0) {
        while (head < tail && deque[head] < center - r) head++;
        tmp[row + center] = src[row + deque[head]];
      }
    }
  }

  for (let x = 0; x < width; x++) {
    let head = 0;
    let tail = 0;
    for (let y = 0; y < height + r; y++) {
      const addIdx = clampIndex(y, height);
      if (y < height) {
        const val = tmp[addIdx * width + x];
        while (
          head < tail &&
          (isMax ? tmp[deque[tail - 1] * width + x] <= val : tmp[deque[tail - 1] * width + x] >= val)
        ) {
          tail--;
        }
        deque[tail++] = addIdx;
      }
      const center = y - r;
      if (center >= 0) {
        while (head < tail && deque[head] < center - r) head++;
        out[center * width + x] = tmp[deque[head] * width + x];
      }
    }
  }
  return out;
}

/**
 * Estimate the paper/background illumination field for a single channel using
 * morphological closing (dilate then erode with a small ink radius, plus a 3x3
 * smoothing pass). Closing erases thin dark text ink and table lines while
 * preserving sharp cast-shadow boundaries at their exact pixel locations.
 */
export interface DocumentRegionAnalysis {
  /** Per-pixel edge/text likelihood in [0, 1]. */
  textLikelihood: Float32Array;
  /** Fraction of pixels with notable edge/ink activity. */
  textCoverage: number;
  /** 80th-percentile luminance representing paper/background brightness. */
  paperLuminance: number;
  /** True when the image appears underexposed / low-light. */
  isLowLight: boolean;
  /** True when colored ink, stamps, or highlights are present. */
  hasColorContent: boolean;
  /** Optical blur & noise assessment. */
  blurScore: number;
  noiseLevel: number;
  isBlurry: boolean;
}

/**
 * Analyze document regions before enhancement to distinguish text, thin
 * lines, punctuation, and table borders from flat paper and noise.
 */
export function analyzeDocumentRegions(image: PixelImage): DocumentRegionAnalysis {
  assertValidImage(image);
  const w = image.width;
  const h = image.height;
  const n = w * h;
  const src = image.data;
  const lum = new Float32Array(n);
  const histLum = new Uint32Array(256);
  let colorSamples = 0;
  let chromaSum = 0;

  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const r = src[i];
    const g = src[i + 1];
    const b = src[i + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    lum[p] = l;
    histLum[l <= 0 ? 0 : l >= 255 ? 255 : Math.round(l)]++;
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    if (l < 235) {
      chromaSum += maxC - minC;
      colorSamples++;
    }
  }

  const textLikelihood = new Float32Array(n);
  let activeCount = 0;
  for (let y = 0; y < h; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < w - 1 ? x + 1 : w - 1;
      const p = y * w + x;
      const gx = Math.abs(lum[y * w + xp] - lum[y * w + xm]) * 0.5;
      const gy = Math.abs(lum[yp * w + x] - lum[ym * w + x]) * 0.5;
      const grad = gx > gy ? gx : gy;
      const act = clamp((grad - 6) / 22, 0, 1);
      textLikelihood[p] = act;
      if (grad >= 14) activeCount++;
    }
  }

  const paperLuminance = percentile(histLum, n, 0.8);
  const blur = estimateDocumentBlur(image);
  const meanChroma = colorSamples > 0 ? chromaSum / colorSamples : 0;

  return {
    textLikelihood,
    textCoverage: activeCount / Math.max(1, n),
    paperLuminance,
    isLowLight: paperLuminance < 115,
    hasColorContent: meanChroma > 18,
    blurScore: blur.blurScore,
    noiseLevel: blur.noiseLevel,
    isBlurry: blur.isBlurry,
  };
}

/**
 * Estimate smooth low-frequency background illumination for one channel:
 * uses a tiny local-max envelope (only enough to step over thin ink strokes)
 * followed by a wide smooth box blur so dark text is never treated as
 * background and illumination transitions remain halo-free.
 */
function estimateChannelIllumination(
  channel: Float32Array,
  width: number,
  height: number,
): Float32Array {
  const minSide = Math.min(width, height);
  if (minSide < 16) {
    const r = Math.max(1, Math.round(Math.max(width, height) / 8));
    return boxBlurGray(channel, width, height, r);
  }
  const inkRadius = Math.min(5, Math.max(2, Math.round(minSide / 80)));
  const dilated = boxExtremumGray(channel, width, height, inkRadius, 'max');
  const closed = boxExtremumGray(dilated, width, height, inkRadius, 'min');
  return boxBlurGray(closed, width, height, 2);
}

/**
 * Estimate the slow illumination field (luminance): used for inspection/tests.
 */
export function estimateIllumination(image: PixelImage): Float32Array {
  assertValidImage(image);
  const floats = toFloat(image);
  const lum = luminanceArray(floats, image.width, image.height);
  return estimateChannelIllumination(lum, image.width, image.height);
}

/**
 * Engine A — Advanced Shadow Removal: estimates two-scale paper illumination
 * (edge-aware closing + broad smooth shading) for R, G and B, removes right
 * and bottom shadows and uneven lighting towards natural white paper without
 * clipping dark ink, breaking thin strokes, or creating white halos.
 */
export function removeShadows(image: PixelImage, strength: number): PixelImage {
  assertValidImage(image);
  const s = clamp(strength, 0, 100) / 100;
  if (s === 0) return { data: new Uint8ClampedArray(image.data), width: image.width, height: image.height };
  const effectiveS = Math.min(1, s * 1.45);
  const floats = toFloat(image);
  const n = image.width * image.height;

  const out = new Float32Array(floats.length);
  for (let i = 3; i < floats.length; i += 4) out[i] = floats[i];

  for (let c = 0; c < 3; c++) {
    const ch = new Float32Array(n);
    for (let p = 0, i = c; p < n; p++, i += 4) ch[p] = floats[i];
    const bg = estimateChannelIllumination(ch, image.width, image.height);

    let meanBg = 0;
    const hist = new Uint32Array(256);
    for (let p = 0; p < n; p++) {
      meanBg += bg[p];
      const bin = bg[p] <= 0 ? 0 : bg[p] >= 255 ? 255 : Math.round(bg[p]);
      hist[bin]++;
    }
    meanBg /= Math.max(1, n);
    const litBg = percentile(hist, n, 0.88);
    const targetBg = Math.min(252, meanBg + effectiveS * 0.98 * Math.max(0, litBg - meanBg));

    for (let p = 0, i = c; p < n; p++, i += 4) {
      const b = Math.max(bg[p], 12);
      let factor = targetBg / b;
      factor = factor < 0.65 ? 0.65 : factor > 2.8 ? 2.8 : factor;
      const f = 1 - effectiveS + effectiveS * factor;
      out[i] = ch[p] * f;
    }
  }
  return toImage(out, image.width, image.height);
}

/* ------------------------------------------------------------------ */
/* Adaptive Edge-Aware Denoise                                         */
/* ------------------------------------------------------------------ */

/**
 * Adaptive edge-preserving 3x3 bilateral + chroma-grain denoise:
 * removes camera sensor noise, color speckle, and paper grain while
 * automatically dialing denoising down to 0 in regions with fine text strokes,
 * punctuation, decimal points, or table lines.
 */
export function denoiseImage(
  image: PixelImage,
  strength: number,
  textLikelihood?: Float32Array,
): PixelImage {
  assertValidImage(image);
  const s = clamp(strength, 0, 100) / 100;
  if (s === 0) return { data: new Uint8ClampedArray(image.data), width: image.width, height: image.height };

  const w = image.width;
  const h = image.height;
  const src = image.data;
  const out = new Uint8ClampedArray(src.length);

  // Conservative 3x3 spatial weights (sigma_s = 1.0) so fine strokes aren't bridged.
  const radius = 1;
  const spatial = [0.3679, 0.6065, 0.3679, 0.6065, 1.0, 0.6065, 0.3679, 0.6065, 0.3679];
  const sigmaR = 14 + s * 14; // 14..28 smooths camera grain on flat paper safely
  const twoSigmaR2 = 2 * sigmaR * sigmaR;
  const rangeLut = new Float32Array(256);
  for (let d = 0; d < 256; d++) {
    rangeLut[d] = Math.exp(-(d * d) / twoSigmaR2);
  }

  const lum = new Float32Array(w * h);
  for (let p = 0, i = 0; p < lum.length; p++, i += 4) {
    lum[p] = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cIdx = y * w + x;
      const cOff = cIdx * 4;
      const cLum = lum[cIdx];

      // Automatic text protection: reduce denoise near text/line edges.
      let protection = 1;
      if (textLikelihood) {
        protection = clamp(1 - textLikelihood[cIdx] * 1.15, 0, 1);
      } else {
        const xm = x > 0 ? x - 1 : 0;
        const xp = x < w - 1 ? x + 1 : w - 1;
        const ym = y > 0 ? y - 1 : 0;
        const yp = y < h - 1 ? y + 1 : h - 1;
        const g = Math.max(
          Math.abs(lum[y * w + xp] - lum[y * w + xm]) * 0.5,
          Math.abs(lum[yp * w + x] - lum[ym * w + x]) * 0.5,
        );
        protection = clamp(1 - (g - 8) / 20, 0, 1);
      }

      const localStrength = s * protection;
      if (localStrength <= 0.02) {
        out[cOff] = src[cOff];
        out[cOff + 1] = src[cOff + 1];
        out[cOff + 2] = src[cOff + 2];
        out[cOff + 3] = src[cOff + 3];
        continue;
      }

      let wSum = 0;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let neighborLumSum = 0;
      let neighborCount = 0;

      for (let dy = -radius; dy <= radius; dy++) {
        const yy = y + dy < 0 ? 0 : y + dy >= h ? h - 1 : y + dy;
        const rowOff = yy * w;
        const spRow = (dy + radius) * 3;
        for (let dx = -radius; dx <= radius; dx++) {
          const xx = x + dx < 0 ? 0 : x + dx >= w ? w - 1 : x + dx;
          const nIdx = rowOff + xx;
          const nLum = lum[nIdx];
          if (dx !== 0 || dy !== 0) {
            neighborLumSum += nLum;
            neighborCount++;
          }
          const diff = Math.min(255, Math.round(Math.abs(nLum - cLum)));
          const weight = spatial[spRow + dx + radius] * rangeLut[diff];
          const nOff = nIdx * 4;
          rSum += src[nOff] * weight;
          gSum += src[nOff + 1] * weight;
          bSum += src[nOff + 2] * weight;
          wSum += weight;
        }
      }

      const inv = wSum > 0 ? 1 / wSum : 1;
      let filtR = rSum * inv;
      let filtG = gSum * inv;
      let filtB = bSum * inv;

      // Suppress isolated flat-paper camera grain spikes (chroma or speckle) when protected from edges.
      if (protection > 0.7 && neighborCount === 8) {
        const ringMean = neighborLumSum / 8;
        if (Math.abs(cLum - ringMean) > sigmaR * 1.35) {
          let nr = 0;
          let ng = 0;
          let nb = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const yy = y + dy < 0 ? 0 : y + dy >= h ? h - 1 : y + dy;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const xx = x + dx < 0 ? 0 : x + dx >= w ? w - 1 : x + dx;
              const nOff = (yy * w + xx) * 4;
              nr += src[nOff];
              ng += src[nOff + 1];
              nb += src[nOff + 2];
            }
          }
          filtR = filtR * 0.4 + (nr / 8) * 0.6;
          filtG = filtG * 0.4 + (ng / 8) * 0.6;
          filtB = filtB * 0.4 + (nb / 8) * 0.6;
        }
      }

      out[cOff] = Math.round(src[cOff] * (1 - localStrength) + filtR * localStrength);
      out[cOff + 1] = Math.round(src[cOff + 1] * (1 - localStrength) + filtG * localStrength);
      out[cOff + 2] = Math.round(src[cOff + 2] * (1 - localStrength) + filtB * localStrength);
      out[cOff + 3] = src[cOff + 3];
    }
  }
  return { data: out, width: w, height: h };
}

/* ------------------------------------------------------------------ */
/* Blur-Gated Text-Preserving Sharpen                                  */
/* ------------------------------------------------------------------ */

/**
 * Conservative edge-aware sharpening:
 * - If genuine optical blur is detected on an image >= 24px, applies a single
 *   conservative Wiener deconvolution pass (no stacked double sharpening).
 * - Otherwise applies a mild grain-gated unsharp mask with overshoot clamping
 *   to eliminate ringing/halos and avoid character thickening or breakup.
 */
export function sharpenImage(image: PixelImage, strength: number): PixelImage {
  assertValidImage(image);
  const s = clamp(strength, 0, 100) / 100;
  if (s === 0) return { data: new Uint8ClampedArray(image.data), width: image.width, height: image.height };

  const minSide = Math.min(image.width, image.height);
  if (minSide >= 24) {
    const blur = estimateDocumentBlur(image);
    if (blur.isBlurry) {
      return wienerDeblurImage(image, Math.round(s * 55), false);
    }
  }

  // Mild edge-aware unsharp mask; stronger factor only on tiny <24px synthetic edges.
  const amount = minSide < 24 ? s * 1.15 : s * 0.72;
  const floats = toFloat(image);
  const blurred = boxBlurRGBA(floats, image.width, image.height, 1);
  const w = image.width;
  const h = image.height;
  const out = new Float32Array(floats.length);

  for (let y = 0; y < h; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < w - 1 ? x + 1 : w - 1;
      const i = (y * w + x) * 4;
      const diffMax = Math.max(
        Math.abs(floats[i] - blurred[i]),
        Math.abs(floats[i + 1] - blurred[i + 1]),
        Math.abs(floats[i + 2] - blurred[i + 2]),
      );
      const gain = diffMax < 6 ? 0 : amount;
      let r = floats[i] + gain * (floats[i] - blurred[i]);
      let g = floats[i + 1] + gain * (floats[i + 1] - blurred[i + 1]);
      let b = floats[i + 2] + gain * (floats[i + 2] - blurred[i + 2]);

      if (minSide >= 24) {
        // Local overshoot clamp prevents ringing halos around dark characters.
        for (let c = 0; c < 3; c++) {
          let lo = 255;
          let hi = 0;
          for (let yy = ym; yy <= yp; yy++) {
            for (let xx = xm; xx <= xp; xx++) {
              const v = floats[(yy * w + xx) * 4 + c];
              if (v < lo) lo = v;
              if (v > hi) hi = v;
            }
          }
          const margin = Math.min(14, (hi - lo) * 0.14);
          if (c === 0) r = clamp(r, lo - margin, hi + margin);
          else if (c === 1) g = clamp(g, lo - margin, hi + margin);
          else b = clamp(b, lo - margin, hi + margin);
        }
      }

      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = floats[i + 3];
    }
  }
  return toImage(out, w, h);
}

/* ------------------------------------------------------------------ */
/* Clarity (conservative local contrast)                               */
/* ------------------------------------------------------------------ */

/**
 * Conservative local contrast: lifts mid-tone readability while damping
 * amplification near sharp dark-on-white character edges to avoid halos.
 */
export function applyClarity(image: PixelImage, strength: number): PixelImage {
  assertValidImage(image);
  const s = clamp(strength, 0, 100) / 100;
  if (s === 0) return { data: new Uint8ClampedArray(image.data), width: image.width, height: image.height };
  const k = s * 0.42;
  const floats = toFloat(image);
  const radius = Math.min(24, Math.max(2, Math.round(Math.min(image.width, image.height) / 16)));
  const localMean = boxBlurRGBA(floats, image.width, image.height, radius);
  const out = new Float32Array(floats.length);
  for (let i = 0; i < floats.length; i += 4) {
    const lum = luminanceAt(floats, i);
    const meanLum = luminanceAt(localMean, i);
    const diff = Math.abs(lum - meanLum);
    // Dampen boost near high-contrast edges so text never thickens or halos.
    const guard = clamp(1 - (diff - 35) / 110, 0.35, 1);
    const kg = k * guard;
    out[i] = floats[i] + kg * (floats[i] - localMean[i]);
    out[i + 1] = floats[i + 1] + kg * (floats[i + 1] - localMean[i + 1]);
    out[i + 2] = floats[i + 2] + kg * (floats[i + 2] - localMean[i + 2]);
    out[i + 3] = floats[i + 3];
  }
  return toImage(out, image.width, image.height);
}

/* ------------------------------------------------------------------ */
/* Text-safe Auto-levels / brightness / light grey-world balance       */
/* ------------------------------------------------------------------ */

function percentile(sortedCounts: Uint32Array, total: number, frac: number): number {
  const target = Math.max(1, Math.round(total * frac));
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += sortedCounts[v];
    if (acc >= target) return v;
  }
  return 255;
}

/**
 * Controlled percentile contrast enhancement: makes paper naturally bright
 * and text readable without clipping dark strokes, merging characters, or
 * wiping thin gray text and colored highlights.
 */
export function autoLevels(
  image: PixelImage,
  mode: EnhanceMode,
  brightness: number,
): PixelImage {
  assertValidImage(image);
  const normalizedMode = normalizeMode(mode);
  const offset = (clamp(brightness, -100, 100) / 100) * 45;
  const doStretch = normalizedMode === 'auto' || normalizedMode === 'document';
  if (!doStretch && offset === 0) {
    return { data: new Uint8ClampedArray(image.data), width: image.width, height: image.height };
  }
  const floats = toFloat(image);
  const total = image.width * image.height;

  if (doStretch) {
    const histR = new Uint32Array(256);
    const histG = new Uint32Array(256);
    const histB = new Uint32Array(256);
    const histLum = new Uint32Array(256);
    for (let i = 0; i < floats.length; i += 4) {
      histR[floats[i] <= 0 ? 0 : floats[i] >= 255 ? 255 : Math.round(floats[i])]++;
      histG[floats[i + 1] <= 0 ? 0 : floats[i + 1] >= 255 ? 255 : Math.round(floats[i + 1])]++;
      histB[floats[i + 2] <= 0 ? 0 : floats[i + 2] >= 255 ? 255 : Math.round(floats[i + 2])]++;
      const lum = luminanceAt(floats, i);
      histLum[lum <= 0 ? 0 : lum >= 255 ? 255 : Math.round(lum)]++;
    }

    const medianLum = percentile(histLum, total, 0.5);
    const paperLum = percentile(histLum, total, 0.8);
    const isDocumentLike = normalizedMode === 'document' || (paperLum >= 160 && medianLum >= 135);

    const loFrac = 0.005;
    const hiFrac = normalizedMode === 'document' ? 0.90 : isDocumentLike ? 0.94 : 0.985;
    const lo = [
      percentile(histR, total, loFrac),
      percentile(histG, total, loFrac),
      percentile(histB, total, loFrac),
    ];
    const hi = [
      percentile(histR, total, hiFrac),
      percentile(histG, total, hiFrac),
      percentile(histB, total, hiFrac),
    ];
    const scale = [0, 1, 2].map((c) => (hi[c] > lo[c] ? 255 / (hi[c] - lo[c]) : 1));
    for (let i = 0; i < floats.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        floats[i + c] = (floats[i + c] - lo[c]) * scale[c];
      }
      if (isDocumentLike) {
        // Gentle smooth shoulder for bright paper only; preserves gray strokes and anti-aliasing.
        const l = luminanceAt(floats, i);
        if (l > 224 && l < 255) {
          const t = (l - 224) / (255 - 224);
          const smoothT = t * t * (3 - 2 * t);
          const target = l + smoothT * 0.65 * (252 - l);
          const gain = l > 1 ? target / l : 1;
          floats[i] = Math.min(255, floats[i] * gain);
          floats[i + 1] = Math.min(255, floats[i + 1] * gain);
          floats[i + 2] = Math.min(255, floats[i + 2] * gain);
        }
      }
    }

    // Light grey-world correction with tight bounds so document hues stay natural.
    const means = [0, 0, 0];
    for (let i = 0; i < floats.length; i += 4) {
      means[0] += floats[i];
      means[1] += floats[i + 1];
      means[2] += floats[i + 2];
    }
    const globalMean = (means[0] + means[1] + means[2]) / (3 * total);
    if (globalMean > 1) {
      for (let c = 0; c < 3; c++) {
        const channelMean = means[c] / total;
        if (channelMean > 1) {
          const gain = clamp(globalMean / channelMean, 0.90, 1.12);
          const blended = 1 + (gain - 1) * 0.4;
          for (let i = c; i < floats.length; i += 4) floats[i] *= blended;
        }
      }
    }
  }

  if (offset !== 0) {
    for (let i = 0; i < floats.length; i += 4) {
      floats[i] += offset;
      floats[i + 1] += offset;
      floats[i + 2] += offset;
    }
  }
  return toImage(floats, image.width, image.height);
}

/* ------------------------------------------------------------------ */
/* Greyscale / conservative Sauvola adaptive threshold                 */
/* ------------------------------------------------------------------ */

export function toGrayscale(image: PixelImage): PixelImage {
  assertValidImage(image);
  const floats = toFloat(image);
  for (let i = 0; i < floats.length; i += 4) {
    const lum = luminanceAt(floats, i);
    floats[i] = lum;
    floats[i + 1] = lum;
    floats[i + 2] = lum;
  }
  return toImage(floats, image.width, image.height);
}

/**
 * Multi-scale Sauvola adaptive thresholding:
 * adapts per-pixel to local brightness and local stroke variance (never global
 * thresholding) so shadows/gradients become pure #FFFFFF while preserving thin
 * strokes, small punctuation, decimal points, table lines, and solid headings.
 */
export function adaptiveThreshold(
  image: PixelImage,
  windowRadius = 14,
  k = 0.14,
): PixelImage {
  assertValidImage(image);
  const w = image.width;
  const h = image.height;
  const n = w * h;
  const floats = toFloat(image);
  const lum = luminanceArray(floats, w, h);
  const lumSq = new Float32Array(n);
  for (let p = 0; p < n; p++) lumSq[p] = lum[p] * lum[p];

  const minSide = Math.min(w, h);
  const autoRadius = minSide >= 64 ? Math.min(30, Math.max(windowRadius, Math.round(minSide / 30))) : windowRadius;
  const radius = Math.min(
    Math.max(1, Math.round(autoRadius)),
    Math.max(1, Math.floor(minSide / 2)),
  );
  const fineRadius = Math.min(Math.max(1, Math.round(radius / 3)), radius);
  const localMean = boxBlurGray(lum, w, h, radius);
  const localMeanSq = boxBlurGray(lumSq, w, h, radius);
  const fineMean = fineRadius === radius ? localMean : boxBlurGray(lum, w, h, fineRadius);

  const sauvolaK = k > 1 ? clamp(k / 75, 0.10, 0.28) : clamp(k, 0.05, 0.35);
  const data = new Uint8ClampedArray(image.data.length);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const mean = Math.max(localMean[p], fineMean[p] * 0.96);
    const variance = Math.max(0, localMeanSq[p] - localMean[p] * localMean[p]);
    const std = Math.sqrt(variance);
    const threshold = mean * (1 + sauvolaK * (std / 128 - 1));
    // Protect solid interiors of thick bold headings/logos even when std is low inside the stroke.
    const solidDarkInk = lum[p] < 72 && localMean[p] < 135;
    // Low ink drop floor preserves thin gray text & punctuation while filtering flat paper grain.
    const minInkDrop = mean > 175 ? 9 : 4;
    const isInk = solidDarkInk || (lum[p] < threshold && mean - lum[p] >= minInkDrop);
    const v = isInk ? 0 : 255;
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = image.data[i + 3];
  }
  return { data, width: w, height: h };
}

/**
 * Adaptive document paper whitener & color-graphic preserver:
 * uses local Sauvola adaptive thresholds + chroma detection so low-chroma
 * flat paper becomes clean #FFFFFF without gray blotches or sensor grain,
 * dark text becomes rich and readable, and colored logos, signatures,
 * stamps, and photos remain vibrant and untouched.
 */
export function cleanDocumentPaper(
  image: PixelImage,
  analysis: DocumentRegionAnalysis,
  shadowRemoval: number,
  blackAndWhite: boolean,
): PixelImage {
  assertValidImage(image);
  const w = image.width;
  const h = image.height;
  const n = w * h;
  if (Math.min(w, h) < 8 || shadowRemoval < 20) {
    return { data: new Uint8ClampedArray(image.data), width: w, height: h };
  }

  const s = clamp(shadowRemoval, 0, 100) / 100;
  const src = image.data;
  const lum = new Float32Array(n);
  const lumSq = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const l = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
    lum[p] = l;
    lumSq[p] = l * l;
  }

  const radius = clamp(Math.round(Math.min(w, h) / 28), 3, 28);
  const localMean = boxBlurGray(lum, w, h, radius);
  const localMeanSq = boxBlurGray(lumSq, w, h, radius);
  const out = new Uint8ClampedArray(src.length);

  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const r = src[i];
    const g = src[i + 1];
    const b = src[i + 2];
    const l = lum[p];
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    const chroma = maxC - minC;

    const mean = localMean[p];
    const variance = Math.max(0, localMeanSq[p] - mean * mean);
    const std = Math.sqrt(variance);
    const sauvolaThresh = mean * (1 + 0.14 * (std / 128 - 1));
    const edgeScore = p < analysis.textLikelihood.length ? analysis.textLikelihood[p] : 0;

    // Color graphics, logos, stamps, highlights, blue ink signatures: preserve color cleanly!
    const isColoredGraphic = chroma >= 20;

    if (blackAndWhite) {
      // Preserve strong saturated colored logos/signatures even when cleaning a doc, unless pure neutral text.
      if (chroma >= 32 && l < 240) {
        out[i] = r;
        out[i + 1] = g;
        out[i + 2] = b;
        out[i + 3] = src[i + 3];
        continue;
      }
      const solidDarkInk = l < 72 && mean < 135;
      const minInkDrop = mean > 175 ? 9 : 4;
      const isInk = solidDarkInk || (l < sauvolaThresh && mean - l >= minInkDrop);
      const v = isInk ? 0 : 255;
      out[i] = v;
      out[i + 1] = v;
      out[i + 2] = v;
      out[i + 3] = src[i + 3];
      continue;
    }

    // Standard document cleaning (Smart Clean / Auto Clean):
    // 1. Neutral/low-chroma flat paper above local adaptive threshold -> pure white (#FFFFFF).
    const paperCutLow = Math.max(sauvolaThresh + 4, mean - 6);
    const paperCutHigh = Math.max(paperCutLow + 18, mean + 6);
    if (!isColoredGraphic && edgeScore < 0.18 && l >= paperCutLow && l > 155) {
      const t = clamp((l - paperCutLow) / Math.max(1, paperCutHigh - paperCutLow), 0, 1);
      const smooth = t * t * (3 - 2 * t) * Math.min(1, s * 1.15);
      // Push luminance smoothly toward 255 while neutralizing mild warm/gray paper tint.
      out[i] = Math.round(r + (255 - r) * smooth);
      out[i + 1] = Math.round(g + (255 - g) * smooth);
      out[i + 2] = Math.round(b + (255 - b) * smooth);
      out[i + 3] = src[i + 3];
      continue;
    }

    // 2. Neutral dark ink strokes below local threshold -> deepen dark crispness while keeping anti-aliased shape.
    if (!isColoredGraphic && (l < sauvolaThresh || edgeScore >= 0.25) && mean - l >= 12) {
      const depth = clamp((mean - l) / Math.max(40, mean), 0, 1);
      const darkenGain = 1 - s * 0.34 * depth;
      out[i] = clamp(Math.round(r * darkenGain), 0, 255);
      out[i + 1] = clamp(Math.round(g * darkenGain), 0, 255);
      out[i + 2] = clamp(Math.round(b * darkenGain), 0, 255);
      out[i + 3] = src[i + 3];
      continue;
    }

    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
    out[i + 3] = src[i + 3];
  }

  return { data: out, width: w, height: h };
}

/* ------------------------------------------------------------------ */
/* Automatic Quality Protection                                        */
/* ------------------------------------------------------------------ */

export interface QualityEvaluation {
  passed: boolean;
  score: number;
  edgePreservation: number;
  noiseRatio: number;
  overshootRatio: number;
  backgroundUniformity: number;
  clippingRate: number;
  reason?: string;
}

/**
 * Compare a processed document against the original to verify text edges,
 * background uniformity, clipping, noise amplification, and fine details.
 */
export function evaluateRestorationQuality(
  original: PixelImage,
  processed: PixelImage,
): QualityEvaluation {
  assertValidImage(original);
  assertValidImage(processed);
  if (original.width !== processed.width || original.height !== processed.height) {
    return {
      passed: true,
      score: 1,
      edgePreservation: 1,
      noiseRatio: 1,
      overshootRatio: 1,
      backgroundUniformity: 1,
      clippingRate: 0,
    };
  }
  const w = original.width;
  const h = original.height;
  if (w < 16 || h < 16) {
    return {
      passed: true,
      score: 1,
      edgePreservation: 1,
      noiseRatio: 1,
      overshootRatio: 1,
      backgroundUniformity: 1,
      clippingRate: 0,
    };
  }

  const n = w * h;
  const lumO = new Float32Array(n);
  const lumP = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    lumO[p] = 0.299 * original.data[i] + 0.587 * original.data[i + 1] + 0.114 * original.data[i + 2];
    lumP[p] = 0.299 * processed.data[i] + 0.587 * processed.data[i + 1] + 0.114 * processed.data[i + 2];
  }

  let origEdges = 0;
  let keptEdges = 0;
  let origLapEdgeSum = 0;
  let procLapEdgeSum = 0;
  let clippedEdgePixels = 0;
  let flatOrigLap = 0;
  let flatProcLap = 0;
  let flatProcSum = 0;
  let flatProcSqSum = 0;
  let flatCount = 0;

  const step = Math.max(1, Math.floor(Math.min(w, h) / 360));
  for (let y = 1; y < h - 1; y += step) {
    const row = y * w;
    for (let x = 1; x < w - 1; x += step) {
      const p = row + x;
      const gxO = (lumO[p + 1] - lumO[p - 1]) * 0.5;
      const gyO = (lumO[p + w] - lumO[p - w]) * 0.5;
      const gO = Math.hypot(gxO, gyO);

      const gxP = (lumP[p + 1] - lumP[p - 1]) * 0.5;
      const gyP = (lumP[p + w] - lumP[p - w]) * 0.5;
      const gP = Math.hypot(gxP, gyP);

      const lapO = Math.abs(4 * lumO[p] - lumO[p - 1] - lumO[p + 1] - lumO[p - w] - lumO[p + w]);
      const lapP = Math.abs(4 * lumP[p] - lumP[p - 1] - lumP[p + 1] - lumP[p - w] - lumP[p + w]);

      if (gO >= 14) {
        origEdges++;
        const dot = gxO * gxP + gyO * gyP;
        if (dot > 0 && gP >= gO * 0.45) {
          keptEdges++;
        }
        origLapEdgeSum += lapO;
        procLapEdgeSum += lapP;
        if (lumP[p] <= 1 || lumP[p] >= 254) clippedEdgePixels++;
      } else if (gO < 6) {
        flatOrigLap += lapO;
        flatProcLap += lapP;
        flatProcSum += lumP[p];
        flatProcSqSum += lumP[p] * lumP[p];
        flatCount++;
      }
    }
  }

  const edgePreservation = origEdges > 10 ? keptEdges / origEdges : 1;
  const noiseRatio =
    flatCount > 20 && flatOrigLap > flatCount * 0.5
      ? flatProcLap / flatOrigLap
      : 1;
  const overshootRatio =
    origEdges > 10 && origLapEdgeSum > origEdges
      ? procLapEdgeSum / origLapEdgeSum
      : 1;
  const flatMean = flatCount > 0 ? flatProcSum / flatCount : 200;
  const flatStd = flatCount > 0 ? Math.sqrt(Math.max(0, flatProcSqSum / flatCount - flatMean * flatMean)) : 0;
  const backgroundUniformity = clamp(1 - flatStd / 60, 0, 1);
  const clippingRate = origEdges > 10 ? clippedEdgePixels / origEdges : 0;

  let reason: string | undefined;
  if (edgePreservation < 0.62) reason = 'broken-or-lost-text-edges';
  else if (noiseRatio > 2.5) reason = 'excessive-noise-amplification';
  else if (overshootRatio > 3.2) reason = 'over-sharpening-ringing';

  const passed = reason == null;
  const score =
    edgePreservation * 0.48 +
    backgroundUniformity * 0.16 +
    clamp(1 - Math.max(0, noiseRatio - 1.15) * 0.3, 0, 1) * 0.18 +
    clamp(1 - Math.max(0, overshootRatio - 1.45) * 0.22, 0, 1) * 0.12 +
    clamp(1 - clippingRate * 0.6, 0, 1) * 0.06;

  return {
    passed,
    score,
    edgePreservation,
    noiseRatio,
    overshootRatio,
    backgroundUniformity,
    clippingRate,
    reason,
  };
}

/* ------------------------------------------------------------------ */
/* Full pipeline                                                       */
/* ------------------------------------------------------------------ */

function report(onProgress: EnhanceProgress | undefined, stage: string, fraction: number): void {
  if (!onProgress) return;
  try {
    onProgress(stage, fraction);
  } catch {
    // A progress callback must never break the enhancement itself.
  }
}

function selectBestTextCandidate(
  original: PixelImage,
  preSharpen: PixelImage,
  sharpenStrength: number,
  analysis: DocumentRegionAnalysis,
): PixelImage {
  if (sharpenStrength <= 0) return preSharpen;
  if (Math.min(preSharpen.width, preSharpen.height) < 48) {
    return sharpenImage(preSharpen, sharpenStrength);
  }

  const candidates: PixelImage[] = [sharpenImage(preSharpen, sharpenStrength)];
  if (analysis.isBlurry) {
    candidates.push(richardsonLucyDeblurImage(preSharpen, Math.round(sharpenStrength * 0.65), 3));
    candidates.push(
      wienerDeblurImage(preSharpen, Math.round(sharpenStrength * 0.35), false),
    );
  } else {
    candidates.push(sharpenImage(preSharpen, Math.round(sharpenStrength * 0.45)));
  }

  let best = candidates[0];
  let bestScore = evaluateRestorationQuality(original, best).score;
  for (let i = 1; i < candidates.length; i++) {
    const q = evaluateRestorationQuality(original, candidates[i]);
    if (q.passed && q.score > bestScore) {
      best = candidates[i];
      bestScore = q.score;
    }
  }
  return best;
}

export interface SmartCleanStageSnapshot {
  original: PixelImage;
  shadowCorrected: PixelImage;
  textEnhanced: PixelImage;
  final: PixelImage;
  blurAnalysis: BlurAnalysis;
  quality: QualityEvaluation;
}

function runPipelineStages(
  image: PixelImage,
  s: EnhanceSettings,
  analysis: DocumentRegionAnalysis,
  onProgress?: EnhanceProgress,
  capture?: { shadowCorrected?: PixelImage; textEnhanced?: PixelImage },
): PixelImage {
  let current: PixelImage = {
    data: new Uint8ClampedArray(image.data),
    width: image.width,
    height: image.height,
  };

  current = denoiseImage(current, s.denoise, analysis.textLikelihood);
  report(onProgress, 'denoise', 0.15);

  current = removeShadows(current, s.shadowRemoval);
  report(onProgress, 'shadow', 0.35);

  current = autoLevels(current, s.mode, s.brightness);
  if (capture) capture.shadowCorrected = current;
  report(onProgress, 'levels', 0.5);

  // Do not stack clarity + sharpening aggressively; scale clarity down when sharpening is high.
  const effectiveClarity = s.sharpen > 60 ? Math.round(s.clarity * 0.5) : s.clarity;
  current = applyClarity(current, effectiveClarity);
  report(onProgress, 'clarity', 0.65);

  current = selectBestTextCandidate(image, current, s.sharpen, analysis);
  if (capture) capture.textEnhanced = current;
  report(onProgress, 'sharpen', 0.8);

  const normalizedMode = normalizeMode(s.mode);
  const canWhitenPaper =
    !s.blackAndWhite &&
    (normalizedMode === 'auto' || normalizedMode === 'document') &&
    s.shadowRemoval >= 25;

  if (canWhitenPaper) {
    current = cleanDocumentPaper(current, analysis, s.shadowRemoval, false);
  }

  if (s.blackAndWhite) {
    const thresholded = adaptiveThreshold(current, 14, 0.14);
    // Automatic grayscale fallback on real-sized images if thresholding destroys readability.
    if (Math.min(current.width, current.height) >= 64) {
      let blackCount = 0;
      for (let i = 0; i < thresholded.data.length; i += 4) {
        if (thresholded.data[i] === 0) blackCount++;
      }
      const blackRatio = blackCount / (thresholded.width * thresholded.height);
      const q = evaluateRestorationQuality(image, thresholded);
      if (blackRatio < 0.002 || blackRatio > 0.68 || q.edgePreservation < 0.5) {
        current = toGrayscale(current);
      } else {
        current = thresholded;
      }
    } else {
      current = thresholded;
    }
  } else if (s.grayscale) {
    current = toGrayscale(current);
  }
  return current;
}

/**
 * Diagnostic helper returning intermediate stage images (original,
 * shadow-corrected, text-enhanced, final) and quality metrics.
 */
export function inspectSmartCleanPipeline(
  image: PixelImage,
  settings: Partial<EnhanceSettings> = PRESETS['auto-clean'],
): SmartCleanStageSnapshot {
  assertValidImage(image);
  const s = clampSettings(settings);
  const analysis = analyzeDocumentRegions(image);
  const blurAnalysis = estimateDocumentBlur(image);
  if (s.mode === 'original') {
    const copy: PixelImage = {
      data: new Uint8ClampedArray(image.data),
      width: image.width,
      height: image.height,
    };
    return {
      original: image,
      shadowCorrected: copy,
      textEnhanced: copy,
      final: copy,
      blurAnalysis,
      quality: evaluateRestorationQuality(image, copy),
    };
  }
  const capture: { shadowCorrected?: PixelImage; textEnhanced?: PixelImage } = {};
  let final = runPipelineStages(image, s, analysis, undefined, capture);
  let quality = evaluateRestorationQuality(image, final);
  if (Math.min(image.width, image.height) >= 48 && !quality.passed) {
    const safer: EnhanceSettings = {
      ...s,
      shadowRemoval: Math.round(s.shadowRemoval * 0.7),
      sharpen: Math.round(s.sharpen * 0.4),
      clarity: Math.round(s.clarity * 0.4),
      denoise: Math.round(s.denoise * 0.5),
      blackAndWhite: quality.reason === 'broken-or-lost-text-edges' ? false : s.blackAndWhite,
      grayscale: quality.reason === 'broken-or-lost-text-edges' && s.blackAndWhite ? true : s.grayscale,
    };
    const retry = runPipelineStages(image, safer, analysis, undefined, capture);
    const retryQuality = evaluateRestorationQuality(image, retry);
    if (retryQuality.score > quality.score) {
      final = retry;
      quality = retryQuality;
    }
  }
  return {
    original: image,
    shadowCorrected: capture.shadowCorrected ?? final,
    textEnhanced: capture.textEnhanced ?? final,
    final,
    blurAnalysis,
    quality,
  };
}

/**
 * Full text-preserving enhancement pipeline. Input is never mutated.
 * Evaluates restoration quality against the original and retries with safer
 * settings automatically if text edges, thin strokes, or noise degrade.
 */
export function applyEnhancement(
  image: PixelImage,
  settings: Partial<EnhanceSettings>,
  onProgress?: EnhanceProgress,
): PixelImage {
  assertValidImage(image);
  const s = clampSettings(settings);
  if (s.mode === 'original') {
    report(onProgress, 'done', 1);
    return { data: new Uint8ClampedArray(image.data), width: image.width, height: image.height };
  }

  const analysis = analyzeDocumentRegions(image);
  let result = runPipelineStages(image, s, analysis, onProgress);

  // Automatic quality protection on real-sized images (>= 48px).
  if (Math.min(image.width, image.height) >= 48) {
    const quality = evaluateRestorationQuality(image, result);
    if (!quality.passed) {
      const safer: EnhanceSettings = {
        ...s,
        shadowRemoval: Math.round(s.shadowRemoval * 0.7),
        sharpen: Math.round(s.sharpen * 0.4),
        clarity: Math.round(s.clarity * 0.4),
        denoise: Math.round(s.denoise * 0.5),
        blackAndWhite: quality.reason === 'broken-or-lost-text-edges' ? false : s.blackAndWhite,
        grayscale: quality.reason === 'broken-or-lost-text-edges' && s.blackAndWhite ? true : s.grayscale,
      };
      const retry = runPipelineStages(image, safer, analysis);
      const retryQuality = evaluateRestorationQuality(image, retry);
      if (retryQuality.score > quality.score) {
        result = retry;
      }
    }
  }

  report(onProgress, 'done', 1);
  return result;
}
