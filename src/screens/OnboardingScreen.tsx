// OnboardingScreen — 3 swipeable benefit pages. Skip / Next / Get Started.
// Get Started (or Skip) persists the seen flag via useSettings() and routes to Home.
// Honest line, shown under the pager: processing is on-device only, and
// heavy blur cannot be fully recovered.
import React, { useRef, useState } from 'react';
import {
  FlatList, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../theme';
import { useSettings } from '../store/AppContext';
import PrimaryButton from '../components/PrimaryButton';
import { showAlert } from '../utils/alert';
import type { OnboardingScreenProps } from '../navigation/types';

const PAGES: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; body: string }[] = [
  {
    icon: 'camera',
    title: 'Give a photo',
    body: 'Take a photo with your camera or pick one from your gallery — a document, a whiteboard, any photo.',
  },
  {
    icon: 'sparkles',
    title: 'Shadows & blur removed on your phone',
    body: 'Clean Scan flattens uneven light and shadows, sharpens soft edges and clears up the image — all on-device.',
  },
  {
    icon: 'share-social',
    title: 'Save / share a clear image',
    body: 'Save the cleaned image to your gallery, share it anywhere, or find it later in History.',
  },
];

export default function OnboardingScreen({ navigation }: OnboardingScreenProps): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const settingsStore: any = useSettings?.() ?? {};
  const [index, setIndex] = useState(0);
  const listRef = useRef<FlatList>(null);
  const last = index === PAGES.length - 1;

  const finish = async () => {
    try {
      if (typeof settingsStore.markOnboardingSeen === 'function') {
        settingsStore.markOnboardingSeen();
      } else {
        const update = settingsStore.updateSettings ?? settingsStore.setSettings ?? settingsStore.update;
        if (typeof update === 'function') await update({ hasSeenOnboarding: true });
      }
    } catch (e: any) {
      showAlert(
        'Could not save preference',
        e?.message ?? 'Continuing anyway — onboarding may show again next launch.',
      );
    }
    navigation.replace('Home');
  };

  const goTo = (i: number) => {
    setIndex(i);
    listRef.current?.scrollToIndex({ index: i, animated: true });
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, padding: spacing?.md ?? 16 }]}>
      <TouchableOpacity onPress={finish} style={styles.skip} accessibilityRole="button" accessibilityLabel="Skip onboarding">
        <Text style={[styles.skipText, { color: colors.secondary }]}>Skip</Text>
      </TouchableOpacity>

      <FlatList
        ref={listRef}
        data={PAGES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(p) => p.title}
        onMomentumScrollEnd={(e) => {
          const i = Math.round(e.nativeEvent.contentOffset.x / e.nativeEvent.layoutMeasurement.width);
          setIndex(i);
        }}
        renderItem={({ item }) => (
          <View style={styles.page}>
            <View style={[styles.iconCircle, { backgroundColor: colors.primaryContainer ?? colors.surfaceVariant }]}>
              <Ionicons name={item.icon} size={52} color={colors.onPrimaryContainer} />
            </View>
            <Text style={[styles.title, { color: colors.onBackground }]}>{item.title}</Text>
            <Text style={[styles.body, { color: colors.onSurfaceVariant }]}>{item.body}</Text>
          </View>
        )}
      />

      <View style={styles.dots}>
        {PAGES.map((p, i) => (
          <TouchableOpacity
            key={p.title}
            onPress={() => goTo(i)}
            accessibilityLabel={`Go to page ${i + 1}`}
            style={[
              styles.dot,
              { backgroundColor: i === index ? colors.primary : colors.outline ?? colors.surfaceVariant },
              i === index && styles.dotActive,
            ]}
          />
        ))}
      </View>

      <Text style={[typography.caption, { color: colors.textSecondary, textAlign: 'center', marginBottom: spacing.md }]}>
        On-device only — your photo never leaves your phone. Heavy blur can&apos;t be fully recovered.
      </Text>

      <PrimaryButton
        title={last ? 'Get Started' : 'Next'}
        onPress={() => (last ? finish() : goTo(index + 1))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 16, lineHeight: 24, textAlign: 'center' },
  dot: { borderRadius: 4, height: 8, width: 8 },
  dotActive: { width: 24 },
  dots: { flexDirection: 'row', gap: 8, justifyContent: 'center', marginBottom: 20 },
  iconCircle: {
    alignItems: 'center',
    borderRadius: 60,
    height: 120,
    justifyContent: 'center',
    marginBottom: 28,
    width: 120,
  },
  page: { alignItems: 'center', flex: 1, justifyContent: 'center', paddingHorizontal: 24, width: 340 },
  root: { flex: 1 },
  skip: { alignSelf: 'flex-end', padding: 8 },
  skipText: { fontSize: 16, fontWeight: '600' },
  title: { fontSize: 24, fontWeight: '700', marginBottom: 12, textAlign: 'center' },
});
