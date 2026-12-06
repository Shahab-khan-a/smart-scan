// ResultScreen — Before/After comparison (ImageCompare), info about the
// cleaned image (dimensions, file size, settings used), and real actions:
// Save to Gallery (expo-media-library), Share (expo-sharing), Save to
// History (historyStore via useHistory), and "Clean another".
import React, { useEffect, useRef, useState } from 'react';
import {
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';

import { useTheme } from '../theme';
import { useHistory, useSettings } from '../store/AppContext';
import PrimaryButton from '../components/PrimaryButton';
import SecondaryButton from '../components/SecondaryButton';
import ImageCompare from '../components/ImageCompare';
import { formatBytes, formatDate, formatDimensions } from '../utils/format';
import { exportImageToPdf } from '../services/imageIo';
import { toAppError } from '../services/errors';
import { showAlert } from '../utils/alert';
import type { ResultScreenProps } from '../navigation/types';

const MODE_LABELS: Record<string, string> = {
  auto: 'Auto Clean',
  document: 'Document B&W',
  photo: 'Photo Clear',
  sharp: 'Sharp Only',
  original: 'Original',
};

export default function ResultScreen({ route, navigation }: ResultScreenProps): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const { history, addHistory } = useHistory();
  const { settings } = useSettings();
  const { uri, originalUri, width, height, bytes, settings: cleanSettings } = route.params;

  const [savedToGallery, setSavedToGallery] = useState(false);
  const [savingGallery, setSavingGallery] = useState(false);
  const [inHistory, setInHistory] = useState(
    () => history.some((h) => h.outputUri === uri),
  );
  const [savingHistory, setSavingHistory] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const autoSaveTried = useRef(false);

  const saveToGallery = async () => {
    setSavingGallery(true);
    try {
      if (Platform.OS === 'web') {
        const link = document.createElement('a');
        link.href = uri;
        link.download = `clean-scan-${Date.now()}.jpg`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setSavedToGallery(true);
        return;
      }
      const { status } = await MediaLibrary.requestPermissionsAsync();
      if (status !== 'granted') {
        showAlert(
          'Photo library access needed',
          'Clean Scan needs permission to save the cleaned image to your photo library.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open settings', onPress: () => Linking.openSettings() },
          ],
        );
        return;
      }
      await MediaLibrary.createAssetAsync(uri);
      setSavedToGallery(true);
    } catch (e: any) {
      showAlert('Could not save', toAppError(e, 'save-failed').message);
    } finally {
      setSavingGallery(false);
    }
  };

  // Auto-save once when the user enabled it in Settings.
  useEffect(() => {
    if (settings.autoSaveToGallery && !autoSaveTried.current && !savedToGallery) {
      autoSaveTried.current = true;
      saveToGallery();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const share = async () => {
    try {
      if (Platform.OS === 'web') {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
          const response = await fetch(uri);
          const blob = await response.blob();
          const file = new File([blob], `clean-scan-${Date.now()}.jpg`, {
            type: blob.type || 'image/jpeg',
          });
          if (!navigator.canShare || navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: 'Clean Scan' });
            return;
          }
        }
        showAlert(
          'Sharing is not available',
          'Web sharing is not supported in this browser. Use "Download Image" to save it.',
        );
        return;
      }
      const available = await Sharing.isAvailableAsync();
      if (!available) {
        showAlert(
          'Sharing is not available',
          'Sharing is not available on this device. You can still save the image to your gallery.',
        );
        return;
      }
      await Sharing.shareAsync(uri, {
        mimeType: 'image/jpeg',
        dialogTitle: 'Share cleaned image',
      });
    } catch (e: any) {
      showAlert('Could not share', toAppError(e, 'share-failed').message);
    }
  };

  const saveToHistory = async () => {
    setSavingHistory(true);
    try {
      await addHistory({
        outputUri: uri,
        originalUri,
        outputName: `Cleaned image — ${formatDate(Date.now())}`,
        width,
        height,
        bytes,
        settings: cleanSettings,
        thumbnailUri: uri,
      });
      setInHistory(true);
    } catch (e: any) {
      showAlert('Could not save to history', toAppError(e, 'storage-failed').message);
    } finally {
      setSavingHistory(false);
    }
  };

  const exportPdf = async () => {
    setExportingPdf(true);
    try {
      const pdf = await exportImageToPdf(uri, width, height);
      if (Platform.OS === 'web') {
        const link = document.createElement('a');
        link.href = pdf.uri;
        link.download = `clean-scan-${Date.now()}.pdf`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      }
      const available = await Sharing.isAvailableAsync();
      if (available) {
        await Sharing.shareAsync(pdf.uri, {
          mimeType: 'application/pdf',
          UTI: 'com.adobe.pdf',
          dialogTitle: 'Save or share PDF',
        });
      } else {
        showAlert('PDF saved', `Saved scanned PDF (${formatBytes(pdf.bytes)}).`);
      }
    } catch (e: any) {
      showAlert('Could not export PDF', toAppError(e, 'save-failed').message);
    } finally {
      setExportingPdf(false);
    }
  };

  const infoRows: { label: string; value: string }[] = [
    { label: 'Size', value: formatDimensions(width, height) },
    { label: 'File size', value: formatBytes(bytes) },
    { label: 'Mode', value: MODE_LABELS[cleanSettings.mode] ?? cleanSettings.mode },
    { label: 'Shadow removal', value: `${Math.round(cleanSettings.shadowRemoval)}%` },
    { label: 'Sharpen', value: `${Math.round(cleanSettings.sharpen)}%` },
    { label: 'Clarity', value: `${Math.round(cleanSettings.clarity)}%` },
    { label: 'Brightness', value: cleanSettings.brightness > 0 ? `+${Math.round(cleanSettings.brightness)}` : `${Math.round(cleanSettings.brightness)}` },
    { label: 'Denoise', value: `${Math.round(cleanSettings.denoise)}%` },
  ];

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: colors.background }]}
      contentContainerStyle={{
        padding: spacing?.md ?? 16,
        maxWidth: 640,
        width: '100%',
        alignSelf: 'center',
      }}>
      <ImageCompare beforeUri={originalUri} afterUri={uri} width={width} height={height} />

      <View style={[styles.card, { backgroundColor: colors.surface, marginTop: spacing.lg }]}>
        <Text style={[typography.subtitle, { color: colors.text }]}>Cleaned image</Text>
        {infoRows.map((row) => (
          <View key={row.label} style={styles.infoRow}>
            <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>{row.label}</Text>
            <Text style={[typography.bodySmall, { color: colors.text }]}>{row.value}</Text>
          </View>
        ))}
      </View>

      <View style={{ marginTop: spacing.lg }}>
        <PrimaryButton
          title={
            Platform.OS === 'web'
              ? savedToGallery
                ? 'Downloaded'
                : 'Download Image'
              : savedToGallery
                ? 'Saved to Gallery'
                : 'Save to Gallery'
          }
          icon="download"
          loading={savingGallery}
          disabled={savedToGallery}
          onPress={saveToGallery}
        />
        <View style={{ height: spacing.sm }} />
        <SecondaryButton
          title="Export PDF"
          icon="document-text"
          loading={exportingPdf}
          onPress={exportPdf}
        />
        <View style={{ height: spacing.sm }} />
        <SecondaryButton title="Share" icon="share-social" onPress={share} />
        <View style={{ height: spacing.sm }} />
        <SecondaryButton
          title={inHistory ? 'Saved to History' : 'Save to History'}
          icon="bookmark"
          loading={savingHistory}
          disabled={inHistory}
          onPress={saveToHistory}
        />
        <View style={{ height: spacing.sm }} />
        <PrimaryButton
          title="Clean another"
          icon="camera"
          variant="outline"
          onPress={() => navigation.navigate('Home')}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    padding: 16,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  root: { flex: 1 },
});
