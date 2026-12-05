// ScanScreen — camera capture via expo-camera CameraView + gallery pick via
// expo-image-picker. Handles permission denied with a clear message and a
// button to open device settings. After capture/pick, navigates to Crop
// with { uri, width, height }.
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';

import { useTheme } from '../theme';
import PrimaryButton from '../components/PrimaryButton';
import SecondaryButton from '../components/SecondaryButton';
import { toAppError } from '../services/errors';
import { showAlert } from '../utils/alert';
import type { ScanScreenProps } from '../navigation/types';
import { pickImageFromGallery } from './HomeScreen';

export default function ScanScreen({ navigation }: ScanScreenProps): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [flash, setFlash] = useState<'off' | 'on'>('off');
  const [capturing, setCapturing] = useState(false);
  const [picking, setPicking] = useState(false);

  const takePhoto = async () => {
    if (!cameraRef.current) {
      showAlert('Camera is not ready', 'Please wait a moment and try again.');
      return;
    }
    setCapturing(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 1,
        skipProcessing: true,
      });
      if (photo && photo.uri) {
        navigation.navigate('Crop', {
          uri: photo.uri,
          width: photo.width,
          height: photo.height,
        });
      }
    } catch (e: any) {
      showAlert('Could not take photo', toAppError(e, 'unknown').message);
    } finally {
      setCapturing(false);
    }
  };

  const handlePickFromGallery = async () => {
    setPicking(true);
    try {
      const picked = await pickImageFromGallery();
      if (picked) navigation.navigate('Crop', picked);
    } finally {
      setPicking(false);
    }
  };

  // Permission still loading.
  if (!permission) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[typography.body, { color: colors.textSecondary, marginTop: spacing.md }]}>
          Checking camera permission…
        </Text>
      </View>
    );
  }

  // Permission denied — explain, offer a retry and a way to open settings.
  // Gallery pick stays available as a way forward.
  if (!permission.granted) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background, padding: spacing.lg }]}>
        <View style={[styles.deniedIcon, { backgroundColor: colors.primaryContainer }]}>
          <Ionicons name="camera-outline" size={40} color={colors.onPrimaryContainer} />
        </View>
        <Text style={[typography.headline, { color: colors.text, textAlign: 'center', marginTop: spacing.md }]}>
          Camera access needed
        </Text>
        <Text style={[typography.body, { color: colors.textSecondary, textAlign: 'center', marginTop: spacing.sm }]}>
          Clean Scan needs the camera so you can scan a photo or document.
          You can also pick an image from your gallery instead.
        </Text>
        <View style={[styles.deniedActions, { marginTop: spacing.xl }]}>
          <PrimaryButton
            title="Allow camera access"
            icon="camera"
            onPress={async () => {
              const result = await requestPermission();
              if (!result.granted && !result.canAskAgain) {
                showAlert(
                  'Camera is blocked',
                  'Camera access was denied. Open your device settings to allow it for Clean Scan.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Open settings', onPress: () => Linking.openSettings() },
                  ],
                );
              }
            }}
          />
          <View style={{ height: spacing.sm }} />
          <SecondaryButton
            title="Choose from Gallery"
            icon="images"
            loading={picking}
            onPress={handlePickFromGallery}
          />
          <View style={{ height: spacing.sm }} />
          <TouchableOpacity onPress={() => Linking.openSettings()} accessibilityRole="button">
            <Text style={[typography.label, { color: colors.primary, textAlign: 'center' }]}>
              Open device settings
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: '#000000' }]}>
      <CameraView
        ref={cameraRef}
        style={styles.camera}
        facing={facing}
        flash={flash}
      />
      <View style={styles.controls}>
        <TouchableOpacity
          onPress={() => setFacing(facing === 'back' ? 'front' : 'back')}
          accessibilityRole="button"
          accessibilityLabel="Switch camera"
          style={styles.controlButton}>
          <Ionicons name="camera-reverse-outline" size={26} color="#FFFFFF" />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={takePhoto}
          disabled={capturing}
          accessibilityRole="button"
          accessibilityLabel="Take photo"
          accessibilityState={{ disabled: capturing }}
          style={[styles.shutter, { opacity: capturing ? 0.6 : 1 }]}>
          {capturing ? (
            <ActivityIndicator color="#0F766E" />
          ) : (
            <View style={styles.shutterInner} />
          )}
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setFlash(flash === 'off' ? 'on' : 'off')}
          accessibilityRole="button"
          accessibilityLabel={flash === 'off' ? 'Turn flash on' : 'Turn flash off'}
          style={styles.controlButton}>
          <Ionicons
            name={flash === 'off' ? 'flash-off-outline' : 'flash-outline'}
            size={26}
            color="#FFFFFF"
          />
        </TouchableOpacity>
      </View>
      <View style={styles.galleryRow}>
        <SecondaryButton
          title="Choose from Gallery"
          icon="images"
          loading={picking}
          onPress={handlePickFromGallery}
        />
      </View>
      <Text style={styles.hint}>
        Fill the frame with the photo or document, then tap the shutter.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  camera: {
    flex: 1,
  },
  center: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  controlButton: {
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 28,
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  controls: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingHorizontal: 32,
    paddingVertical: 16,
  },
  deniedActions: {
    width: '100%',
  },
  deniedIcon: {
    alignItems: 'center',
    borderRadius: 44,
    height: 88,
    justifyContent: 'center',
    width: 88,
  },
  galleryRow: {
    paddingHorizontal: 16,
  },
  hint: {
    color: '#FFFFFF',
    fontSize: 13,
    opacity: 0.85,
    paddingBottom: 20,
    paddingTop: 12,
    textAlign: 'center',
  },
  root: {
    flex: 1,
  },
  shutter: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 36,
    height: 72,
    justifyContent: 'center',
    width: 72,
  },
  shutterInner: {
    backgroundColor: '#0F766E',
    borderRadius: 28,
    height: 56,
    width: 56,
  },
});
