import React, { useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useTheme } from '../theme';

export interface ImageCompareProps {
  /** Unprocessed source image. */
  beforeUri: string;
  /** Cleaned image. */
  afterUri: string;
  width: number;
  height: number;
}

/**
 * Before / After viewer. A segmented control switches between the
 * original and the cleaned image; both are the real files, never a
 * mock-up. The image keeps its aspect ratio.
 */
export default function ImageCompare({
  beforeUri,
  afterUri,
  width,
  height,
}: ImageCompareProps): React.JSX.Element {
  const { colors, radius, spacing, typography } = useTheme();
  const [showing, setShowing] = useState<'before' | 'after'>('after');
  const aspectRatio = width > 0 && height > 0 ? width / height : 3 / 4;

  const tabStyle = (active: boolean) => ({
    backgroundColor: active ? colors.primary : 'transparent',
    borderRadius: radius.full,
  });
  const tabTextStyle = (active: boolean) => ({
    color: active ? colors.onPrimary : colors.text,
  });

  return (
    <View>
      <View
        style={[
          styles.tabs,
          { backgroundColor: colors.surfaceVariant, borderRadius: radius.full },
        ]}>
        <TouchableOpacity
          onPress={() => setShowing('before')}
          accessibilityRole="button"
          accessibilityState={{ selected: showing === 'before' }}
          accessibilityLabel="Show original image"
          style={[styles.tab, tabStyle(showing === 'before')]}>
          <Text style={[typography.label, tabTextStyle(showing === 'before')]}>
            Before
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setShowing('after')}
          accessibilityRole="button"
          accessibilityState={{ selected: showing === 'after' }}
          accessibilityLabel="Show cleaned image"
          style={[styles.tab, tabStyle(showing === 'after')]}>
          <Text style={[typography.label, tabTextStyle(showing === 'after')]}>
            After
          </Text>
        </TouchableOpacity>
      </View>
      <View
        style={[
          styles.frame,
          {
            backgroundColor: colors.surfaceVariant,
            borderRadius: radius.lg,
            marginTop: spacing.md,
          },
        ]}>
        <Image
          source={{ uri: showing === 'before' ? beforeUri : afterUri }}
          style={{ width: '100%', aspectRatio }}
          resizeMode="contain"
          accessibilityLabel={showing === 'before' ? 'Original image' : 'Cleaned image'}
        />
      </View>
      <Text
        style={[
          typography.caption,
          { color: colors.textSecondary, marginTop: spacing.sm, textAlign: 'center' },
        ]}>
        {showing === 'before'
          ? 'Original — as it was taken'
          : 'Cleaned — shadows and blur reduced'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
  },
  tab: {
    alignItems: 'center',
    flex: 1,
    paddingVertical: 10,
  },
  tabs: {
    flexDirection: 'row',
    padding: 4,
  },
});
