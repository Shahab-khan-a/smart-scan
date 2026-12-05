/**
 * File management for Clean Scan.
 *
 * All cleaned images live under a "CleanScan" folder inside the app's
 * document directory (expo-file-system). Nothing is uploaded anywhere:
 * processing and storage are on-device only.
 *
 * Owned by the scaffold agent. The enhancement engine (enhance.ts) writes
 * its output through saveCleanedImage(); the UI agent reads via these
 * helpers. Do not move the folder or change the naming scheme without
 * updating HistoryItem URIs stored in historyStore.
 */
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

import { AppError } from './errors';

export const CLEAN_SCAN_DIR_NAME = 'CleanScan';

/** Absolute URI of the CleanScan folder (created on first use). */
export function getCleanScanDir(): string {
  const base = FileSystem.documentDirectory;
  if (!base) {
    throw new AppError('save-failed', 'Storage is not available on this device.');
  }
  return `${base}${CLEAN_SCAN_DIR_NAME}/`;
}

/** Ensure the CleanScan folder exists. Safe to call repeatedly. */
export async function ensureCleanScanDir(): Promise<string> {
  const dir = getCleanScanDir();
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  }
  return dir;
}

/** Build a unique file name for a cleaned image, e.g.
 *  "clean-scan-20261201-143210-a1b2c3.jpg". */
export function buildOutputFileName(extension: 'jpg' | 'png' = 'jpg'): string {
  const now = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const random = Math.random().toString(36).slice(2, 8);
  return `clean-scan-${stamp}-${random}.${extension}`;
}

/**
 * Save a cleaned image from a base64 string into the CleanScan folder.
 * Returns the file URI of the saved image.
 */
export async function saveBase64Image(
  base64: string,
  fileName: string = buildOutputFileName('jpg'),
): Promise<string> {
  if (Platform.OS === 'web') {
    return `data:image/jpeg;base64,${base64}`;
  }
  const dir = await ensureCleanScanDir();
  const uri = `${dir}${fileName}`;
  try {
    await FileSystem.writeAsStringAsync(uri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
  } catch {
    throw new AppError('save-failed');
  }
  return uri;
}

/**
 * Copy an existing image file (e.g. an expo-image-manipulator result)
 * into the CleanScan folder. Returns the new file URI.
 */
export async function copyIntoCleanScanDir(
  sourceUri: string,
  fileName: string = buildOutputFileName('jpg'),
): Promise<string> {
  if (Platform.OS === 'web') {
    return sourceUri;
  }
  const dir = await ensureCleanScanDir();
  const uri = `${dir}${fileName}`;
  try {
    await FileSystem.copyAsync({ from: sourceUri, to: uri });
  } catch {
    throw new AppError('save-failed');
  }
  return uri;
}

/** File size in bytes. Returns 0 when the file does not exist. */
export async function getFileSize(uri: string): Promise<number> {
  if (Platform.OS === 'web') {
    if (uri.startsWith('data:')) {
      const comma = uri.indexOf(',');
      if (comma !== -1) {
        return Math.floor(((uri.length - comma - 1) * 3) / 4);
      }
    }
    return 0;
  }
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists && typeof info.size === 'number' ? info.size : 0;
  } catch {
    return 0;
  }
}

/** True when the file at `uri` exists. */
export async function fileExists(uri: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    return uri.startsWith('data:') || uri.startsWith('blob:');
  }
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists;
  } catch {
    return false;
  }
}

/** Delete a file. Does nothing when it does not exist. */
export async function deleteFile(uri: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (uri.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(uri);
    }
    return;
  }
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    throw new AppError('save-failed', 'The image could not be deleted.');
  }
}

/** List all files currently in the CleanScan folder (absolute URIs). */
export async function listCleanScanFiles(): Promise<string[]> {
  if (Platform.OS === 'web') {
    return [];
  }
  const dir = await ensureCleanScanDir();
  try {
    const names = await FileSystem.readDirectoryAsync(dir);
    return names.map((name) => `${dir}${name}`);
  } catch {
    return [];
  }
}
