import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../theme';

export type PrimaryButtonVariant = 'primary' | 'secondary' | 'outline';

export interface PrimaryButtonProps {
  title: string;
  onPress: () => void;
  variant?: PrimaryButtonVariant;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  disabled?: boolean;
  loading?: boolean;
}

/**
 * The app's single button component. Primary = filled teal, secondary =
 * tinted container, outline = bordered. Loading replaces the label with a
 * spinner and disables the press — it never fakes progress.
 */
export default function PrimaryButton({
  title,
  onPress,
  variant = 'primary',
  icon,
  disabled = false,
  loading = false,
}: PrimaryButtonProps): React.JSX.Element {
  const { colors, radius, shadows, spacing, typography } = useTheme();
  const isDisabled = disabled || loading;

  const backgroundColor =
    variant === 'primary'
      ? colors.primary
      : variant === 'secondary'
        ? colors.surface
        : 'transparent';
  const textColor =
    variant === 'primary'
      ? colors.onPrimary
      : variant === 'secondary'
        ? colors.text
        : colors.secondary;
  const borderColor =
    variant === 'outline'
      ? colors.secondary
      : variant === 'secondary'
        ? colors.outline
        : 'transparent';

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        variant === 'primary' ? shadows.small : null,
        {
          backgroundColor,
          borderColor,
          borderRadius: radius.lg,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
          opacity: isDisabled ? 0.55 : pressed ? 0.86 : 1,
        },
      ]}>
      {loading ? (
        <ActivityIndicator color={textColor} />
      ) : (
        <>
          {icon ? (
            <Ionicons
              name={icon}
              size={20}
              color={textColor}
              style={styles.icon}
            />
          ) : null}
          <Text
            style={[typography.label, { color: textColor, fontSize: 16 }]}
            numberOfLines={1}>
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    minHeight: 52,
  },
  icon: {
    marginRight: 8,
  },
});
