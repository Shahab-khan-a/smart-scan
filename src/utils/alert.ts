import { Alert, Platform, type AlertButton } from 'react-native';

/**
 * Cross-platform alert helper.
 * react-native-web's Alert.alert is a no-op, so on web we fall back to
 * window.confirm (for confirmation dialogs) or window.alert (for notices).
 */
export function showAlert(
  title: string,
  message?: string,
  buttons?: AlertButton[],
): void {
  if (Platform.OS !== 'web') {
    Alert.alert(title, message, buttons);
    return;
  }

  const text = message ? `${title}\n\n${message}` : title;
  if (buttons && buttons.length > 1) {
    const confirmButton =
      buttons.find((b) => b.style !== 'cancel') ?? buttons[buttons.length - 1];
    const cancelButton = buttons.find((b) => b.style === 'cancel');
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm(text)) {
        confirmButton?.onPress?.();
      } else {
        cancelButton?.onPress?.();
      }
      return;
    }
  }

  if (typeof window !== 'undefined' && typeof window.alert === 'function') {
    window.alert(text);
  }
  buttons?.[0]?.onPress?.();
}
