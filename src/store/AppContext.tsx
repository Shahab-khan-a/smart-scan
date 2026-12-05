import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { EnhanceSettings, HistoryItem } from '../types';
import { defaultEnhanceSettings } from '../types';
import {
  addHistoryItem,
  clearHistory as clearHistoryStore,
  loadHistory,
  removeHistoryItem,
  renameHistoryItem,
} from '../services/historyStore';

/**
 * App-wide state: cleaned-image history and user settings.
 *
 * History and settings are persisted with AsyncStorage (Expo Go compatible,
 * no extra native setup). History records live in historyStore.ts; the
 * provider below is the in-memory cache screens consume. If a read or
 * write fails, the app keeps working in memory and never blocks cleaning.
 */

export interface Settings {
  theme: 'light' | 'dark' | 'system';
  /** Last-used enhancement settings (restored on the Enhance screen). */
  lastEnhanceSettings: EnhanceSettings;
  /** JPEG output quality, 0.5–1.0. */
  outputQuality: number;
  /** Longest side (px) of the cleaned output; larger images are scaled
   *  down before processing. 1600 balances quality against memory. */
  maxOutputDimension: number;
  /** Save cleaned images to the device photo library automatically. */
  autoSaveToGallery: boolean;
  hasSeenOnboarding: boolean;
}

const SETTINGS_STORAGE_KEY = '@cleanscan/settings/v1';
const MAX_HISTORY_ITEMS = 200;

export const defaultSettings: Settings = {
  theme: 'system',
  lastEnhanceSettings: defaultEnhanceSettings,
  outputQuality: 0.92,
  maxOutputDimension: 2400,
  autoSaveToGallery: false,
  hasSeenOnboarding: false,
};

/* ------------------------------------------------------------------ */
/* History                                                             */
/* ------------------------------------------------------------------ */

export interface HistoryContextValue {
  history: HistoryItem[];
  isLoaded: boolean;
  addHistory: (
    item: Omit<HistoryItem, 'id' | 'createdAt'> & {
      id?: string;
      createdAt?: number;
    },
  ) => Promise<HistoryItem>;
  removeHistory: (id: string) => Promise<void>;
  clearHistory: () => Promise<void>;
  renameHistory: (id: string, newName: string) => Promise<void>;
}

const noopHistory: HistoryContextValue = {
  history: [],
  isLoaded: false,
  addHistory: async (item) => ({
    ...item,
    id: item.id ?? `history-${Date.now()}`,
    createdAt: item.createdAt ?? Date.now(),
  }),
  removeHistory: async () => undefined,
  clearHistory: async () => undefined,
  renameHistory: async () => undefined,
};

export const HistoryContext =
  createContext<HistoryContextValue>(noopHistory);

export function HistoryProvider({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadHistory()
      .then((items) => {
        if (!cancelled) {
          setHistory(items);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const addHistory = useCallback<HistoryContextValue['addHistory']>(
    async (item) => {
      const fullItem = await addHistoryItem(item);
      setHistory((prev) => [fullItem, ...prev].slice(0, MAX_HISTORY_ITEMS));
      return fullItem;
    },
    [],
  );

  const removeHistory = useCallback(async (id: string) => {
    await removeHistoryItem(id);
    setHistory((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearHistory = useCallback(async () => {
    await clearHistoryStore();
    setHistory([]);
  }, []);

  const renameHistory = useCallback(async (id: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) {
      return;
    }
    await renameHistoryItem(id, trimmed);
    setHistory((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, outputName: trimmed } : item,
      ),
    );
  }, []);

  const value = useMemo<HistoryContextValue>(
    () => ({
      history,
      isLoaded,
      addHistory,
      removeHistory,
      clearHistory,
      renameHistory,
    }),
    [history, isLoaded, addHistory, removeHistory, clearHistory, renameHistory],
  );

  return (
    <HistoryContext.Provider value={value}>{children}</HistoryContext.Provider>
  );
}

export function useHistory(): HistoryContextValue {
  return useContext(HistoryContext);
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export interface SettingsContextValue {
  settings: Settings;
  isLoaded: boolean;
  updateSettings: (patch: Partial<Settings>) => void;
  updateEnhanceSettings: (patch: Partial<EnhanceSettings>) => void;
  markOnboardingSeen: () => void;
}

const noopSettings: SettingsContextValue = {
  settings: defaultSettings,
  isLoaded: false,
  updateSettings: () => undefined,
  updateEnhanceSettings: () => undefined,
  markOnboardingSeen: () => undefined,
};

export const SettingsContext =
  createContext<SettingsContextValue>(noopSettings);

export function SettingsProvider({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [isLoaded, setIsLoaded] = useState(false);
  const loadedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(SETTINGS_STORAGE_KEY)
      .then((raw) => {
        if (cancelled || !raw) {
          return;
        }
        try {
          const parsed: unknown = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            setSettings({
              ...defaultSettings,
              ...(parsed as Partial<Settings>),
              lastEnhanceSettings: {
                ...defaultEnhanceSettings,
                ...((parsed as Partial<Settings>).lastEnhanceSettings ?? {}),
              },
            });
          }
        } catch {
          // Corrupt stored settings: keep defaults rather than crash.
        }
      })
      .catch(() => {
        // Storage unavailable: keep working with defaults.
      })
      .finally(() => {
        if (!cancelled) {
          loadedRef.current = true;
          setIsLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!loadedRef.current) {
      return;
    }
    AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings)).catch(
      () => {
        // Storage write failed: in-memory settings still work.
      },
    );
  }, [settings]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const updateEnhanceSettings = useCallback(
    (patch: Partial<EnhanceSettings>) => {
      setSettings((prev) => ({
        ...prev,
        lastEnhanceSettings: { ...prev.lastEnhanceSettings, ...patch },
      }));
    },
    [],
  );

  const markOnboardingSeen = useCallback(() => {
    setSettings((prev) => ({ ...prev, hasSeenOnboarding: true }));
  }, []);

  const value = useMemo<SettingsContextValue>(
    () => ({
      settings,
      isLoaded,
      updateSettings,
      updateEnhanceSettings,
      markOnboardingSeen,
    }),
    [settings, isLoaded, updateSettings, updateEnhanceSettings, markOnboardingSeen],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  return useContext(SettingsContext);
}
