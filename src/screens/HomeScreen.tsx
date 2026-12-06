// HomeScreen — clean, centered dashboard: brand header, 2-up Scan & Upload
// action cards, compact 3-step pipeline strip, and recent cleaned scans.
import React from 'react';
import {
  FlatList,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';

import { useTheme } from '../theme';
import { useHistory } from '../store/AppContext';
import EmptyState from '../components/EmptyState';
import HistoryRow from '../components/HistoryRow';
import { toAppError } from '../services/errors';
import { showAlert } from '../utils/alert';
import type { HomeScreenProps } from '../navigation/types';

const WORKFLOW_PILLS = [
  { icon: 'crop-outline' as const, label: 'Auto-crop' },
  { icon: 'sunny-outline' as const, label: 'Remove shadows' },
  { icon: 'document-text-outline' as const, label: 'Export PDF' },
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
  const { colors, radius, shadows, spacing, typography } = useTheme();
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
      contentContainerStyle={[styles.scrollContent, { padding: spacing.md }]}>
      {/* Top Brand Header */}
      <View style={styles.header}>
        <View style={styles.brandLeft}>
          <View style={[styles.brandBadge, { backgroundColor: colors.primary, borderRadius: radius.md }]}>
            <Ionicons name="scan" size={22} color={colors.onPrimary} />
          </View>
          <View>
            <Text style={[styles.title, { color: colors.text }]}>Clean Scan</Text>
            <View style={styles.privacyTag}>
              <Ionicons name="shield-checkmark" size={12} color={colors.success} />
              <Text style={[typography.caption, { color: colors.textSecondary, marginLeft: 4 }]}>
                100% On-Device · Private
              </Text>
            </View>
          </View>
        </View>
        <View style={styles.headerBtns}>
          <TouchableOpacity
            onPress={() => navigation.navigate('History')}
            style={[
              styles.iconBtn,
              { backgroundColor: colors.surface, borderColor: colors.outline, borderWidth: 1 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="History">
            <Ionicons name="time-outline" size={20} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => navigation.navigate('Settings')}
            style={[
              styles.iconBtn,
              { backgroundColor: colors.surface, borderColor: colors.outline, borderWidth: 1 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Settings">
            <Ionicons name="settings-outline" size={20} color={colors.text} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Primary 2-Up Quick Action Cards */}
      <View style={styles.actionGrid}>
        <Pressable
          onPress={() => navigation.navigate('Scan')}
          accessibilityRole="button"
          accessibilityLabel="Scan with Camera"
          style={({ pressed }) => [
            styles.actionCard,
            shadows.medium,
            {
              backgroundColor: colors.primary,
              borderRadius: radius.lg,
              opacity: pressed ? 0.88 : 1,
            },
          ]}>
          <View style={[styles.actionIconWrap, { backgroundColor: 'rgba(24,24,27,0.12)' }]}>
            <Ionicons name="camera" size={24} color={colors.onPrimary} />
          </View>
          <Text style={[typography.subtitle, { color: colors.onPrimary, marginTop: 12 }]}>
            Scan Camera
          </Text>
          <Text style={[typography.caption, { color: colors.onPrimary, opacity: 0.78, marginTop: 2 }]}>
            Capture document
          </Text>
        </Pressable>

        <Pressable
          onPress={async () => {
            const picked = await pickImageFromGallery();
            if (picked) navigation.navigate('Crop', picked);
          }}
          accessibilityRole="button"
          accessibilityLabel="Choose from Gallery"
          style={({ pressed }) => [
            styles.actionCard,
            shadows.small,
            {
              backgroundColor: colors.surface,
              borderColor: colors.outline,
              borderRadius: radius.lg,
              borderWidth: 1,
              opacity: pressed ? 0.85 : 1,
            },
          ]}>
          <View style={[styles.actionIconWrap, { backgroundColor: colors.primaryContainer }]}>
            <Ionicons name="images" size={24} color={colors.onPrimaryContainer} />
          </View>
          <Text style={[typography.subtitle, { color: colors.text, marginTop: 12 }]}>
            Upload Photo
          </Text>
          <Text style={[typography.caption, { color: colors.textSecondary, marginTop: 2 }]}>
            Gallery or files
          </Text>
        </Pressable>
      </View>

      {/* Compact Pipeline Feature Strip */}
      <View
        style={[
          styles.stripCard,
          {
            backgroundColor: colors.surface,
            borderColor: colors.outline,
            borderRadius: radius.lg,
            borderWidth: 1,
          },
        ]}>
        {WORKFLOW_PILLS.map((pill, idx) => (
          <View key={pill.label} style={styles.stripItem}>
            <Ionicons name={pill.icon} size={16} color={colors.secondary} />
            <Text style={[typography.caption, { color: colors.text, fontWeight: '600', marginLeft: 5 }]}>
              {pill.label}
            </Text>
            {idx < WORKFLOW_PILLS.length - 1 ? (
              <Ionicons
                name="chevron-forward"
                size={13}
                color={colors.textSecondary}
                style={{ marginLeft: 6 }}
              />
            ) : null}
          </View>
        ))}
      </View>

      {/* Recent Scans */}
      <View style={styles.sectionRow}>
        <Text style={[styles.section, { color: colors.text }]}>Recent Scans</Text>
        {recent.length > 0 ? (
          <TouchableOpacity onPress={() => navigation.navigate('History')}>
            <Text style={{ color: colors.secondary, fontWeight: '600' }}>See all</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {recent.length === 0 ? (
        <EmptyState
          icon="document-text-outline"
          title="No scans yet"
          message="Scan a document or upload a photo above — shadows are removed and text stays sharp."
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
  actionCard: {
    flex: 1,
    minHeight: 124,
    padding: 16,
  },
  actionGrid: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 14,
  },
  actionIconWrap: {
    alignItems: 'center',
    borderRadius: 12,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  brandBadge: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  brandLeft: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20,
    marginTop: 4,
  },
  headerBtns: { flexDirection: 'row', gap: 8 },
  iconBtn: {
    alignItems: 'center',
    borderRadius: 21,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  privacyTag: {
    alignItems: 'center',
    flexDirection: 'row',
    marginTop: 2,
  },
  root: { flex: 1 },
  scrollContent: {
    alignSelf: 'center',
    maxWidth: 640,
    paddingBottom: 32,
    width: '100%',
  },
  section: { fontSize: 17, fontWeight: '700', marginBottom: 10, marginTop: 18 },
  sectionRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  stripCard: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  stripItem: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
});
