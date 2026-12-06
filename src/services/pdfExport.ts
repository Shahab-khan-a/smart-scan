/**
 * Clean Scan — pure TypeScript offline PDF 1.4 generator.
 *
 * Wraps a JPEG image stream directly with `/Filter /DCTDecode` into a
 * full-bleed single-page PDF sized to match the image's exact aspect ratio
 * (fit onto an A4-width 595pt page or proportional points). Runs 100% on-device.
 */

function asciiBytes(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function concatUint8(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Build a valid single-page PDF 1.4 embedding the given JPEG bytes full-bleed.
 */
export function buildPdfFromJpeg(
  jpegBytes: Uint8Array,
  widthPx: number,
  heightPx: number,
): Uint8Array {
  if (!jpegBytes || jpegBytes.length === 0) {
    throw new Error('Cannot export empty JPEG to PDF.');
  }
  const wPx = Math.max(1, Math.round(widthPx));
  const hPx = Math.max(1, Math.round(heightPx));

  // Scale page to standard A4 width (595.28 pt) while keeping exact image aspect ratio.
  const pageW = 595.28;
  const pageH = Number(((pageW * hPx) / wPx).toFixed(2));

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let bytePos = 0;

  const push = (chunk: Uint8Array) => {
    chunks.push(chunk);
    bytePos += chunk.length;
  };
  const pushStr = (s: string) => push(asciiBytes(s));

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // 1: Catalog
  offsets.push(bytePos);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2: Pages
  offsets.push(bytePos);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  // 3: Page
  offsets.push(bytePos);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
  );

  // 4: Image XObject (DCTDecode = raw JPEG bytes)
  offsets.push(bytePos);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${wPx} /Height ${hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
  );
  push(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  // 5: Content stream drawing full-bleed image
  const content = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(bytePos);
  pushStr(
    `5 0 obj\n<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`,
  );

  // 6: Document Info metadata
  offsets.push(bytePos);
  pushStr(
    '6 0 obj\n<< /Title (Clean Scan Document) /Creator (Clean Scan) /Producer (Clean Scan Offline PDF Engine) >>\nendobj\n',
  );

  // xref
  const xrefPos = bytePos;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    const pad = String(offsets[i]).padStart(10, '0');
    pushStr(`${pad} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`,
  );

  return concatUint8(chunks);
}
