/**
 * Base64 <-> bytes helpers with no dependencies.
 *
 * Kept dependency-free on purpose: React Native (Hermes) has no global
 * `Buffer` unless a polyfill is added, and jpeg-js works on plain
 * Uint8Array, so the image pipeline must not rely on Node's Buffer.
 * Pure functions, unit-testable in Node.
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const REVERSE: Record<string, number> = {};
for (let i = 0; i < ALPHABET.length; i++) REVERSE[ALPHABET[i]] = i;

/** Encode bytes to a base64 string (no line breaks). */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += ALPHABET[b0 >> 2];
    out += ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < bytes.length ? ALPHABET[b2 & 0x3f] : '=';
  }
  return out;
}

/** Decode a base64 string to bytes. Throws on malformed input. */
export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[\r\n\s]/g, '');
  if (clean.length % 4 !== 0) {
    throw new Error('Invalid base64: length must be a multiple of 4.');
  }
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length / 4) * 3 - padding);
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = REVERSE[clean[i]];
    const c1 = REVERSE[clean[i + 1]];
    const c2 = clean[i + 2] === '=' ? 0 : REVERSE[clean[i + 2]];
    const c3 = clean[i + 3] === '=' ? 0 : REVERSE[clean[i + 3]];
    if (c0 === undefined || c1 === undefined || c2 === undefined || c3 === undefined) {
      throw new Error('Invalid base64: unexpected character.');
    }
    out[o++] = (c0 << 2) | (c1 >> 4);
    if (clean[i + 2] !== '=') out[o++] = ((c1 & 0x0f) << 4) | (c2 >> 2);
    if (clean[i + 3] !== '=') out[o++] = ((c2 & 0x03) << 6) | c3;
  }
  return out;
}
