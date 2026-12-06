/**
 * Clean Scan — React Native side of the image pipeline: file in, file out.
 *
 *   normalize -> decode (JPEG -> RGBA pixels) -> applyEnhancement
 *   (src/services/enhance.ts, pure TS) -> encode (pixels -> JPEG file)
 *
 * Memory guard: no image larger than MAX_DIMENSION (default 1600px on
 * its longest side) ever reaches the JS pixel pipeline — normalize
 * downscales it first with the native manipulator.
 *
 * All failures throw AppError (src/services/errors.ts) with a typed code
 * so screens can show a short, honest message instead of a raw error.
 * Nothing here fakes progress: the fractions below map to real stages.
 */

import { Buffer } from 'buffer';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import jpeg from 'jpeg-js';

const globalWithBuffer = globalThis as unknown as { Buffer?: typeof Buffer };
if (typeof globalWithBuffer.Buffer === 'undefined') {
  globalWithBuffer.Buffer = Buffer;
}

import { base64ToBytes, bytesToBase64 } from './base64';
import {
  applyEnhancement,
  clamp,
  clampSettings,
  type EnhanceProgress,
  type EnhanceSettings,
  type PixelImage,
} from './enhance';
import { upscaleDocumentSuperRes } from './deblur';
import {
  deskewImage,
  detectDocumentCorners,
  estimateDocumentSkewAngle,
  warpPerspective,
  type DocumentQuad,
} from './documentScan';
import { AppError } from './errors';
import { buildPdfFromJpeg } from './pdfExport';

/** Longest side allowed into the JS pixel pipeline (px). */
export const MAX_DIMENSION = 2400;

/** Folder inside the app documents directory where cleaned images land. */
export const OUTPUT_DIR_NAME = 'CleanScan';

export interface NormalizedImage {
  uri: string;
  width: number;
  height: number;
}

export interface ProcessedImage {
  uri: string;
  width: number;
  height: number;
  /** Output file size in bytes. */
  bytes: number;
  /** The clamped settings that were actually applied. */
  settings: EnhanceSettings;
}

function outputDir(): string {
  const base = FileSystem.documentDirectory ?? FileSystem.cacheDirectory;
  if (!base) {
    throw new AppError('save-failed', 'No writable storage directory is available.');
  }
  return `${base}${OUTPUT_DIR_NAME}/`;
}

async function ensureOutputDir(): Promise<string> {
  const dir = outputDir();
  try {
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    }
  } catch {
    // getInfoAsync failing usually means "does not exist yet" — try to
    // create it and let any real failure surface from the write itself.
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  }
  return dir;
}

function targetSize(
  width: number,
  height: number,
  maxDimension: number,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxDimension || longest <= 0) return { width, height };
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Convert any picked image to JPEG and downscale it so its longest side
 * is at most `maxDimension` (default 1600). Returns the new file uri and
 * its real dimensions. Throws AppError('decode-failed') on failure.
 */
export async function normalizeImage(
  uri: string,
  maxDimension: number = MAX_DIMENSION,
): Promise<NormalizedImage> {
  if (!uri || typeof uri !== 'string') {
    throw new AppError('no-image-selected');
  }
  try {
    // First pass with no actions: re-encodes to JPEG and reports the
    // real dimensions, which we need before deciding on a resize.
    const probed = await ImageManipulator.manipulateAsync(uri, [], {
      compress: 1,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    const target = targetSize(probed.width, probed.height, maxDimension);
    if (target.width === probed.width && target.height === probed.height) {
      return { uri: probed.uri, width: probed.width, height: probed.height };
    }
    const resized = await ImageManipulator.manipulateAsync(uri, [{ resize: target }], {
      compress: 1,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    return { uri: resized.uri, width: resized.width, height: resized.height };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      'decode-failed',
      error instanceof Error ? error.message : undefined,
    );
  }
}

async function readImageBytes(uri: string): Promise<Uint8Array> {
  if (Platform.OS === 'web') {
    if (uri.startsWith('data:')) {
      const commaIndex = uri.indexOf(',');
      if (commaIndex === -1) {
        throw new Error('Invalid data URI.');
      }
      const header = uri.slice(0, commaIndex);
      const payload = uri.slice(commaIndex + 1);
      if (header.includes(';base64')) {
        return base64ToBytes(payload);
      }
    }
    const response = await fetch(uri);
    if (!response.ok) {
      throw new Error(`Could not load image (${response.status}).`);
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return base64ToBytes(base64);
}

/**
 * Read a JPEG file and decode it to RGBA pixels with jpeg-js.
 * Throws AppError('decode-failed') on corrupt/unreadable data.
 */
export async function decodeJpegToPixels(uri: string): Promise<PixelImage> {
  if (!uri || typeof uri !== 'string') {
    throw new AppError('no-image-selected');
  }
  let bytes: Uint8Array;
  try {
    bytes = await readImageBytes(uri);
  } catch (error) {
    throw new AppError(
      'decode-failed',
      error instanceof Error ? error.message : undefined,
    );
  }
  try {
    const decoded = jpeg.decode(bytes, {
      useTArray: true,
      maxMemoryUsageInMB: 256,
    });
    if (
      !decoded ||
      !Number.isInteger(decoded.width) ||
      !Number.isInteger(decoded.height) ||
      decoded.width <= 0 ||
      decoded.height <= 0 ||
      !decoded.data ||
      decoded.data.length !== decoded.width * decoded.height * 4
    ) {
      throw new Error('Decoded image has invalid dimensions or pixel data.');
    }
    return {
      data: new Uint8ClampedArray(
        decoded.data.buffer,
        decoded.data.byteOffset,
        decoded.data.byteLength,
      ),
      width: decoded.width,
      height: decoded.height,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      'decode-failed',
      error instanceof Error ? error.message : undefined,
    );
  }
}

/**
 * Encode RGBA pixels to a JPEG file in the CleanScan output directory.
 * Returns the file uri and its size in bytes. Default quality 92.
 * Throws AppError('encode-failed') on failure.
 */
export async function encodePixelsToJpeg(
  pixels: PixelImage,
  quality = 92,
): Promise<{ uri: string; bytes: number }> {
  const q = Math.max(1, Math.min(100, Math.round(quality)));
  const fileName = `cleanscan-${Date.now()}.jpg`;
  try {
    const encoded = jpeg.encode(
      {
        data: new Uint8Array(
          pixels.data.buffer,
          pixels.data.byteOffset,
          pixels.data.byteLength,
        ),
        width: pixels.width,
        height: pixels.height,
      },
      q,
    );
    const base64 = bytesToBase64(encoded.data);
    if (Platform.OS === 'web') {
      return {
        uri: `data:image/jpeg;base64,${base64}`,
        bytes: encoded.data.byteLength,
      };
    }
    const dir = await ensureOutputDir();
    const outUri = `${dir}${fileName}`;
    await FileSystem.writeAsStringAsync(outUri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const info = await FileSystem.getInfoAsync(outUri);
    const bytes =
      info.exists && typeof info.size === 'number'
        ? info.size
        : Math.floor((encoded.data.length * 3) / 4);
    return { uri: outUri, bytes };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      'encode-failed',
      error instanceof Error ? error.message : undefined,
    );
  }
}

export type ProcessProgress = (stage: string, fraction: number) => void;

export interface DetectedDocument {
  quad: DocumentQuad;
  confidence: number;
}

/**
 * Detect a document's 4 corners from an image URI.
 * Decodes a fast ~480px copy and maps the detected corners back into
 * `(targetWidth, targetHeight)` pixel coordinates (or `null` when no
 * clear document boundary is detected).
 */
export async function detectDocumentFromUri(
  uri: string,
  targetWidth?: number,
  targetHeight?: number,
): Promise<DetectedDocument | null> {
  if (!uri || typeof uri !== 'string') return null;
  try {
    const normalized = await normalizeImage(uri, 480);
    const pixels = await decodeJpegToPixels(normalized.uri);
    const detected = detectDocumentCorners(pixels);
    if (!detected) return null;

    const outW = targetWidth && targetWidth > 0 ? targetWidth : pixels.width;
    const outH = targetHeight && targetHeight > 0 ? targetHeight : pixels.height;
    const sx = outW / pixels.width;
    const sy = outH / pixels.height;
    const mapPt = (p: { x: number; y: number }) => ({
      x: clamp(Math.round(p.x * sx), 0, outW - 1),
      y: clamp(Math.round(p.y * sy), 0, outH - 1),
    });
    return {
      quad: {
        topLeft: mapPt(detected.quad.topLeft),
        topRight: mapPt(detected.quad.topRight),
        bottomRight: mapPt(detected.quad.bottomRight),
        bottomLeft: mapPt(detected.quad.bottomLeft),
      },
      confidence: detected.confidence,
    };
  } catch {
    return null;
  }
}

/**
 * Perspective-warp and crop an image URI using the 4 document corners
 * (`quad` in the original image's pixel coordinates, or scaled from
 * `(sourceWidth, sourceHeight)` when provided).
 */
export async function warpDocumentFromUri(
  uri: string,
  quad: DocumentQuad,
  sourceWidth?: number,
  sourceHeight?: number,
  maxDimension: number = MAX_DIMENSION,
): Promise<NormalizedImage> {
  if (!uri || typeof uri !== 'string') {
    throw new AppError('no-image-selected');
  }
  const normalized = await normalizeImage(uri, maxDimension);
  const pixels = await decodeJpegToPixels(normalized.uri);

  const refW = sourceWidth && sourceWidth > 0 ? sourceWidth : pixels.width;
  const refH = sourceHeight && sourceHeight > 0 ? sourceHeight : pixels.height;
  const sx = pixels.width / refW;
  const sy = pixels.height / refH;
  const mapPt = (p: { x: number; y: number }) => ({
    x: clamp(p.x * sx, 0, pixels.width - 1),
    y: clamp(p.y * sy, 0, pixels.height - 1),
  });

  const scaledQuad: DocumentQuad = {
    topLeft: mapPt(quad.topLeft),
    topRight: mapPt(quad.topRight),
    bottomRight: mapPt(quad.bottomRight),
    bottomLeft: mapPt(quad.bottomLeft),
  };

  const warped = warpPerspective(pixels, scaledQuad, maxDimension);
  const saved = await encodePixelsToJpeg(warped, 98);
  return {
    uri: saved.uri,
    width: warped.width,
    height: warped.height,
  };
}

/** Optional output controls, wired to the Settings screen. `quality` is
 *  JPEG quality 1–100 (Settings stores it as a 0–1 fraction and the
 *  caller converts); `maxDimension` caps the longest side in px. */
export interface ProcessOptions {
  quality?: number;
  maxDimension?: number;
  /** Optional automatic 4-corner document detection & perspective flatten
   *  before enhancement (off by default when CropScreen already warped). */
  autoCrop?: boolean;
  /** Optional automatic fine rotation/deskew for slightly tilted document photos. */
  autoDeskew?: boolean;
  /** Optional explicit 2x super-resolution for tiny low-res inputs; off by default
   *  to preserve exact original strokes without synthetic interpolation. */
  superRes?: boolean;
}

/**
 * Full pipeline: normalize -> decode -> enhance -> encode.
 * Progress fractions are real stage boundaries:
 *   normalize 0–0.20, decode 0.20–0.35, enhance 0.35–0.85,
 *   encode 0.85–1.0.
 */
export async function processImage(
  uri: string,
  settings: Partial<EnhanceSettings>,
  onProgress?: ProcessProgress,
  options?: ProcessOptions,
): Promise<ProcessedImage> {
  if (!uri || typeof uri !== 'string') {
    throw new AppError('no-image-selected');
  }
  const applied = clampSettings(settings);
  const quality =
    options?.quality != null
      ? Math.max(1, Math.min(100, Math.round(options.quality)))
      : 92;
  const maxDimension =
    options?.maxDimension != null
      ? Math.max(200, Math.min(4000, Math.round(options.maxDimension)))
      : MAX_DIMENSION;
  const report = (stage: string, fraction: number): void => {
    if (!onProgress) return;
    try {
      onProgress(stage, fraction);
    } catch {
      // Progress callbacks must never break processing.
    }
  };

  report('normalize', 0);
  const normalized = await normalizeImage(uri, maxDimension);
  report('normalize', 0.2);

  report('decode', 0.2);
  let pixels = await decodeJpegToPixels(normalized.uri);
  if (Math.max(pixels.width, pixels.height) > maxDimension) {
    throw new AppError('image-too-large');
  }
  let didPerspectiveWarp = false;
  if (options?.autoCrop === true && Math.max(pixels.width, pixels.height) >= 32) {
    const detected = detectDocumentCorners(pixels);
    if (detected) {
      pixels = warpPerspective(pixels, detected.quad, maxDimension);
      didPerspectiveWarp = true;
    }
  }
  if (options?.autoDeskew === true && !didPerspectiveWarp && Math.min(pixels.width, pixels.height) >= 48) {
    const skew = estimateDocumentSkewAngle(pixels);
    if (skew.angleDeg !== 0) {
      pixels = deskewImage(pixels, skew.angleDeg);
    }
  }
  if (options?.superRes === true) {
    const longest = Math.max(pixels.width, pixels.height);
    if (longest >= 32 && longest < 1100) {
      pixels = upscaleDocumentSuperRes(pixels, maxDimension);
    }
  }
  report('decode', 0.35);

  let enhanced: PixelImage;
  try {
    const enhanceProgress: EnhanceProgress = (_stage, f) => {
      report('enhance', 0.35 + 0.5 * f);
    };
    enhanced = applyEnhancement(pixels, applied, enhanceProgress);
  } catch (error) {
    throw new AppError(
      'enhance-failed',
      error instanceof Error ? error.message : undefined,
    );
  }
  report('enhance', 0.85);

  report('encode', 0.85);
  const saved = await encodePixelsToJpeg(enhanced, quality);
  report('done', 1);

  return {
    uri: saved.uri,
    width: enhanced.width,
    height: enhanced.height,
    bytes: saved.bytes,
    settings: applied,
  };
}

export interface PdfExportOptions {
  /** Ensure at least `minLongSide` px (default 2400px, ~300 DPI on A4) using
   *  high-quality bicubic/sharpened upscaling when source resolution is lower. */
  highRes?: boolean;
  minLongSide?: number;
  jpegQuality?: number;
}

/**
 * Export a cleaned JPEG URI to a full-bleed, high-resolution single-page PDF 100% locally.
 * On web returns a `data:application/pdf;base64,...` URI; on native writes a
 * `.pdf` file into the CleanScan directory.
 */
export async function exportImageToPdf(
  uri: string,
  width: number,
  height: number,
  options?: PdfExportOptions,
): Promise<{ uri: string; bytes: number }> {
  if (!uri || typeof uri !== 'string') {
    throw new AppError('no-image-selected');
  }
  try {
    let targetW = Math.max(1, Math.round(width));
    let targetH = Math.max(1, Math.round(height));
    let jpegBytes: Uint8Array;
    const minLongSide = options?.minLongSide ?? 2000;
    const shouldUpscaleForPrint =
      options?.highRes !== false &&
      Math.max(targetW, targetH) >= 64 &&
      Math.max(targetW, targetH) < 1600;

    if (shouldUpscaleForPrint) {
      const pixels = await decodeJpegToPixels(uri);
      const upscaled = upscaleDocumentSuperRes(pixels, Math.max(minLongSide, 2400));
      const hiRes = await encodePixelsToJpeg(upscaled, options?.jpegQuality ?? 96);
      jpegBytes = await readImageBytes(hiRes.uri);
      targetW = upscaled.width;
      targetH = upscaled.height;
    } else {
      jpegBytes = await readImageBytes(uri);
    }

    const pdfBytes = buildPdfFromJpeg(jpegBytes, targetW, targetH);
    const base64 = bytesToBase64(pdfBytes);
    if (Platform.OS === 'web') {
      return {
        uri: `data:application/pdf;base64,${base64}`,
        bytes: pdfBytes.length,
      };
    }
    const dir = await ensureOutputDir();
    const outUri = `${dir}cleanscan-${Date.now()}.pdf`;
    await FileSystem.writeAsStringAsync(outUri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return { uri: outUri, bytes: pdfBytes.length };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      'save-failed',
      error instanceof Error ? error.message : undefined,
    );
  }
}
