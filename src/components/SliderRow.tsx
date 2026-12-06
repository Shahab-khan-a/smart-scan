import React, { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../theme';

export interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  /** Formats the value shown next to the label, e.g. (v) => `${v}%`. */
  formatValue?: (value: number) => string;
}

/**
 * A slider that works with stock Expo — no @react-native-community/slider
 * dependency. Minus/plus buttons step the value, and tapping anywhere on
 * the track jumps to that position. The fill shows the real value.
 */
export default function SliderRow({
  label,
  value,
  min,
  max,
  step = 5,
  onChange,
  disabled = false,
  formatValue,
}: SliderRowProps): React.JSX.Element {
  const { colors, radius, spacing, typography } = useTheme();
  const [trackWidth, setTrackWidth] = useState(0);

  const clamped = Math.min(max, Math.max(min, value));
  const fraction = max === min ? 0 : (clamped - min) / (max - min);
  const display = formatValue ? formatValue(clamped) : String(Math.round(clamped));

  const snap = (raw: number): number => {
    const stepped = Math.round(raw / step) * step;
    return Math.min(max, Math.max(min, stepped));
  };

  const stepBy = (delta: number): void => {
    if (disabled) return;
    onChange(snap(clamped + delta));
  };

  const onTrackPress = (locationX: number): void => {
    if (disabled || trackWidth <= 0) return;
    const f = Math.min(1, Math.max(0, locationX / trackWidth));
    onChange(snap(min + f * (max - min)));
  };

  const buttonStyle = (isDisabled: boolean) => ({
    backgroundColor: colors.surfaceVariant,
    borderRadius: radius.full,
    opacity: disabled || isDisabled ? 0.4 : 1,
  });

  return (
    <View
      style={{ marginBottom: spacing.md, opacity: disabled ? 0.6 : 1 }}
      accessibilityRole="adjustable"
      accessibilityLabel={`${label}: ${display}`}
      accessibilityValue={{ min, max, now: clamped }}>
      <View style={styles.header}>
        <Text style={[typography.label, { color: colors.text }]}>{label}</Text>
        <Text style={[typography.label, { color: colors.secondary }]}>{display}</Text>
      </View>
      <View style={styles.row}>
        <TouchableOpacity
          onPress={() => stepBy(-step)}
          disabled={disabled || clamped <= min}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}`}
          style={[styles.stepButton, buttonStyle(clamped <= min)]}>
          <Ionicons name="remove" size={20} color={colors.text} />
        </TouchableOpacity>
        <Pressable
          disabled={disabled}
          onPress={(e) => onTrackPress(e.nativeEvent.locationX)}
          onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
          style={[styles.track, { backgroundColor: colors.surfaceVariant }]}
          accessibilityLabel={`${label} track`}>
          <View
            style={[
              styles.fill,
              {
                backgroundColor: colors.primary,
                width: `${Math.round(fraction * 100)}%`,
              },
            ]}
          />
          <View
            style={[
              styles.thumb,
              {
                backgroundColor: colors.primary,
                borderColor: colors.surface,
                left: `${Math.round(fraction * 100)}%`,
              },
            ]}
          />
        </Pressable>
        <TouchableOpacity
          onPress={() => stepBy(step)}
          disabled={disabled || clamped >= max}
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}`}
          style={[styles.stepButton, buttonStyle(clamped >= max)]}>
          <Ionicons name="add" size={20} color={colors.text} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    borderRadius: 999,
    height: 8,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  stepButton: {
    alignItems: 'center',
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  thumb: {
    borderRadius: 10,
    borderWidth: 2,
    height: 20,
    marginLeft: -10,
    position: 'absolute',
    top: -6,
    width: 20,
  },
  track: {
    borderRadius: 999,
    flex: 1,
    height: 8,
    justifyContent: 'center',
    position: 'relative',
  },
});
