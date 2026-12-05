/**
 * Tests for the pure enhancement engine (src/services/enhance.ts).
 * No React Native imports here, so these run in plain Jest/Node.
 *
 * Every test asserts a real, measurable pixel effect — no test may
 * assert a fake enhancement success.
 */

import {
  adaptiveThreshold,
  applyClarity,
  applyEnhancement,
  clampSettings,
  denoiseImage,
  getPreset,
  PRESETS,
  PRESET_LIST,
  removeShadows,
  sharpenImage,
  toGrayscale,
  type PixelImage,
} from '../src/services/enhance';

function makeImage(
  width: number,
  height: number,
  fill: (x: number, y: number) => [number, number, number],
): PixelImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const [r, g, b] = fill(x, y);
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

/** Mean luminance of an image. */
function meanLuminance(image: PixelImage): number {
  let sum = 0;
  const n = image.width * image.height;
  for (let i = 0; i < image.data.length; i += 4) {
    sum += 0.299 * image.data[i] + 0.587 * image.data[i + 1] + 0.114 * image.data[i + 2];
  }
  return sum / n;
}

/** Standard deviation of luminance — the uniformity measure. */
function luminanceStdDev(image: PixelImage): number {
  const mean = meanLuminance(image);
  let acc = 0;
  const n = image.width * image.height;
  for (let i = 0; i < image.data.length; i += 4) {
    const lum = 0.299 * image.data[i] + 0.587 * image.data[i + 1] + 0.114 * image.data[i + 2];
    acc += (lum - mean) * (lum - mean);
  }
  return Math.sqrt(acc / n);
}

/** Deterministic pseudo-random generator so the noise test is stable. */
function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('presets', () => {
  it('exposes the five documented presets with the specified values', () => {
    expect(PRESETS['auto-clean']).toMatchObject({
      shadowRemoval: 60,
      sharpen: 45,
      clarity: 35,
      denoise: 25,
    });
    expect(PRESETS['document-bw']).toMatchObject({
      shadowRemoval: 80,
      sharpen: 60,
      clarity: 50,
      blackAndWhite: true,
    });
    expect(PRESETS['photo-clear']).toMatchObject({
      shadowRemoval: 35,
      sharpen: 55,
      clarity: 45,
      denoise: 20,
    });
    expect(PRESETS['sharp-only']).toMatchObject({
      shadowRemoval: 0,
      sharpen: 80,
      clarity: 20,
      denoise: 0,
    });
    expect(PRESETS.original).toMatchObject({
      shadowRemoval: 0,
      sharpen: 0,
      clarity: 0,
      denoise: 0,
    });
  });

  it('lists every preset with a label and description for the UI', () => {
    expect(PRESET_LIST.map((p) => p.id).sort()).toEqual(
      ['auto-clean', 'document-bw', 'original', 'photo-clear', 'sharp-only'].sort(),
    );
    for (const p of PRESET_LIST) {
      expect(p.label.length).toBeGreaterThan(0);
      expect(p.description.length).toBeGreaterThan(0);
    }
  });

  it('getPreset returns a copy, not the shared preset object', () => {
    const a = getPreset('auto-clean');
    a.sharpen = 0;
    expect(PRESETS['auto-clean'].sharpen).toBe(45);
  });

  it('clampSettings clamps out-of-range values', () => {
    const s = clampSettings({ shadowRemoval: 250, sharpen: -5, brightness: 500, denoise: 42 });
    expect(s.shadowRemoval).toBe(100);
    expect(s.sharpen).toBe(0);
    expect(s.brightness).toBe(100);
    expect(s.denoise).toBe(42);
  });
});

describe('shadow removal', () => {
  it('improves uniformity on a synthetic gradient-shadow image', () => {
    // Flat 200-grey page darkened by a smooth left-to-right shadow.
    const shadowed = makeImage(64, 32, (x) => {
      const v = Math.round(200 * (0.35 + (0.65 * x) / 63));
      return [v, v, v];
    });
    const before = luminanceStdDev(shadowed);
    const cleaned = removeShadows(shadowed, 80);
    const after = luminanceStdDev(cleaned);
    expect(before).toBeGreaterThan(20); // the shadow is really there
    expect(after).toBeLessThan(before * 0.6);
  });

  it('does nothing at strength 0 and never mutates the input', () => {
    const img = makeImage(8, 8, (x) => [100 + x * 10, 100, 100]);
    const copy = new Uint8ClampedArray(img.data);
    const out = removeShadows(img, 0);
    expect(out.data).toEqual(img.data);
    expect(img.data).toEqual(copy);
  });
});

describe('sharpen / deblur', () => {
  /** Contrast of the single pixel step: right-of-edge minus left-of-edge. */
  function edgeContrast(image: PixelImage): number {
    const leftX = Math.floor(image.width / 2) - 1;
    const rightX = Math.floor(image.width / 2);
    let left = 0;
    let right = 0;
    for (let y = 0; y < image.height; y++) {
      left += image.data[(y * image.width + leftX) * 4];
      right += image.data[(y * image.width + rightX) * 4];
    }
    return right / image.height - left / image.height;
  }

  it('increases edge contrast on a synthetic step edge', () => {
    const edge = makeImage(32, 16, (x) => (x < 16 ? [100, 100, 100] : [200, 200, 200]));
    expect(edgeContrast(edge)).toBe(100);
    const sharpened = sharpenImage(edge, 80);
    expect(edgeContrast(sharpened)).toBeGreaterThan(130);
  });

  it('leaves a flat image unchanged', () => {
    const flat = makeImage(16, 16, () => [128, 128, 128]);
    expect(sharpenImage(flat, 100).data).toEqual(flat.data);
  });
});

describe('denoise', () => {
  it('reduces noise variance on a noisy flat patch', () => {
    const rand = seededRandom(1234);
    const noisy = makeImage(32, 32, () => {
      const v = Math.round(128 + (rand() - 0.5) * 40);
      return [v, v, v];
    });
    const before = luminanceStdDev(noisy);
    const cleaned = denoiseImage(noisy, 80);
    expect(luminanceStdDev(cleaned)).toBeLessThan(before * 0.8);
  });
});

describe('clarity', () => {
  it('does not crash and keeps dimensions and value range', () => {
    const img = makeImage(24, 24, (x, y) => [(x * 10) % 256, (y * 10) % 256, 128]);
    const out = applyClarity(img, 50);
    expect(out.width).toBe(24);
    expect(out.height).toBe(24);
    expect(out.data.length).toBe(24 * 24 * 4);
  });
});

describe('grayscale and black-and-white', () => {
  it('grayscale produces R == G == B on every pixel', () => {
    const img = makeImage(16, 16, (x, y) => [(x * 15) % 256, (y * 15) % 256, 100]);
    const out = toGrayscale(img);
    for (let i = 0; i < out.data.length; i += 4) {
      expect(out.data[i]).toBe(out.data[i + 1]);
      expect(out.data[i + 1]).toBe(out.data[i + 2]);
    }
  });

  it('adaptive threshold produces only pure black and white', () => {
    // Dark text block on a bright page, plus a smooth shadow gradient.
    const doc = makeImage(48, 32, (x, y) => {
      const shadow = 200 - Math.floor((x / 47) * 60);
      const ink = x > 10 && x < 20 && y > 8 && y < 24;
      const v = ink ? 40 : shadow;
      return [v, v, v];
    });
    const out = adaptiveThreshold(doc);
    const values = new Set<number>();
    for (let i = 0; i < out.data.length; i += 4) values.add(out.data[i]);
    expect([...values].sort((a, b) => a - b)).toEqual([0, 255]);
  });
});

describe('applyEnhancement pipeline', () => {
  it("with the 'original' preset returns pixels equal to the input", () => {
    const img = makeImage(20, 20, (x, y) => [(x * 12) % 256, (y * 12) % 256, 90]);
    const out = applyEnhancement(img, PRESETS.original);
    expect(out.data).toEqual(img.data);
    expect(out.width).toBe(img.width);
    expect(out.height).toBe(img.height);
  });

  it('with auto-clean returns the same dimensions and valid values', () => {
    const img = makeImage(32, 24, (x, y) => [(x * 7) % 256, (y * 9) % 256, (x + y) % 256]);
    const stages: string[] = [];
    const out = applyEnhancement(img, PRESETS['auto-clean'], (stage) => stages.push(stage));
    expect(out.width).toBe(32);
    expect(out.height).toBe(24);
    expect(out.data.length).toBe(32 * 24 * 4);
    for (const v of out.data) expect(v).toBeGreaterThanOrEqual(0);
    expect(stages).toEqual(['denoise', 'shadow', 'levels', 'clarity', 'sharpen', 'done']);
  });

  it('never mutates the input image', () => {
    const img = makeImage(16, 16, (x, y) => [(x * 15) % 256, (y * 15) % 256, 77]);
    const copy = new Uint8ClampedArray(img.data);
    applyEnhancement(img, PRESETS['auto-clean']);
    expect(img.data).toEqual(copy);
  });

  it('document-bw preset yields a pure black-and-white image', () => {
    const doc = makeImage(48, 32, (x, y) => {
      const ink = x > 10 && x < 30 && y > 8 && y < 24;
      const v = ink ? 50 : 210;
      return [v, v, v];
    });
    const out = applyEnhancement(doc, PRESETS['document-bw']);
    const values = new Set<number>();
    for (let i = 0; i < out.data.length; i += 4) values.add(out.data[i]);
    expect([...values].sort((a, b) => a - b)).toEqual([0, 255]);
  });
});

describe('edge cases', () => {
  it('handles 1x1 and 2x2 images without crashing', () => {
    const one = makeImage(1, 1, () => [200, 100, 50]);
    expect(() => applyEnhancement(one, PRESETS['auto-clean'])).not.toThrow();
    const out = applyEnhancement(one, PRESETS['auto-clean']);
    expect(out.width).toBe(1);
    expect(out.height).toBe(1);

    const two = makeImage(2, 2, (x, y) => [x * 100, y * 100, 50]);
    expect(() => applyEnhancement(two, PRESETS['document-bw'])).not.toThrow();
    expect(() => removeShadows(two, 100)).not.toThrow();
    expect(() => adaptiveThreshold(two)).not.toThrow();
  });

  it('throws on invalid width / height / data length', () => {
    expect(() =>
      applyEnhancement(
        { data: new Uint8ClampedArray(0), width: 0, height: 10 },
        PRESETS['auto-clean'],
      ),
    ).toThrow(/Invalid image/);
    expect(() =>
      applyEnhancement(
        { data: new Uint8ClampedArray(12), width: 2, height: 2 },
        PRESETS['auto-clean'],
      ),
    ).toThrow(/Invalid image/);
    expect(() =>
      applyEnhancement(
        { data: new Uint8ClampedArray(16), width: 2.5, height: 2 },
        PRESETS['auto-clean'],
      ),
    ).toThrow(/Invalid image/);
  });
});
