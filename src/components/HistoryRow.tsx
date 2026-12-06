import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import type { HistoryItem } from '../types';
import { useTheme } from '../theme';
import { formatBytes, formatDateTime, formatDimensions } from '../utils/format';

export interface HistoryRowProps {
  item: HistoryItem;
  onPress: () => void;
  onDelete: () => void;
}

/** One history entry: thumbnail, name, date, dimensions and size. */
export default function HistoryRow({
  item,
  onPress,
  onDelete,
}: HistoryRowProps): React.JSX.Element {
  const { colors, radius, spacing, typography } = useTheme();

  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Open cleaned image from ${formatDateTime(item.createdAt)}`}
      style={[
        styles.row,
        {
          backgroundColor: colors.surface,
          borderColor: colors.outline,
          borderWidth: 1,
          borderRadius: radius.lg,
          marginBottom: spacing.sm,
        },
      ]}>
      <Image
        source={{ uri: item.thumbnailUri ?? item.outputUri }}
        style={[styles.thumb, { backgroundColor: colors.surfaceVariant, borderRadius: radius.md }]}
        resizeMode="cover"
      />
      <View style={styles.text}>
        <Text style={[typography.label, { color: colors.text }]} numberOfLines={1}>
          {item.outputName}
        </Text>
        <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
          {formatDateTime(item.createdAt)}
        </Text>
        <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
          {formatDimensions(item.width, item.height)} · {formatBytes(item.bytes)}
        </Text>
      </View>
      <TouchableOpacity
        onPress={onDelete}
        accessibilityRole="button"
        accessibilityLabel={`Delete ${item.outputName}`}
        style={styles.deleteButton}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
        <Ionicons name="trash-outline" size={20} color={colors.error} />
      </TouchableOpacity>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  deleteButton: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    padding: 10,
  },
  text: {
    flex: 1,
    marginLeft: 12,
  },
  thumb: {
    height: 64,
    width: 64,
  },
});
