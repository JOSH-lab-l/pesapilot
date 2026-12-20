import { useCallback, useEffect, useState } from 'react';
import { db } from '../db/database';
import type { ThemePreference } from '../types/models';
import {
  applyThemePreference,
  getStoredThemePreference,
  normalizeThemePreference,
  setStoredThemePreference,
  subscribeToSystemTheme,
} from '../utils/theme';

export function useTheme(persistedTheme?: ThemePreference) {
  const [preference, setPreferenceState] = useState<ThemePreference>(() =>
    getStoredThemePreference()
  );
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() =>
    applyThemePreference(getStoredThemePreference())
  );

  // Sync with IndexedDB persisted preference if present (e.g., after backup restore)
  useEffect(() => {
    if (!persistedTheme) return;
    const normalized = normalizeThemePreference(persistedTheme);
    setPreferenceState((current) => {
      if (current === normalized) return current;
      setStoredThemePreference(normalized);
      return normalized;
    });
  }, [persistedTheme]);

  // Apply theme immediately whenever preference changes and listen for OS changes in system mode
  useEffect(() => {
    setResolvedTheme(applyThemePreference(preference));
    if (preference !== 'system') return;
    return subscribeToSystemTheme(() => {
      setResolvedTheme(applyThemePreference('system'));
    });
  }, [preference]);

  const setTheme = useCallback(async (next: ThemePreference) => {
    const normalized = normalizeThemePreference(next);
    setStoredThemePreference(normalized);
    setPreferenceState(normalized);
    setResolvedTheme(applyThemePreference(normalized));

    try {
      const existing = await db.settings.get('app_settings');
      if (existing) {
        await db.settings.put({
          ...existing,
          preferences: {
            ...existing.preferences,
            theme: normalized,
          },
        });
      }
    } catch {
      // localStorage remains updated even if IndexedDB is temporarily busy
    }
  }, []);

  return {
    themePreference: preference,
    resolvedTheme,
    setTheme,
  };
}
