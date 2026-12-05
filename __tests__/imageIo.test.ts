/**
 * Tests for the React Native side of the pipeline (src/services/imageIo.ts)
 * and the dependency-free base64 helpers (src/services/base64.ts).
 *
 * The Expo / native modules are mocked here — these tests check the
 * wiring (validation, sizing, progress mapping, error codes), not the
 * native modules themselves. The pixel math is covered by enhance.test.ts.
 */

import { AppError } from '../src/services/errors';

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  cacheDirectory: 'file:///cache/',
  EncodingType: { Base64: 'base64' },
  readAsStringAsync: jest.fn(),
  writeAsStringAsync: jest.fn(),
  getInfoAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(),
}));

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
  manipulateAsync: jest.fn(),
}));

jest.mock(
  'jpeg-js',
  () => ({
    __esModule: true,
    default: { decode: jest.fn(), encode: jest.fn() },
    decode: jest.fn(),
    encode: jest.fn(),
  }),
  { virtual: true },
);

import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import jpeg from 'jpeg-js';

import { base64ToBytes, bytesToBase64 } from '../src/services/base64';
import {
  decodeJpegToPixels,
  encodePixelsToJpeg,
  MAX_DIMENSION,
  normalizeImage,
  processImage,
} from '../src/services/imageIo';

const mockFs = FileSystem as unknown as Record<string, jest.Mock>;
const mockManip = ImageManipulator as unknown as Record<string, jest.Mock>;
const mockJpeg = jpeg as unknown as Record<string, jest.Mock>;

beforeEach(() => {
  jest.clearAllMocks();
  mockFs.getInfoAsync.mockResolvedValue({ exists: false });
  mockFs.makeDirectoryAsync.mockResolvedValue(undefined);
  mockFs.writeAsStringAsync.mockResolvedValue(undefined);
});

describe('base64 helpers', () => {
  it('round-trips arbitrary bytes', () => {
    const bytes = new Uint8Array([0, 1, 2, 127, 128, 200, 255, 34, 56, 78, 90]);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });

  it('round-trips an empty array and handles padding lengths', () => {
    expect(bytesToBase64(new Uint8Array([]))).toBe('');
    expect(base64ToBytes('')).toEqual(new Uint8Array([]));
    for (const len of [1, 2, 3, 4, 5, 100]) {
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) bytes[i] = (i * 37 + 11) % 256;
      expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
    }
  });

  it('matches the known encoding of "Man"', () => {
    expect(bytesToBase64(new Uint8Array([77, 97, 110]))).toBe('TWFu');
    expect(base64ToBytes('TWFu')).toEqual(new Uint8Array([77, 97, 110]));
  });

  it('throws on malformed base64', () => {
    expect(() => base64ToBytes('abc')).toThrow(/Invalid base64/);
    expect(() => base64ToBytes('!!!!')).toThrow(/Invalid base64/);
  });
});

describe('normalizeImage', () => {
  it('downscales a large image so its longest side is MAX_DIMENSION', async () => {
    mockManip.manipulateAsync
      .mockResolvedValueOnce({ uri: 'file:///probe.jpg', width: 3200, height: 2400 })
      .mockResolvedValueOnce({ uri: 'file:///small.jpg', width: 1600, height: 1200 });
    const out = await normalizeImage('file:///big.jpg');
    expect(out).toEqual({ uri: 'file:///small.jpg', width: 1600, height: 1200 });
    expect(mockManip.manipulateAsync).toHaveBeenCalledTimes(2);
    expect(mockManip.manipulateAsync.mock.calls[1][1]).toEqual([
      { resize: { width: 1600, height: 1200 } },
    ]);
  });

  it('keeps an already-small image at its own size', async () => {
    mockManip.manipulateAsync.mockResolvedValueOnce({
      uri: 'file:///probe.jpg',
      width: 800,
      height: 600,
    });
    const out = await normalizeImage('file:///small.jpg');
    expect(out).toEqual({ uri: 'file:///probe.jpg', width: 800, height: 600 });
    expect(mockManip.manipulateAsync).toHaveBeenCalledTimes(1);
  });

  it('rejects an empty uri with no-image-selected', async () => {
    await expect(normalizeImage('')).rejects.toMatchObject({
      code: 'no-image-selected',
    });
    expect(mockManip.manipulateAsync).not.toHaveBeenCalled();
  });
});

describe('decodeJpegToPixels / encodePixelsToJpeg', () => {
  it('decodes base64 JPEG bytes to RGBA pixels', async () => {
    const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 9, 9, 9, 255]);
    mockFs.readAsStringAsync.mockResolvedValueOnce(bytesToBase64(new Uint8Array([1, 2, 3])));
    mockJpeg.decode.mockReturnValueOnce({ data: rgba, width: 2, height: 2 });
    const out = await decodeJpegToPixels('file:///a.jpg');
    expect(out.width).toBe(2);
    expect(out.height).toBe(2);
    expect(Array.from(out.data)).toEqual(Array.from(rgba));
  });

  it('throws decode-failed when jpeg-js rejects the data', async () => {
    mockFs.readAsStringAsync.mockResolvedValueOnce(bytesToBase64(new Uint8Array([1, 2, 3])));
    mockJpeg.decode.mockImplementationOnce(() => {
      throw new Error('bad jpeg');
    });
    await expect(decodeJpegToPixels('file:///a.jpg')).rejects.toMatchObject({
      code: 'decode-failed',
    });
  });

  it('encodes pixels to a JPEG file inside the CleanScan folder', async () => {
    mockJpeg.encode.mockReturnValueOnce({ data: new Uint8Array([9, 9, 9, 9]) });
    mockFs.getInfoAsync.mockResolvedValueOnce({ exists: false });
    mockFs.getInfoAsync.mockResolvedValueOnce({ exists: true, size: 1234 });
    const out = await encodePixelsToJpeg({
      data: new Uint8ClampedArray([255, 0, 0, 255]),
      width: 1,
      height: 1,
    });
    expect(out.uri).toMatch(/^file:\/\/\/docs\/CleanScan\/cleanscan-\d+\.jpg$/);
    expect(out.bytes).toBe(1234);
    expect(mockFs.writeAsStringAsync).toHaveBeenCalledTimes(1);
  });
});

describe('processImage', () => {
  it('rejects an empty uri before touching any native module', async () => {
    await expect(processImage('', { mode: 'auto' })).rejects.toBeInstanceOf(AppError);
    await expect(processImage('', { mode: 'auto' })).rejects.toMatchObject({
      code: 'no-image-selected',
    });
    expect(mockManip.manipulateAsync).not.toHaveBeenCalled();
  });

  it('runs the full mocked pipeline and reports increasing progress', async () => {
    mockManip.manipulateAsync.mockResolvedValueOnce({
      uri: 'file:///probe.jpg',
      width: 2,
      height: 2,
    });
    mockFs.readAsStringAsync.mockResolvedValueOnce(bytesToBase64(new Uint8Array([1, 2, 3])));
    const rgba = new Uint8Array([
      200, 200, 200, 255, 210, 210, 210, 255, 190, 190, 190, 255, 205, 205, 205, 255,
    ]);
    mockJpeg.decode.mockReturnValueOnce({ data: rgba, width: 2, height: 2 });
    mockJpeg.encode.mockReturnValueOnce({ data: new Uint8Array([7, 7, 7]) });
    mockFs.getInfoAsync.mockResolvedValueOnce({ exists: false });
    mockFs.getInfoAsync.mockResolvedValueOnce({ exists: true, size: 777 });

    const fractions: number[] = [];
    const out = await processImage(
      'file:///in.jpg',
      { mode: 'auto', shadowRemoval: 60, sharpen: 45, clarity: 35, brightness: 0, denoise: 25 },
      (_stage, f) => fractions.push(f),
    );
    expect(out.width).toBe(2);
    expect(out.height).toBe(2);
    expect(out.bytes).toBe(777);
    expect(out.settings.shadowRemoval).toBe(60);
    expect(fractions[0]).toBe(0);
    expect(fractions[fractions.length - 1]).toBe(1);
    for (let i = 1; i < fractions.length; i++) {
      expect(fractions[i]).toBeGreaterThanOrEqual(fractions[i - 1]);
    }
    expect(MAX_DIMENSION).toBe(1600);
  });

  it('honours Settings quality and max dimension options', async () => {
    mockManip.manipulateAsync
      .mockResolvedValueOnce({ uri: 'file:///probe.jpg', width: 2400, height: 1800 })
      .mockResolvedValueOnce({ uri: 'file:///small.jpg', width: 1200, height: 900 });
    mockFs.readAsStringAsync.mockResolvedValueOnce(bytesToBase64(new Uint8Array([1, 2, 3])));
    const rgba = new Uint8Array([
      200, 200, 200, 255, 210, 210, 210, 255, 190, 190, 190, 255, 205, 205, 205, 255,
    ]);
    mockJpeg.decode.mockReturnValueOnce({ data: rgba, width: 2, height: 2 });
    mockJpeg.encode.mockReturnValueOnce({ data: new Uint8Array([7, 7, 7]) });
    mockFs.getInfoAsync.mockResolvedValueOnce({ exists: false });
    mockFs.getInfoAsync.mockResolvedValueOnce({ exists: true, size: 555 });

    const out = await processImage(
      'file:///in.jpg',
      { mode: 'auto' },
      undefined,
      { quality: 85, maxDimension: 1200 },
    );
    expect(out.bytes).toBe(555);
    expect(mockManip.manipulateAsync.mock.calls[1][1]).toEqual([
      { resize: { width: 1200, height: 900 } },
    ]);
    expect(mockJpeg.encode.mock.calls[0][1]).toBe(85);
  });
});
