// HistoryScreen — list of cleaned images from historyStore (via useHistory).
// Tap to view the result again; each row has a delete button; "Clear all"
// asks for confirmation first.
import React from 'react';
import {
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../theme';
import { useHistory } from '../store/AppContext';
import EmptyState from '../components/EmptyState';
import HistoryRow from '../components/HistoryRow';
import { toAppError } from '../services/errors';
import { showAlert } from '../utils/alert';
import type { HistoryScreenProps } from '../navigation/types';

export default function HistoryScreen({ navigation }: HistoryScreenProps): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const { history, removeHistory, clearHistory } = useHistory();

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

  const handleClearAll = () => {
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
            } catch (e: any) {
              showAlert('Could not clear history', toAppError(e, 'unknown').message);
            }
          },
        },
      ],
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <FlatList
        data={history}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{
          padding: spacing?.md ?? 16,
          maxWidth: 640,
          width: '100%',
          alignSelf: 'center',
        }}
        ListHeaderComponent={
          history.length > 0 ? (
            <View style={styles.headerRow}>
              <Text style={[typography.bodySmall, { color: colors.textSecondary }]}>
                {history.length} cleaned image{history.length === 1 ? '' : 's'}
              </Text>
              <TouchableOpacity
                onPress={handleClearAll}
                accessibilityRole="button"
                accessibilityLabel="Clear all history"
                style={styles.clearAll}>
                <Ionicons name="trash-outline" size={16} color={colors.error} />
                <Text style={[typography.label, { color: colors.error, marginLeft: 4 }]}>
                  Clear all
                </Text>
              </TouchableOpacity>
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <EmptyState
            icon="time"
            title="No cleaned images yet"
            message="Clean your first photo and it will appear here."
            actionLabel="Scan with Camera"
            onActionPress={() => navigation.navigate('Scan')}
          />
        }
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
    </View>
  );
}

const styles = StyleSheet.create({
  clearAll: {
    alignItems: 'center',
    flexDirection: 'row',
    padding: 4,
  },
  headerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  root: { flex: 1 },
});
