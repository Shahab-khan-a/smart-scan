/**
 * Shared types for Clean Scan – Image Scanner & Cleaner.
 *
 * The enhancement engine (src/services/enhance.ts, owned by another agent)
 * consumes EnhanceSettings + ImageAsset and returns a cleaned image file.
 * The UI (src/screens/*, owned by another agent) renders these types.
 * Do not rename fields without updating both owners.
 */

/** An image the user picked or captured, before or after cleaning. */
export interface ImageAsset {
  /** Local file URI (expo-file-system / expo-image-picker URI). */
  uri: string;
  width: number;
  height: number;
  /** File size in bytes, when known. */
  bytes?: number;
  /** MIME type, e.g. 'image/jpeg'. */
  mimeType?: string;
  /** Original file name, when known. */
  fileName?: string;
}

/** Enhancement mode presets. 'original' means: show the source untouched
 *  (before/after comparison), no pixel changes are applied. */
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

/** Named slider presets offered on the Enhance screen. */
export type PresetName =
  | 'auto'
  | 'document'
  | 'photo'
  | 'sharp'
  | 'removeShadows'
  | 'deblur';

/** Per-slider enhancement settings. All sliders are 0–100 except
 *  brightness, which is −100…100. */
export interface EnhanceSettings {
  /** Shadow / uneven-lighting removal strength. */
  shadowRemoval: number;
  /** Sharpening strength (unsharp-mask style). */
  sharpen: number;
  /** Local contrast / clarity strength. */
  clarity: number;
  /** Brightness adjustment, −100 (darker) … 100 (brighter). */
  brightness: number;
  /** Noise reduction strength. */
  denoise: number;
  mode: EnhanceMode;
  preset: PresetName;
}

/** Defaults used when the user opens the Enhance screen with no saved
 *  preference, and the base for every named preset. */
export const defaultEnhanceSettings: EnhanceSettings = {
  shadowRemoval: 60,
  sharpen: 45,
  clarity: 35,
  brightness: 0,
  denoise: 25,
  mode: 'auto',
  preset: 'auto',
};

/** Preset slider values. 'auto' is the same as the defaults. */
export const enhancePresets: Record<PresetName, EnhanceSettings> = {
  auto: { ...defaultEnhanceSettings },
  document: {
    shadowRemoval: 80,
    sharpen: 70,
    clarity: 60,
    brightness: 10,
    denoise: 30,
    mode: 'document',
    preset: 'document',
  },
  photo: {
    shadowRemoval: 40,
    sharpen: 40,
    clarity: 50,
    brightness: 0,
    denoise: 50,
    mode: 'photo',
    preset: 'photo',
  },
  sharp: {
    shadowRemoval: 30,
    sharpen: 90,
    clarity: 70,
    brightness: 0,
    denoise: 20,
    mode: 'sharp',
    preset: 'sharp',
  },
  removeShadows: {
    shadowRemoval: 100,
    sharpen: 50,
    clarity: 50,
    brightness: 10,
    denoise: 40,
    mode: 'document',
    preset: 'removeShadows',
  },
  deblur: {
    shadowRemoval: 20,
    sharpen: 100,
    clarity: 80,
    brightness: 0,
    denoise: 20,
    mode: 'sharp',
    preset: 'deblur',
  },
};

/** Stages reported by the enhancement engine while it works.
 *  Progress bars must be driven by these real stages, never by a timer. */
export type ProcessingStage =
  | 'idle'
  | 'loading'
  | 'decoding'
  | 'shadowRemoval'
  | 'sharpening'
  | 'denoising'
  | 'encoding'
  | 'saving'
  | 'done'
  | 'error';

/** One completed clean-up, kept in history. */
export interface HistoryItem {
  id: string;
  createdAt: number;
  /** Cleaned output image. */
  outputUri: string;
  /** Source image the user started from. */
  originalUri: string;
  outputName: string;
  width: number;
  height: number;
  bytes: number;
  settings: EnhanceSettings;
  /** Optional thumbnail URI (may equal outputUri). */
  thumbnailUri?: string;
}
