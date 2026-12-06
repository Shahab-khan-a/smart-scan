/**
 * Comprehensive 10-scenario document text-preservation test suite
 * across all 4 enhancement modes (Smart Clean, Text Clarity, Black & White,
 * Original Color) plus QualityGuard edge-protection checks.
 */

import {
  analyzeDocumentRegions,
  applyEnhancement,
  evaluateRestorationQuality,
  PRESETS,
  type EnhanceSettings,
  type PixelImage,
} from '../src/services/enhance';

function makeDoc(
  width: number,
  height: number,
  paint: (x: number, y: number) => [number, number, number],
): PixelImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const [r, g, b] = paint(x, y);
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

function lumaAt(img: PixelImage, x: number, y: number): number {
  const i = (y * img.width + x) * 4;
  return 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
}

function assertPreservedStroke(
  out: PixelImage,
  points: [number, number][],
  maxDarkLum = 165,
): void {
  for (const [x, y] of points) {
    expect(lumaAt(out, x, y)).toBeLessThan(maxDarkLum);
  }
}

const FOUR_MODES: { name: string; settings: Partial<EnhanceSettings> }[] = [
  { name: 'Smart Clean', settings: PRESETS['auto-clean'] },
  { name: 'Text Clarity', settings: PRESETS['sharp-only'] },
  { name: 'Black & White', settings: PRESETS['document-bw'] },
  { name: 'Original Color', settings: PRESETS['photo-clear'] },
];

describe('text-preserving document restoration suite (10 scenarios x 4 modes)', () => {
  it('1. Small printed text (1-2px strokes) remains unbroken in all 4 modes', () => {
    const strokes: [number, number][] = [];
    const doc = makeDoc(80, 64, (x, y) => {
      // Simulate tiny 6px-tall characters with 1px vertical & horizontal bars.
      const isStroke =
        (y >= 20 && y <= 26 && (x === 20 || x === 24 || (y === 23 && x >= 20 && x <= 24))) ||
        (y >= 20 && y <= 26 && x === 30) ||
        (y === 20 && x >= 34 && x <= 38) ||
        (y >= 20 && y <= 26 && x === 36);
      if (isStroke) {
        strokes.push([x, y]);
        return [35, 35, 35];
      }
      return [228, 228, 228];
    });

    for (const m of FOUR_MODES) {
      const out = applyEnhancement(doc, m.settings);
      assertPreservedStroke(out, strokes);
      // Background next to characters stays bright and unmerged.
      expect(lumaAt(out, 22, 21)).toBeGreaterThan(190);
      expect(lumaAt(out, 27, 23)).toBeGreaterThan(190);
    }
  });

  it('2. Large headings stay solid and clean without hollowing or halos', () => {
    const doc = makeDoc(96, 64, (x, y) => {
      const inHeading = y >= 18 && y <= 34 && x >= 16 && x <= 76 && x % 14 < 8;
      return inHeading ? [30, 30, 30] : [225, 225, 225];
    });
    for (const m of FOUR_MODES) {
      const out = applyEnhancement(doc, m.settings);
      // Interior of thick heading stroke must remain dark (no hollowing).
      expect(lumaAt(out, 19, 25)).toBeLessThan(110);
      // Gap between heading bars must stay bright (no character merging).
      expect(lumaAt(out, 25, 25)).toBeGreaterThan(190);
    }
  });

  it('3. Tables and 1px grid lines remain continuous in all 4 modes', () => {
    const gridPts: [number, number][] = [];
    const doc = makeDoc(80, 80, (x, y) => {
      const onHLine = (y === 20 || y === 40 || y === 60) && x >= 12 && x <= 68;
      const onVLine = (x === 12 || x === 40 || x === 68) && y >= 20 && y <= 60;
      if (onHLine || onVLine) {
        gridPts.push([x, y]);
        return [45, 45, 45];
      }
      return [230, 230, 230];
    });

    for (const m of FOUR_MODES) {
      const out = applyEnhancement(doc, m.settings);
      assertPreservedStroke(out, gridPts, 175);
    }
  });

  it('4. Thin gray fonts are preserved without disappearing', () => {
    const thinPts: [number, number][] = [];
    const doc = makeDoc(72, 64, (x, y) => {
      const isThin = y >= 18 && y <= 40 && (x === 22 || x === 34 || x === 46);
      if (isThin) {
        thinPts.push([x, y]);
        return [95, 95, 95];
      }
      return [225, 225, 225];
    });

    for (const m of FOUR_MODES) {
      const out = applyEnhancement(doc, m.settings);
      // Thin gray strokes must stay clearly darker than the paper background.
      for (const [x, y] of thinPts) {
        expect(lumaAt(out, x, y)).toBeLessThan(lumaAt(out, x + 4, y) - 25);
      }
    }
  });

  it('5. Low-light photographs stay readable without crushing text or blowing noise', () => {
    const doc = makeDoc(80, 64, (x, y) => {
      const isText = y >= 22 && y <= 38 && (x === 24 || x === 32 || x === 48);
      return isText ? [18, 18, 18] : [78, 78, 78];
    });

    const analysis = analyzeDocumentRegions(doc);
    expect(analysis.isLowLight).toBe(true);

    for (const m of FOUR_MODES) {
      const out = applyEnhancement(doc, m.settings);
      expect(lumaAt(out, 24, 30)).toBeLessThan(lumaAt(out, 28, 30) - 20);
    }
  });

  it('6. Strong diagonal shadow is reduced while text inside shadow remains legible', () => {
    const shadowedTextPts: [number, number][] = [];
    const doc = makeDoc(96, 80, (x, y) => {
      const shadowScale = x + y > 85 ? 0.48 : 1.0;
      const isText = y >= 24 && y <= 56 && x % 12 === 0 && x >= 18 && x <= 78;
      if (isText) {
        if (x + y > 85) shadowedTextPts.push([x, y]);
        const v = Math.round(35 * shadowScale);
        return [v, v, v];
      }
      const paper = Math.round(225 * shadowScale);
      return [paper, paper, paper];
    });

    for (const m of FOUR_MODES) {
      const out = applyEnhancement(doc, m.settings);
      // Shadowed text stays visibly darker than nearby shadowed paper.
      for (const [x, y] of shadowedTextPts) {
        expect(lumaAt(out, x, y)).toBeLessThan(lumaAt(out, x + 4, y) - 25);
      }
    }
  });

  it('7. Slightly blurred document improves or preserves edge readability without artifacts', () => {
    const doc = makeDoc(80, 64, (x, y) => {
      // Soft 3px Gaussian-like stroke centered at x = 32 and x = 52.
      const d1 = Math.abs(x - 32);
      const d2 = Math.abs(x - 52);
      const d = Math.min(d1, d2);
      if (y >= 16 && y <= 48 && d <= 2) {
        const v = d === 0 ? 60 : d === 1 ? 130 : 195;
        return [v, v, v];
      }
      return [225, 225, 225];
    });

    for (const m of FOUR_MODES) {
      const out = applyEnhancement(doc, m.settings);
      expect(lumaAt(out, 32, 32)).toBeLessThan(lumaAt(out, 42, 32) - 40);
      expect(lumaAt(out, 52, 32)).toBeLessThan(lumaAt(out, 42, 32) - 40);
    }
  });

  it('8. Colored documents preserve colored headings/highlights in Original Color and Smart Clean', () => {
    const doc = makeDoc(80, 64, (x, y) => {
      // Blue heading bar & yellow highlight box.
      if (y >= 16 && y <= 24 && x >= 16 && x <= 64) return [25, 85, 200];
      if (y >= 34 && y <= 44 && x >= 16 && x <= 64) return [245, 225, 90];
      return [230, 230, 230];
    });

    const colorOut = applyEnhancement(doc, PRESETS['photo-clear']);
    const blueIdx = (20 * 80 + 30) * 4;
    expect(colorOut.data[blueIdx + 2]).toBeGreaterThan(colorOut.data[blueIdx] + 40);

    const smartOut = applyEnhancement(doc, PRESETS['auto-clean']);
    expect(smartOut.data[blueIdx + 2]).toBeGreaterThan(smartOut.data[blueIdx] + 30);
  });

  it('9. Handwritten curved strokes stay continuous', () => {
    const curvePts: [number, number][] = [];
    const doc = makeDoc(80, 64, (x, y) => {
      const cy = Math.round(32 + 10 * Math.sin((x - 15) / 8));
      if (x >= 16 && x <= 64 && Math.abs(y - cy) <= 1) {
        curvePts.push([x, y]);
        return [55, 55, 55];
      }
      return [228, 228, 228];
    });

    for (const m of FOUR_MODES) {
      const out = applyEnhancement(doc, m.settings);
      assertPreservedStroke(out, curvePts, 180);
    }
  });

  it('10. Small punctuation and decimal points (1-2px) are NOT deleted', () => {
    const punctPts: [number, number][] = [
      [25, 35],
      [26, 35],
      [42, 35],
      [42, 36],
      [58, 30],
      [58, 35],
    ];
    const punctSet = new Set(punctPts.map(([x, y]) => `${x},${y}`));
    const doc = makeDoc(80, 64, (x, y) => (punctSet.has(`${x},${y}`) ? [30, 30, 30] : [230, 230, 230]));

    for (const m of FOUR_MODES) {
      const out = applyEnhancement(doc, m.settings);
      assertPreservedStroke(out, punctPts, 175);
    }
  });

  it('QualityGuard flags broken/erased edges when an aggressive transformation wipes strokes', () => {
    const doc = makeDoc(64, 64, (x, y) => (x >= 20 && x <= 44 && y === 32 ? [25, 25, 25] : [230, 230, 230]));
    const wiped = makeDoc(64, 64, () => [255, 255, 255]);
    const evalResult = evaluateRestorationQuality(doc, wiped);
    expect(evalResult.passed).toBe(false);
    expect(evalResult.edgePreservation).toBeLessThan(0.5);
  });

  it('11. Smart Clean whitens paper to clean white (#FFFFFF) while preserving dark text and colored signatures/logos', () => {
    const doc = makeDoc(96, 80, (x, y) => {
      // Shaded paper gradient with mild grain.
      const noise = ((x * 17 + y * 31) % 9) - 4;
      const shade = 195 + Math.round((x / 95) * 25) + noise;
      // Neutral dark text bar.
      if (y >= 18 && y <= 21 && x >= 16 && x <= 76) return [32, 32, 32];
      // Blue pen signature curve.
      if (y >= 46 && y <= 49 && x >= 22 && x <= 68) return [24, 92, 220];
      // Red stamp square.
      if (y >= 54 && y <= 62 && x >= 60 && x <= 74) return [210, 42, 42];
      return [shade, shade - 3, shade - 6];
    });

    const out = applyEnhancement(doc, PRESETS['auto-clean']);
    // Paper center whitens to near/pure #FFFFFF.
    expect(lumaAt(out, 45, 34)).toBeGreaterThanOrEqual(248);
    // Neutral dark text stays crisp dark.
    expect(lumaAt(out, 40, 19)).toBeLessThan(85);
    // Blue signature stays clearly blue (B >> R).
    const sigIdx = (47 * 96 + 40) * 4;
    expect(out.data[sigIdx + 2]).toBeGreaterThan(out.data[sigIdx] + 70);
    // Red stamp stays clearly red (R >> B).
    const stampIdx = (58 * 96 + 67) * 4;
    expect(out.data[stampIdx]).toBeGreaterThan(out.data[stampIdx + 2] + 70);
  });
});
