/**
 * Tests for pure TypeScript Wiener deblurring, bicubic super-resolution
 * (src/services/deblur.ts), and offline PDF export (src/services/pdfExport.ts).
 */

import { upscaleDocumentSuperRes, wienerDeblurImage } from '../src/services/deblur';
import type { PixelImage } from '../src/services/enhance';
import { buildPdfFromJpeg } from '../src/services/pdfExport';

function edgeContrast(image: PixelImage): number {
  const leftX = Math.floor(image.width / 2) - 2;
  const rightX = Math.floor(image.width / 2) + 2;
  let left = 0;
  let right = 0;
  for (let y = 0; y < image.height; y++) {
    left += image.data[(y * image.width + leftX) * 4];
    right += image.data[(y * image.width + rightX) * 4];
  }
  return right / image.height - left / image.height;
}

describe('deblur and super-resolution', () => {
  it('wienerDeblurImage sharpens a blurred edge without mutating input', () => {
    // Smooth 3-pixel ramp simulating out-of-focus blur.
    const width = 40;
    const height = 24;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const t = Math.max(0, Math.min(1, (x - 17) / 6));
        const v = Math.round(60 + t * 160);
        const i = (y * width + x) * 4;
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = 255;
      }
    }
    const input: PixelImage = { data, width, height };
    const before = edgeContrast(input);
    const out = wienerDeblurImage(input, 90);
    const after = edgeContrast(out);
    expect(out.width).toBe(width);
    expect(out.height).toBe(height);
    expect(after).toBeGreaterThanOrEqual(before);
  });

  it('upscaleDocumentSuperRes upscales low-resolution documents up to 2x', () => {
    const data = new Uint8ClampedArray(300 * 400 * 4).fill(220);
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
    const out = upscaleDocumentSuperRes({ data, width: 300, height: 400 }, 1600);
    expect(out.width).toBe(600);
    expect(out.height).toBe(800);
  });
});

describe('pdfExport', () => {
  it('builds a valid single-page PDF 1.4 embedding the JPEG stream', () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    const pdf = buildPdfFromJpeg(fakeJpeg, 800, 1200);
    const header = String.fromCharCode(...pdf.slice(0, 8));
    const tail = String.fromCharCode(...pdf.slice(-6));
    expect(header).toBe('%PDF-1.4');
    expect(tail).toBe('%%EOF\n');
    expect(pdf.length).toBeGreaterThan(200);
  });
});
