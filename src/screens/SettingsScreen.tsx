// SettingsScreen — output quality (High 92 / Medium 85), max dimension
// (1200 / 1600 / 2000), appearance, auto-save to gallery, privacy note,
// clear history, app version 1.0.0 and about. Every control writes to the
// real settings store — no dead controls.
import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../theme';
import { useHistory, useSettings } from '../store/AppContext';
import PrimaryButton from '../components/PrimaryButton';
import PresetChip from '../components/PresetChip';
import { toAppError } from '../services/errors';
import { showAlert } from '../utils/alert';

const APP_VERSION = '1.0.0';

const QUALITY_OPTIONS = [
  { label: 'High (92)', value: 0.92 },
  { label: 'Medium (85)', value: 0.85 },
];

const DIMENSION_OPTIONS = [1200, 1600, 2400, 3200];

const THEME_OPTIONS: { label: string; value: 'light' | 'dark' | 'system' }[] = [
  { label: 'Light', value: 'light' },
  { label: 'Dark', value: 'dark' },
  { label: 'System', value: 'system' },
];

export default function SettingsScreen(): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const { settings, updateSettings } = useSettings();
  const { history, clearHistory } = useHistory();

  const handleClearHistory = () => {
    if (history.length === 0) {
      showAlert('History is already empty', 'There is nothing to clear.');
      return;
    }
    showAlert(
      'Clear all history?',
      `${history.length} cleaned image(s) will be removed from history and their files deleted. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear all',
          style: 'destructive',
          onPress: async () => {
            try {
              await clearHistory();
              showAlert('History cleared', 'All cleaned images were removed from history.');
            } catch (e: any) {
              showAlert('Could not clear history', toAppError(e, 'unknown').message);
            }
          },
        },
      ],
    );
  };

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: colors.background }]}
      contentContainerStyle={{
        padding: spacing?.md ?? 16,
        maxWidth: 640,
        width: '100%',
        alignSelf: 'center',
      }}>
      <Text style={[styles.section, { color: colors.text }]}>Output quality</Text>
      <View style={styles.chips}>
        {QUALITY_OPTIONS.map((q) => (
          <PresetChip
            key={q.value}
            label={q.label}
            selected={Math.abs(settings.outputQuality - q.value) < 0.001}
            onPress={() => updateSettings({ outputQuality: q.value })}
          />
        ))}
      </View>
      <Text style={[typography.caption, { color: colors.textSecondary, marginTop: spacing.sm }]}>
        Higher quality keeps more detail but makes larger files.
      </Text>

      <Text style={[styles.section, { color: colors.text }]}>Max image size</Text>
      <View style={styles.chips}>
        {DIMENSION_OPTIONS.map((d) => (
          <PresetChip
            key={d}
            label={`${d} px`}
            selected={settings.maxOutputDimension === d}
            onPress={() => updateSettings({ maxOutputDimension: d })}
          />
        ))}
      </View>
      <Text style={[typography.caption, { color: colors.textSecondary, marginTop: spacing.sm }]}>
        Longest side of the cleaned image. Larger images take longer and use
        more memory to clean.
      </Text>

      <Text style={[styles.section, { color: colors.text }]}>Appearance</Text>
      <View style={styles.chips}>
        {THEME_OPTIONS.map((t) => (
          <PresetChip
            key={t.value}
            label={t.label}
            selected={settings.theme === t.value}
            onPress={() => updateSettings({ theme: t.value })}
          />
        ))}
      </View>

      <View style={[styles.toggleRow, { marginTop: spacing.lg }]}>
        <View style={{ flex: 1 }}>
          <Text style={[typography.label, { color: colors.text }]}>Auto-save to gallery</Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>
            Save each cleaned image to your photo library automatically.
          </Text>
        </View>
        <Switch
          value={settings.autoSaveToGallery}
          onValueChange={(v) => updateSettings({ autoSaveToGallery: v })}
          accessibilityLabel="Auto-save to gallery"
        />
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, marginTop: spacing.lg }]}>
        <View style={styles.privacyHeader}>
          <Ionicons name="shield-checkmark-outline" size={22} color={colors.secondary} />
          <Text style={[typography.subtitle, { color: colors.text, marginLeft: spacing.sm }]}>
            Privacy
          </Text>
        </View>
        <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: spacing.sm }]}>
          Clean Scan works entirely on your device. Your photos are never
          uploaded to any server, and nothing you clean is used for
          advertising. Clearing history deletes the saved records and their
          image files from this phone.
        </Text>
      </View>

      <View style={{ marginTop: spacing.lg }}>
        <PrimaryButton
          title="Clear history"
          icon="trash"
          variant="outline"
          onPress={handleClearHistory}
        />
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, marginTop: spacing.lg }]}>
        <Text style={[typography.subtitle, { color: colors.text }]}>About Clean Scan</Text>
        <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: spacing.sm }]}>
          Version {APP_VERSION}
        </Text>
        <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 4 }]}>
          Image Scanner &amp; Cleaner — remove shadows, reduce blur and make
          any photo clear, right on your phone.
        </Text>
        <Text style={[typography.bodySmall, { color: colors.textSecondary, marginTop: 4 }]}>
          Heavy blur can&apos;t be fully recovered — lost detail is not
          invented — but shadows and softness get much better.
        </Text>
      </View>

      <View style={{ height: spacing.xl }} />
      <Text style={[typography.caption, { color: colors.textSecondary, textAlign: 'center' }]}>
        Made for quick, private photo clean-ups.
      </Text>
      <View style={{ height: spacing.md }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    padding: 16,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  privacyHeader: { alignItems: 'center', flexDirection: 'row' },
  root: { flex: 1 },
  section: { fontSize: 15, fontWeight: '700', marginBottom: 10, marginTop: 18 },
  toggleRow: { alignItems: 'center', flexDirection: 'row' },
});
