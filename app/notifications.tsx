import React, { useEffect, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Chip } from '@/components/ui/Chip';
import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/spacing';
import type { Notification } from '@/data/types';
import * as notificationsService from '@/services/notifications';
import { getSession } from '@/services/auth';

const FILTERS = ['All', 'New episodes', 'Promos', 'Rewards', 'System'] as const;

export default function NotificationsScreen() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const [items, setItems] = useState<Notification[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const session = await getSession();
      if (!session) { if (!cancelled) setItems([]); return; }
      try {
        const n = await notificationsService.listNotifications(session.userId, 100);
        if (!cancelled) setItems(n);
      } catch (e) {
        if (!cancelled) setItems([]);
        if (__DEV__) console.warn('Notifications load failed', e);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const markAllRead = async () => {
    const session = await getSession();
    if (!session) return;
    try {
      await notificationsService.markAllNotificationsRead(session.userId);
      setItems((prev) => prev?.map((n) => ({ ...n, read: true })) ?? null);
    } catch (e) { if (__DEV__) console.warn('markAllRead failed', e); }
  };

  const filtered = (items ?? []).filter((n) => {
    if (filter === 'All') return true;
    if (filter === 'New episodes') return n.type === 'new_episode';
    if (filter === 'Promos') return n.type === 'promo';
    if (filter === 'Rewards') return n.type === 'reward';
    if (filter === 'System') return n.type === 'system';
    return true;
  });

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <Text variant="title">Notifications</Text>
        <Pressable hitSlop={10} onPress={markAllRead}>
          <Text variant="caption" style={{ color: colors.brand, fontWeight: '700' }}>Mark all read</Text>
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {FILTERS.map((f) => (
          <Chip key={f} label={f} active={filter === f} onPress={() => setFilter(f)} />
        ))}
      </ScrollView>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 60 }}>
        {items === null ? (
          <View style={styles.empty}><ActivityIndicator color={colors.brand} /></View>
        ) : filtered.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="notifications-off" size={40} color={colors.textMuted} />
            <Text variant="h3" style={{ marginTop: spacing.md }}>No notifications</Text>
            <Text variant="body" muted align="center" style={{ marginTop: spacing.sm }}>
              You're all caught up.
            </Text>
          </View>
        ) : (
          filtered.map((n) => (
            <Pressable key={n.id} style={[styles.row, !n.read && styles.unread]}>
              {n.posterUrl ? (
                <Image source={{ uri: n.posterUrl }} style={styles.thumb} />
              ) : (
                <View style={[styles.thumb, styles.iconThumb]}>
                  <Ionicons
                    name={
                      n.type === 'promo' ? 'pricetag' :
                      n.type === 'reward' ? 'gift' :
                      n.type === 'system' ? 'settings' : 'notifications'
                    }
                    size={20}
                    color={colors.text}
                  />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text variant="bodyBold" numberOfLines={1} style={{ flex: 1 }}>{n.title}</Text>
                  {!n.read ? <View style={styles.dot} /> : null}
                </View>
                <Text variant="caption" muted numberOfLines={2} style={{ marginTop: 2 }}>{n.body}</Text>
                <Text variant="small" dim style={{ marginTop: 4 }}>
                  {new Date(n.timestamp).toLocaleString()}
                </Text>
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingBottom: spacing.sm,
  },
  filters: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  row: {
    flexDirection: 'row', gap: spacing.md,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
    borderBottomWidth: 1, borderBottomColor: colors.divider,
  },
  unread: { backgroundColor: 'rgba(229,9,20,0.05)' },
  thumb: { width: 48, height: 48, borderRadius: radius.sm, backgroundColor: colors.surface },
  iconThumb: { alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.brand },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.huge,
    paddingHorizontal: spacing.xl,
  },
});
