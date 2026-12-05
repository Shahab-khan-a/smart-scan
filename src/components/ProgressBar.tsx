import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../theme';

export interface ProgressBarProps {
  /**
   * Real determinate progress, 0–1, from the enhancement engine
   * (real stage boundaries). Never pass a timer-driven value.
   */
  fraction: number;
  /** Current stage label, e.g. "Cleaning image". */
  stage?: string;
  showPercent?: boolean;
}

/** Determinate progress bar driven by real engine progress. */
export default function ProgressBar({
  fraction,
  stage,
  showPercent = true,
}: ProgressBarProps): React.JSX.Element {
  const { colors, radius, spacing, typography } = useTheme();
  const clamped = Math.max(0, Math.min(1, fraction));
  const percent = Math.round(clamped * 100);

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ now: percent, min: 0, max: 100 }}
      accessibilityLabel={stage ?? `Processing ${percent} percent complete`}>
      <View
        style={[
          styles.track,
          {
            backgroundColor: colors.surfaceVariant,
            borderRadius: radius.full,
            height: 8,
          },
        ]}>
        <View
          style={{
            backgroundColor: colors.primary,
            borderRadius: radius.full,
            height: 8,
            width: `${percent}%`,
          }}
        />
      </View>
      <View style={[styles.row, { marginTop: spacing.sm }]}>
        {stage ? (
          <Text
            style={[typography.bodySmall, { color: colors.textSecondary }]}
            numberOfLines={1}>
            {stage}
          </Text>
        ) : (
          <View />
        )}
        {showPercent ? (
          <Text style={[typography.label, { color: colors.text }]}>
            {percent}%
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  track: {
    overflow: 'hidden',
    width: '100%',
  },
});
