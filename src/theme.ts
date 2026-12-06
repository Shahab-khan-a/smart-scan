import { useContext } from 'react';
import { useColorScheme } from 'react-native';

import { SettingsContext } from './store/AppContext';

/**
 * Sunny Yellow & Charcoal Ink theme for Clean Scan.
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
  primary: '#FACC15',
  onPrimary: '#18181B',
  primaryContainer: '#FEF9C3',
  onPrimaryContainer: '#713F12',
  secondary: '#CA8A04',
  secondaryContainer: '#FEFCE8',
  onSurface: '#18181B',
  onSurfaceVariant: '#71717A',
  onBackground: '#18181B',
  outline: '#EFEBD6',
  errorContainer: '#FEE2E2',
  background: '#FFFDF7',
  surface: '#FFFFFF',
  surfaceVariant: '#FEFCE8',
  text: '#18181B',
  textSecondary: '#71717A',
  border: '#EFEBD6',
  error: '#DC2626',
  success: '#16A34A',
  warning: '#EAB308',
};

export const darkColors: ThemeColors = {
  primary: '#FACC15',
  onPrimary: '#18181B',
  primaryContainer: '#362F09',
  onPrimaryContainer: '#FEF08A',
  secondary: '#FDE047',
  secondaryContainer: '#2A250C',
  onSurface: '#FAFAFA',
  onSurfaceVariant: '#A1A1AA',
  onBackground: '#FAFAFA',
  outline: '#2E2E36',
  errorContainer: '#4C1D24',
  background: '#111113',
  surface: '#1A1A1E',
  surfaceVariant: '#25252B',
  text: '#FAFAFA',
  textSecondary: '#A1A1AA',
  border: '#2E2E36',
  error: '#F87171',
  success: '#4ADE80',
  warning: '#FACC15',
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
