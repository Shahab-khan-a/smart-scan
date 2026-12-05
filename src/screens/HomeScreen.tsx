// HomeScreen — dashboard: big Scan / Gallery actions, How it works card,
// Recent cleaned images (from history), History / Settings shortcuts.
import React from 'react';
import {
  FlatList, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';

import { useTheme } from '../theme';
import { useHistory } from '../store/AppContext';
import PrimaryButton from '../components/PrimaryButton';
import SecondaryButton from '../components/SecondaryButton';
import EmptyState from '../components/EmptyState';
import HistoryRow from '../components/HistoryRow';
import { toAppError } from '../services/errors';
import { showAlert } from '../utils/alert';
import type { HomeScreenProps } from '../navigation/types';

const HOW_IT_WORKS = [
  { icon: 'camera' as const, text: 'Scan with your camera or pick a photo from the gallery.' },
  { icon: 'crop' as const, text: 'Crop, rotate and straighten the image.' },
  { icon: 'sparkles' as const, text: 'Clean it — shadows and blur removed, on your phone.' },
  { icon: 'share-social' as const, text: 'Save it to your gallery or share it anywhere.' },
];

/** Pick an image from the gallery. Returns its uri/dimensions, or null when
 *  the user cancels or permission is denied. Shared by Home and Scan. */
export interface PickedImage {
  uri: string;
  width: number;
  height: number;
}

export async function pickImageFromGallery(): Promise<PickedImage | null> {
  try {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      showAlert(
        'Photo access needed',
        'Clean Scan needs access to your photos so you can pick an image to clean.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open settings', onPress: () => Linking.openSettings() },
        ],
      );
      return null;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 1,
    });
    if (result.canceled || !result.assets || result.assets.length === 0) {
      return null;
    }
    const asset = result.assets[0];
    return { uri: asset.uri, width: asset.width, height: asset.height };
  } catch (e: any) {
    showAlert('Could not open gallery', toAppError(e, 'unknown').message);
    return null;
  }
}

export default function HomeScreen({ navigation }: HomeScreenProps): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const { history, removeHistory } = useHistory();
  const recent = history.slice(0, 5);

  const handleDelete = (id: string, name: string) => {
    showAlert('Delete from history?', `"${name}" will be removed from history and its file deleted.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await removeHistory(id);
          } catch (e: any) {
            showAlert('Could not delete', toAppError(e, 'unknown').message);
          }
        },
      },
    ]);
  };

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: colors.background }]}
      contentContainerStyle={{ padding: spacing?.md ?? 16 }}>
      <View style={styles.header}>
        <View>
          <Text style={[styles.greeting, { color: colors.onSurfaceVariant }]}>
            Image Scanner &amp; Cleaner
          </Text>
          <Text style={[styles.title, { color: colors.onBackground }]}>Clean Scan</Text>
        </View>
        <View style={styles.headerBtns}>
          <TouchableOpacity
            onPress={() => navigation.navigate('History')}
            style={[styles.iconBtn, { backgroundColor: colors.surfaceVariant }]}
            accessibilityRole="button"
            accessibilityLabel="History">
            <Ionicons name="time-outline" size={20} color={colors.onSurfaceVariant} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => navigation.navigate('Settings')}
            style={[styles.iconBtn, { backgroundColor: colors.surfaceVariant }]}
            accessibilityRole="button"
            accessibilityLabel="Settings">
            <Ionicons name="settings-outline" size={20} color={colors.onSurfaceVariant} />
          </TouchableOpacity>
        </View>
      </View>

      <View style={{ marginBottom: spacing.sm }}>
        <PrimaryButton
          title="Scan with Camera"
          icon="camera"
          onPress={() => navigation.navigate('Scan')}
        />
      </View>
      <SecondaryButton
        title="Choose from Gallery"
        icon="images"
        onPress={async () => {
          const picked = await pickImageFromGallery();
          if (picked) navigation.navigate('Crop', picked);
        }}
      />

      <View style={[styles.card, { backgroundColor: colors.surface, marginTop: spacing.lg }]}>
        <Text style={[typography.subtitle, { color: colors.text }]}>How it works</Text>
        {HOW_IT_WORKS.map((step, i) => (
          <View key={step.text} style={styles.step}>
            <View style={[styles.stepIcon, { backgroundColor: colors.primaryContainer }]}>
              <Ionicons name={step.icon} size={18} color={colors.onPrimaryContainer} />
            </View>
            <Text style={[typography.bodySmall, { color: colors.text, flex: 1 }]}>
              {i + 1}. {step.text}
            </Text>
          </View>
        ))}
        <Text style={[typography.caption, { color: colors.textSecondary, marginTop: spacing.sm }]}>
          Everything runs on your phone — your photo is never uploaded. Heavy blur
          can&apos;t be fully recovered, but shadows and softness get much better.
        </Text>
      </View>

      <View style={styles.sectionRow}>
        <Text style={[styles.section, { color: colors.onBackground }]}>Recent</Text>
        {recent.length > 0 ? (
          <TouchableOpacity onPress={() => navigation.navigate('History')}>
            <Text style={{ color: colors.primary, fontWeight: '600' }}>See all</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {recent.length === 0 ? (
        <EmptyState
          icon="images"
          title="No cleaned images yet"
          message="Scan or pick your first photo and it will appear here."
          actionLabel="Scan with Camera"
          onActionPress={() => navigation.navigate('Scan')}
        />
      ) : (
        <FlatList
          data={recent}
          scrollEnabled={false}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <HistoryRow
              item={item}
              onPress={() =>
                navigation.navigate('Result', {
                  uri: item.outputUri,
                  originalUri: item.originalUri,
                  width: item.width,
                  height: item.height,
                  bytes: item.bytes,
                  settings: item.settings,
                })
              }
              onDelete={() => handleDelete(item.id, item.outputName)}
            />
          )}
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    padding: 16,
  },
  greeting: { fontSize: 13 },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerBtns: { flexDirection: 'row', gap: 8 },
  iconBtn: {
    alignItems: 'center',
    borderRadius: 21,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  root: { flex: 1 },
  section: { fontSize: 18, fontWeight: '700', marginBottom: 10, marginTop: 16 },
  sectionRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  step: { alignItems: 'center', flexDirection: 'row', gap: 12, marginTop: 12 },
  stepIcon: {
    alignItems: 'center',
    borderRadius: 18,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  title: { fontSize: 26, fontWeight: '800', marginTop: 2 },
});
