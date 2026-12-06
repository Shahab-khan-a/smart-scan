// EnhanceScreen — the core screen. Preset chips (Auto Clean, Document B&W,
// Photo Clear, Sharp Only, Original — from src/services/enhance PRESETS),
// sliders for shadow removal / sharpen / clarity / brightness / denoise,
// Grayscale and B&W toggles (B&W only in Document mode), hold-to-compare
// against the last cleaned result, and "Clean Image" which calls the real
// engine (processImage from src/services/imageIo) with REAL progress from
// the engine — never fake progress. On success navigates to Result.
import React, { useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import { useTheme } from '../theme';
import { useSettings } from '../store/AppContext';
import PrimaryButton from '../components/PrimaryButton';
import ProgressBar from '../components/ProgressBar';
import SliderRow from '../components/SliderRow';
import PresetChip from '../components/PresetChip';
import {
  PRESET_LIST,
  getPreset,
  type EnhanceSettings as EngineSettings,
  type PresetName,
} from '../services/enhance';
import { processImage } from '../services/imageIo';
import { toAppError } from '../services/errors';
import type {
  EnhanceSettings as StoredSettings,
  PresetName as StoredPresetName,
} from '../types';
import type { EnhanceScreenProps } from '../navigation/types';

const STAGE_LABELS: Record<string, string> = {
  normalize: 'Preparing image',
  decode: 'Reading image',
  enhance: 'Cleaning image',
  encode: 'Saving cleaned image',
  done: 'Done',
};

const PRESET_TO_STORED: Record<PresetName, StoredPresetName> = {
  'auto-clean': 'auto',
  'document-bw': 'document',
  'photo-clear': 'photo',
  'sharp-only': 'sharp',
  original: 'auto',
};

const STORED_TO_PRESET: Record<StoredPresetName, PresetName | 'custom'> = {
  auto: 'auto-clean',
  document: 'document-bw',
  photo: 'photo-clear',
  sharp: 'sharp-only',
  removeShadows: 'custom',
  deblur: 'custom',
};

/** Engine settings -> the stored/route settings shape (types.ts). */
function toStoredSettings(
  s: EngineSettings,
  preset: PresetName | 'custom',
): StoredSettings {
  return {
    shadowRemoval: s.shadowRemoval,
    sharpen: s.sharpen,
    clarity: s.clarity,
    brightness: s.brightness,
    denoise: s.denoise,
    mode: s.mode,
    preset: preset === 'custom' ? 'auto' : PRESET_TO_STORED[preset],
  };
}

/** Stored last-used settings -> engine settings. */
function fromStoredSettings(s: StoredSettings): EngineSettings {
  const mapped = STORED_TO_PRESET[s.preset];
  const presetId: PresetName = mapped === 'custom' ? 'auto-clean' : mapped;
  const base = getPreset(presetId);
  return {
    ...base,
    mode: s.mode,
    shadowRemoval: s.shadowRemoval,
    sharpen: s.sharpen,
    clarity: s.clarity,
    brightness: s.brightness,
    denoise: s.denoise,
    grayscale: false,
    blackAndWhite: s.preset === 'document',
  };
}

export default function EnhanceScreen({ route, navigation }: EnhanceScreenProps): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const { settings: appSettings, updateEnhanceSettings } = useSettings();
  const { uri, width, height, isDocument, sourceUri } = route.params;
  const originalPhotoUri = sourceUri ?? uri;

  const [engineSettings, setEngineSettings] = useState<EngineSettings>(() =>
    isDocument ? getPreset('auto-clean') : fromStoredSettings(appSettings.lastEnhanceSettings),
  );
  const [activePreset, setActivePreset] = useState<PresetName | 'custom'>(() =>
    isDocument ? 'auto-clean' : STORED_TO_PRESET[appSettings.lastEnhanceSettings.preset],
  );
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lastCleanedUri, setLastCleanedUri] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);

  // Hold-to-compare: while held, show the unprocessed original photo; on release
  // show the last cleaned result (or the cropped input image if none yet).
  const previewUri = showOriginal ? originalPhotoUri : (lastCleanedUri ?? uri);
  const canCompare = lastCleanedUri != null;

  const applyPreset = (id: PresetName) => {
    setActivePreset(id);
    setEngineSettings(getPreset(id));
  };

  const updateField = <K extends keyof EngineSettings>(key: K, value: EngineSettings[K]) => {
    setActivePreset('custom');
    setEngineSettings((prev) => ({ ...prev, [key]: value }));
  };

  const handleClean = async () => {
    setProcessing(true);
    setError(null);
    setProgress(0);
    setStage(STAGE_LABELS.normalize);
    try {
      const result = await processImage(
        uri,
        engineSettings,
        (s, f) => {
          setStage(STAGE_LABELS[s] ?? s);
          setProgress(f);
        },
        {
          quality: Math.round(appSettings.outputQuality * 100),
          maxDimension: appSettings.maxOutputDimension,
          autoDeskew: !isDocument,
        },
      );
      setLastCleanedUri(result.uri);
      const stored = toStoredSettings(result.settings, activePreset);
      updateEnhanceSettings(stored);
      navigation.navigate('Result', {
        uri: result.uri,
        originalUri: originalPhotoUri,
        width: result.width,
        height: result.height,
        bytes: result.bytes,
        settings: stored,
      });
    } catch (e: any) {
      setError(toAppError(e, 'enhance-failed').message);
    } finally {
      setProcessing(false);
    }
  };

  const bwEnabled = engineSettings.mode === 'document';

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: colors.background }]}
      contentContainerStyle={{
        padding: spacing?.md ?? 16,
        maxWidth: 640,
        width: '100%',
        alignSelf: 'center',
      }}>
      <View style={[styles.frame, { backgroundColor: colors.surfaceVariant, borderRadius: 16 }]}>
        <Image
          source={{ uri: previewUri }}
          style={{ width: '100%', aspectRatio: width / height }}
          resizeMode="contain"
          accessibilityLabel={showOriginal ? 'Original image' : 'Image to clean'}
        />
      </View>
      <Text style={[typography.caption, { color: colors.textSecondary, marginTop: spacing.sm, textAlign: 'center' }]}>
        {showOriginal ? 'Showing original' : lastCleanedUri ? 'Showing last cleaned result' : 'Original image — clean it to see the result'}
      </Text>

      <View style={{ marginTop: spacing.md }}>
        <Pressable
          onPressIn={() => setShowOriginal(true)}
          onPressOut={() => setShowOriginal(false)}
          disabled={!canCompare || processing}
          accessibilityRole="button"
          accessibilityLabel="Hold to see original image"
          accessibilityHint="Press and hold to show the unprocessed image; release to show the cleaned image"
          style={({ pressed }) => [
            styles.compareButton,
            {
              backgroundColor: colors.surfaceVariant,
              borderRadius: 999,
              opacity: !canCompare || processing ? 0.5 : pressed ? 0.7 : 1,
            },
          ]}>
          <Text style={[typography.label, { color: colors.text }]}>
            Hold to see Original
          </Text>
        </Pressable>
        {!canCompare ? (
          <Text style={[typography.caption, { color: colors.textSecondary, marginTop: spacing.sm, textAlign: 'center' }]}>
            Clean the image once to compare before and after here.
          </Text>
        ) : null}
      </View>

      <Text style={[styles.section, { color: colors.text }]}>Preset</Text>
      <View style={styles.chips}>
        {PRESET_LIST.map((p) => (
          <PresetChip
            key={p.id}
            label={p.label}
            selected={activePreset === p.id}
            disabled={processing}
            onPress={() => applyPreset(p.id)}
          />
        ))}
      </View>
      <Text style={[typography.caption, { color: colors.textSecondary, marginTop: spacing.sm }]}>
        {activePreset === 'custom'
          ? 'Custom settings — sliders changed from the preset.'
          : (PRESET_LIST.find((p) => p.id === activePreset)?.description ?? '')}
      </Text>

      <Text style={[styles.section, { color: colors.text }]}>Adjust</Text>
      <SliderRow
        label="Shadow removal"
        value={engineSettings.shadowRemoval}
        min={0}
        max={100}
        disabled={processing}
        formatValue={(v) => `${Math.round(v)}%`}
        onChange={(v) => updateField('shadowRemoval', v)}
      />
      <SliderRow
        label="Sharpen"
        value={engineSettings.sharpen}
        min={0}
        max={100}
        disabled={processing}
        formatValue={(v) => `${Math.round(v)}%`}
        onChange={(v) => updateField('sharpen', v)}
      />
      <SliderRow
        label="Clarity"
        value={engineSettings.clarity}
        min={0}
        max={100}
        disabled={processing}
        formatValue={(v) => `${Math.round(v)}%`}
        onChange={(v) => updateField('clarity', v)}
      />
      <SliderRow
        label="Brightness"
        value={engineSettings.brightness}
        min={-100}
        max={100}
        disabled={processing}
        formatValue={(v) => (v > 0 ? `+${Math.round(v)}` : `${Math.round(v)}`)}
        onChange={(v) => updateField('brightness', v)}
      />
      <SliderRow
        label="Denoise"
        value={engineSettings.denoise}
        min={0}
        max={100}
        disabled={processing}
        formatValue={(v) => `${Math.round(v)}%`}
        onChange={(v) => updateField('denoise', v)}
      />

      <View style={[styles.toggleRow, { marginTop: spacing.sm }]}>
        <View style={{ flex: 1 }}>
          <Text style={[typography.label, { color: colors.text }]}>Grayscale</Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>
            Cleaned image in shades of grey.
          </Text>
        </View>
        <Switch
          value={engineSettings.grayscale === true}
          disabled={processing}
          onValueChange={(v) => {
            setActivePreset('custom');
            setEngineSettings((prev) => ({
              ...prev,
              grayscale: v,
              blackAndWhite: v ? false : prev.blackAndWhite,
            }));
          }}
          accessibilityLabel="Grayscale"
        />
      </View>
      <View style={[styles.toggleRow, { marginTop: spacing.md }]}>
        <View style={{ flex: 1 }}>
          <Text style={[typography.label, { color: bwEnabled ? colors.text : colors.textSecondary }]}>
            Black &amp; White (document)
          </Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>
            {bwEnabled
              ? 'Pure black-and-white text — best for documents.'
              : 'Only available with the Document B&W preset or Document mode.'}
          </Text>
        </View>
        <Switch
          value={engineSettings.blackAndWhite === true}
          disabled={processing || !bwEnabled}
          onValueChange={(v) => {
            setActivePreset('custom');
            setEngineSettings((prev) => ({
              ...prev,
              blackAndWhite: v,
              grayscale: v ? false : prev.grayscale,
            }));
          }}
          accessibilityLabel="Black and white document mode"
        />
      </View>

      {processing ? (
        <View style={{ marginTop: spacing.lg }}>
          <ProgressBar fraction={progress} stage={stage} />
        </View>
      ) : null}

      {error ? (
        <View
          style={[
            styles.errorBox,
            { backgroundColor: colors.errorContainer, borderRadius: 12, marginTop: spacing.lg },
          ]}>
          <Text style={[typography.bodySmall, { color: colors.error }]}>{error}</Text>
        </View>
      ) : null}

      <View style={{ marginTop: spacing.xl }}>
        <PrimaryButton
          title={processing ? 'Cleaning…' : 'Clean Image'}
          icon="sparkles"
          loading={processing}
          disabled={processing}
          onPress={handleClean}
        />
        <Text style={[typography.caption, { color: colors.textSecondary, marginTop: spacing.sm, textAlign: 'center' }]}>
          Processed on your phone — nothing is uploaded. Heavy blur can&apos;t be fully recovered.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  compareButton: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  errorBox: { padding: 14 },
  frame: { overflow: 'hidden' },
  root: { flex: 1 },
  section: { fontSize: 15, fontWeight: '700', marginBottom: 10, marginTop: 18 },
  toggleRow: { alignItems: 'center', flexDirection: 'row' },
});
