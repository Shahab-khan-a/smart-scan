import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../theme';
import PrimaryButton from './PrimaryButton';

export interface EmptyStateProps {
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  message: string;
  actionLabel?: string;
  onActionPress?: () => void;
}

/**
 * Centered empty state (e.g. no history yet).
 * The action button is rendered only when a real handler is supplied.
 */
export default function EmptyState({
  icon = 'images',
  title,
  message,
  actionLabel,
  onActionPress,
}: EmptyStateProps): React.JSX.Element {
  const { colors, radius, spacing, typography } = useTheme();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
          borderColor: colors.outline,
          borderRadius: radius.lg,
          borderWidth: 1,
          padding: spacing.lg,
        },
      ]}>
      <View
        style={[
          styles.iconCircle,
          {
            backgroundColor: colors.primaryContainer,
            borderRadius: radius.full,
          },
        ]}>
        <Ionicons name={icon} size={30} color={colors.onPrimaryContainer} />
      </View>
      <Text
        style={[
          typography.subtitle,
          { color: colors.text, marginTop: spacing.md, textAlign: 'center' },
        ]}>
        {title}
      </Text>
      <Text
        style={[
          typography.bodySmall,
          {
            color: colors.textSecondary,
            marginTop: spacing.sm,
            textAlign: 'center',
          },
        ]}>
        {message}
      </Text>
      {actionLabel && onActionPress ? (
        <View style={{ marginTop: spacing.lg }}>
          <PrimaryButton title={actionLabel} onPress={onActionPress} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircle: {
    alignItems: 'center',
    height: 64,
    justifyContent: 'center',
    width: 64,
  },
});
