// SplashScreen — logo, app name, fade/slide animation, then routes onward.
// Navigates to Onboarding on first launch, otherwise Home, after ~1.2s.
// Reads the persisted flag from useSettings(); every access is guarded so a
// missing/differently-shaped settings store falls back to Onboarding.
// (Unlike the scaffold stub, this does NOT mark onboarding seen here —
// Onboarding marks it seen only when the user finishes or skips it.)
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../theme';
import { useSettings } from '../store/AppContext';
import type { SplashScreenProps } from '../navigation/types';

export default function SplashScreen({ navigation }: SplashScreenProps): React.JSX.Element {
  const { colors } = useTheme();
  const settingsStore: any = useSettings?.() ?? {};
  const settings = settingsStore.settings ?? settingsStore ?? {};
  const fade = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(24)).current;
  const done = useRef(false);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(slide, { toValue: 0, duration: 700, useNativeDriver: true }),
    ]).start();

    const timer = setTimeout(() => {
      if (done.current) return;
      done.current = true;
      let seen = false;
      try {
        seen = Boolean(
          settings.onboardingSeen ?? settings.hasSeenOnboarding ?? settings.seenOnboarding ?? false,
        );
      } catch {
        seen = false;
      }
      navigation.replace(seen ? 'Home' : 'Onboarding');
    }, 1200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <Animated.View style={[styles.center, { opacity: fade, transform: [{ translateY: slide }] }]}>
        <View style={[styles.logo, { backgroundColor: colors.primary }]}>
          <Ionicons name="scan" size={48} color={colors.onPrimary} />
        </View>
        <Text style={[styles.name, { color: colors.onBackground }]}>Clean Scan</Text>
        <Text style={[styles.tagline, { color: colors.onSurfaceVariant }]}>
          Image Scanner &amp; Cleaner
        </Text>
      </Animated.View>
      <Text style={[styles.foot, { color: colors.onSurfaceVariant }]}>
        Shadows gone · Blur gone · Clear image
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center' },
  foot: { bottom: 36, fontSize: 13, position: 'absolute' },
  logo: {
    alignItems: 'center',
    borderRadius: 24,
    height: 96,
    justifyContent: 'center',
    marginBottom: 20,
    width: 96,
  },
  name: { fontSize: 28, fontWeight: '800', letterSpacing: 0.2 },
  root: { alignItems: 'center', flex: 1, justifyContent: 'center' },
  tagline: { fontSize: 15, marginTop: 6 },
});
