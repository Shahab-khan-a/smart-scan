/**
 * Minimal typings for `jpeg-js` (0.4.4), which ships no bundled types
 * and has no @types package in this project. Kept to the two functions
 * the engine uses, matching the library's real behaviour: decode returns
 * RGBA bytes, encode takes RGBA bytes.
 */
declare module 'jpeg-js' {
  export interface JpegDecodeResult {
    data: Uint8Array;
    width: number;
    height: number;
  }
  export interface JpegEncodeResult {
    data: Uint8Array;
  }
  export interface JpegDecodeOptions {
    maxMemoryUsageInMB?: number;
    maxResolutionInMP?: number;
    formatAsRGBA?: boolean;
    useTArray?: boolean;
  }
  export function decode(
    jpegData: Uint8Array,
    options?: JpegDecodeOptions,
  ): JpegDecodeResult;
  export function encode(
    imageData: { data: Uint8Array; width: number; height: number },
    quality?: number,
  ): JpegEncodeResult;
  const jpeg: {
    decode: typeof decode;
    encode: typeof encode;
  };
  export default jpeg;
}
