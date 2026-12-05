import { useContext } from 'react';
import { useColorScheme } from 'react-native';

import { SettingsContext } from './store/AppContext';

/**
 * Material 3 theme for Clean Scan – Image Scanner & Cleaner.
 * Clean, minimal, no gradients. Teal/green accent: light primary #0F766E,
 * dark primary #2DD4BF. Deliberately NOT the PDF app's blue.
 */

export interface ThemeColors {
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;
  secondary: string;
  secondaryContainer: string;
  background: string;
  surface: string;
  surfaceVariant: string;
  text: string;
  textSecondary: string;
  // Material 3 aliases used by screens (same values as text/border tokens)
  onSurface: string;
  onSurfaceVariant: string;
  onBackground: string;
  outline: string;
  errorContainer: string;
  border: string;
  error: string;
  success: string;
  warning: string;
}

export const lightColors: ThemeColors = {
  primary: '#0F766E',
  onPrimary: '#FFFFFF',
  primaryContainer: '#CCFBF1',
  onPrimaryContainer: '#042F2E',
  secondary: '#059669',
  secondaryContainer: '#D1FAE5',
  onSurface: '#1C2B2A',
  onSurfaceVariant: '#5F6F6D',
  onBackground: '#1C2B2A',
  outline: '#D3DEDD',
  errorContainer: '#FCE8E6',
  background: '#F7FAF9',
  surface: '#FFFFFF',
  surfaceVariant: '#EDF2F1',
  text: '#1C2B2A',
  textSecondary: '#5F6F6D',
  border: '#D3DEDD',
  error: '#B3261E',
  success: '#0F766E',
  warning: '#E37400',
};

export const darkColors: ThemeColors = {
  primary: '#2DD4BF',
  onPrimary: '#042F2E',
  primaryContainer: '#134E4A',
  onPrimaryContainer: '#CCFBF1',
  secondary: '#34D399',
  secondaryContainer: '#064E3B',
  onSurface: '#E6F0EE',
  onSurfaceVariant: '#9AA8A6',
  onBackground: '#E6F0EE',
  outline: '#3A4A48',
  errorContainer: '#5C2B29',
  background: '#0F1A19',
  surface: '#1A2B29',
  surfaceVariant: '#243936',
  text: '#E6F0EE',
  textSecondary: '#9AA8A6',
  border: '#3A4A48',
  error: '#F2B8B5',
  success: '#2DD4BF',
  warning: '#FDD663',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  full: 999,
} as const;

export const typography = {
  display: { fontSize: 32, fontWeight: '700' as const, lineHeight: 40 },
  headline: { fontSize: 24, fontWeight: '700' as const, lineHeight: 32 },
  title: { fontSize: 20, fontWeight: '600' as const, lineHeight: 28 },
  subtitle: { fontSize: 16, fontWeight: '600' as const, lineHeight: 24 },
  body: { fontSize: 16, fontWeight: '400' as const, lineHeight: 24 },
  bodySmall: { fontSize: 14, fontWeight: '400' as const, lineHeight: 20 },
  label: { fontSize: 14, fontWeight: '600' as const, lineHeight: 20 },
  caption: { fontSize: 12, fontWeight: '400' as const, lineHeight: 16 },
} as const;

export const shadows = {
  small: {
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  medium: {
    elevation: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
  },
  large: {
    elevation: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
  },
} as const;

export interface Theme {
  isDark: boolean;
  colors: ThemeColors;
  spacing: typeof spacing;
  radius: typeof radius;
  typography: typeof typography;
  shadows: typeof shadows;
}

/**
 * Theme hook. Follows the system colour scheme via useColorScheme, unless
 * the user picked an explicit light/dark theme in Settings (theme: 'system'
 * follows the device). Safe to call outside a SettingsProvider: it falls
 * back to the provider's default settings ('system').
 */
export function useTheme(): Theme {
  const systemScheme = useColorScheme();
  const { settings } = useContext(SettingsContext);

  const resolvedScheme =
    settings.theme === 'system' ? systemScheme : settings.theme;
  const isDark = resolvedScheme === 'dark';

  return {
    isDark,
    colors: isDark ? darkColors : lightColors,
    spacing,
    radius,
    typography,
    shadows,
  };
}
