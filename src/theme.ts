import { useContext } from 'react';
import { useColorScheme } from 'react-native';

import { SettingsContext } from './store/AppContext';

/**
 * Modern Cobalt Indigo & Midnight Slate theme for Clean Scan.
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
  primary: '#4F46E5',
  onPrimary: '#FFFFFF',
  primaryContainer: '#E0E7FF',
  onPrimaryContainer: '#1E1B4B',
  secondary: '#0EA5E9',
  secondaryContainer: '#E0F2FE',
  onSurface: '#0F172A',
  onSurfaceVariant: '#64748B',
  onBackground: '#0F172A',
  outline: '#E2E8F0',
  errorContainer: '#FEE2E2',
  background: '#F6F8FC',
  surface: '#FFFFFF',
  surfaceVariant: '#EEF2F8',
  text: '#0F172A',
  textSecondary: '#64748B',
  border: '#E2E8F0',
  error: '#DC2626',
  success: '#10B981',
  warning: '#D97706',
};

export const darkColors: ThemeColors = {
  primary: '#6366F1',
  onPrimary: '#FFFFFF',
  primaryContainer: '#1E2749',
  onPrimaryContainer: '#C7D2FE',
  secondary: '#38BDF8',
  secondaryContainer: '#0C2D48',
  onSurface: '#F1F5F9',
  onSurfaceVariant: '#94A3B8',
  onBackground: '#F1F5F9',
  outline: '#24314D',
  errorContainer: '#4C1D24',
  background: '#0B1120',
  surface: '#131C31',
  surfaceVariant: '#1C2742',
  text: '#F1F5F9',
  textSecondary: '#94A3B8',
  border: '#24314D',
  error: '#F87171',
  success: '#34D399',
  warning: '#FBBF24',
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
