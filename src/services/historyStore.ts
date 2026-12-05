/**
 * History persistence for Clean Scan.
 *
 * HistoryItem records are stored as JSON in AsyncStorage (Expo Go
 * compatible, no extra native setup). The actual image files live in the
 * CleanScan folder managed by fileManager.ts — history only keeps URIs.
 *
 * The AppContext HistoryProvider is the normal way screens read/write
 * history; this module is the storage layer underneath it, and is also
 * usable directly (e.g. in tests or background cleanup). Deleting a
 * history item also deletes its output file when it still exists.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { HistoryItem } from '../types';
import { deleteFile } from './fileManager';

export const HISTORY_STORAGE_KEY = '@cleanscan/history/v1';
export const MAX_HISTORY_ITEMS = 200;

/** Load all history items, newest first. Returns [] on any failure
 *  (including corrupt stored JSON) rather than throwing. */
export async function loadHistory(): Promise<HistoryItem[]> {
  try {
    const raw = await AsyncStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed as HistoryItem[];
  } catch {
    return [];
  }
}

/** Persist the full history list. */
export async function saveHistory(items: HistoryItem[]): Promise<void> {
  await AsyncStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items));
}

/** Add one item to the front of history (newest first), capped at
 *  MAX_HISTORY_ITEMS. Returns the stored item with id/createdAt filled. */
export async function addHistoryItem(
  item: Omit<HistoryItem, 'id' | 'createdAt'> & {
    id?: string;
    createdAt?: number;
  },
): Promise<HistoryItem> {
  const fullItem: HistoryItem = {
    ...item,
    id:
      item.id ??
      `history-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: item.createdAt ?? Date.now(),
  };
  const prev = await loadHistory();
  const next = [fullItem, ...prev].slice(0, MAX_HISTORY_ITEMS);
  await saveHistory(next);
  return fullItem;
}

/** Remove one item by id. Also deletes its output file when present.
 *  The original image is never deleted — it belongs to the user. */
export async function removeHistoryItem(id: string): Promise<void> {
  const prev = await loadHistory();
  const target = prev.find((item) => item.id === id);
  const next = prev.filter((item) => item.id !== id);
  await saveHistory(next);
  if (target?.outputUri) {
    await deleteFile(target.outputUri).catch(() => {
      // File already gone: history removal still succeeded.
    });
  }
}

/** Remove every history item and delete all their output files. */
export async function clearHistory(): Promise<void> {
  const prev = await loadHistory();
  await saveHistory([]);
  await Promise.all(
    prev.map((item) =>
      item.outputUri
        ? deleteFile(item.outputUri).catch(() => undefined)
        : Promise.resolve(),
    ),
  );
}

/** Rename a history item's display name. No-op for a blank name. */
export async function renameHistoryItem(
  id: string,
  newName: string,
): Promise<void> {
  const trimmed = newName.trim();
  if (!trimmed) {
    return;
  }
  const prev = await loadHistory();
  const next = prev.map((item) =>
    item.id === id ? { ...item, outputName: trimmed } : item,
  );
  await saveHistory(next);
}
