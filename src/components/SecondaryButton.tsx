import React from 'react';
import { Ionicons } from '@expo/vector-icons';

import PrimaryButton from './PrimaryButton';

export interface SecondaryButtonProps {
  title: string;
  onPress: () => void;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  disabled?: boolean;
  loading?: boolean;
}

/**
 * Tinted secondary button — same behaviour as PrimaryButton, just the
 * secondary (primaryContainer) treatment. Use for the "second" action
 * next to a primary one.
 */
export default function SecondaryButton({
  title,
  onPress,
  icon,
  disabled = false,
  loading = false,
}: SecondaryButtonProps): React.JSX.Element {
  return (
    <PrimaryButton
      title={title}
      onPress={onPress}
      variant="secondary"
      icon={icon}
      disabled={disabled}
      loading={loading}
    />
  );
}
