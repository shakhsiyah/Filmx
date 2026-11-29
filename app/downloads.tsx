import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { View, StyleSheet, Pressable, ScrollView, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { spacing, radius } from '@/theme/spacing';
import * as offline from '@/services/offline';
import { useDownloadsStore } from '@/store/useDownloadsStore';

/** Downloads list + usage summary. Reached from Settings → Downloads. */
export default function DownloadsScreen() {
  const { colors } = useTheme();
  const [entries, setEntries] = useState<offline.OfflineEntry[]>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const list = await offline.listDownloads();
    setEntries(list);
    setTotalBytes(list.reduce((s, e) => s + (e.sizeBytes ?? 0), 0));
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const confirmDelete = (entry: offline.OfflineEntry) => {
    Alert.alert(
      `Delete "${entry.dramaTitle}" Ep ${entry.episodeNumber}?`,
      'Frees up space on this device. You can download it again later.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await useDownloadsStore.getState().remove(entry.episodeId);
            load();
          },
        },
      ],
    );
  };

  const confirmClearAll = () => {
    if (entries.length === 0) return;
    Alert.alert(
      'Delete all downloads?',
      'Frees up every downloaded episode across all dramas.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete all',
          style: 'destructive',
          onPress: async () => {
            await useDownloadsStore.getState().clearAll();
            load();
          },
        },
      ],
    );
  };

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
    },
    summary: {
      marginHorizontal: spacing.lg, marginBottom: spacing.md,
      padding: spacing.md,
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1, borderColor: colors.border,
      flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    },
    row: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.md,
      paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
      borderBottomWidth: 1, borderBottomColor: colors.divider,
    },
    rowIcon: {
      width: 44, height: 44, borderRadius: 8,
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center', justifyContent: 'center',
    },
    deleteBtn: {
      width: 36, height: 36, borderRadius: 18,
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: 'rgba(239,68,68,0.14)',
    },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xxl },
  }), [colors]);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <Text variant="title">Downloads</Text>
        {entries.length > 0 ? (
          <Pressable onPress={confirmClearAll} hitSlop={10}>
            <Text variant="caption" style={{ color: colors.danger, fontWeight: '700' }}>Clear all</Text>
          </Pressable>
        ) : (
          <View style={{ width: 24 }} />
        )}
      </View>

      <View style={styles.summary}>
        <Ionicons name="cloud-download" size={22} color={colors.brand} />
        <View style={{ flex: 1 }}>
          <Text variant="bodyBold">
            {entries.length} episode{entries.length === 1 ? '' : 's'} offline
          </Text>
          <Text variant="small" muted>{formatBytes(totalBytes)} used on this device</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 60 }}>
        {loading ? (
          <View style={styles.centered}>
            <Text variant="body" muted>Loading…</Text>
          </View>
        ) : entries.length === 0 ? (
          <View style={styles.centered}>
            <Ionicons name="download-outline" size={42} color={colors.textMuted} />
            <Text variant="title" style={{ marginTop: spacing.md }}>No downloads yet</Text>
            <Text variant="body" muted align="center" style={{ marginTop: spacing.sm }}>
              Open any drama, tap the download icon on an episode to save it for offline watching.
            </Text>
          </View>
        ) : (
          entries.map((e) => (
            <Pressable
              key={e.episodeId}
              onPress={() => router.push({
                pathname: '/player',
                params: { dramaId: e.dramaId, episodeNumber: String(e.episodeNumber) },
              })}
              style={styles.row}
            >
              <View style={styles.rowIcon}>
                <Ionicons name="film" size={20} color={colors.text} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="bodyBold" numberOfLines={1}>{e.dramaTitle}</Text>
                <Text variant="small" muted>
                  Ep {e.episodeNumber} · {formatBytes(e.sizeBytes)} · {licenseLabel(e.licenseReason)}
                </Text>
              </View>
              <Pressable
                onPress={() => confirmDelete(e)}
                hitSlop={10}
                style={styles.deleteBtn}
              >
                <Ionicons name="trash-outline" size={18} color={colors.danger} />
              </Pressable>
            </Pressable>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const formatBytes = (b: number): string => {
  if (!b) return '0 MB';
  const mb = b / (1024 * 1024);
  if (mb < 1) return `${Math.round(b / 1024)} KB`;
  if (mb < 1024) return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
};

const licenseLabel = (reason: string): string => {
  switch (reason) {
    case 'vip': return 'VIP';
    case 'coins_unlock': return 'Unlocked';
    case 'free': return 'Free';
    case 'ad_unlock': return 'Ad reward';
    default: return 'License active';
  }
};
