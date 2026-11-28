import React, { useEffect, useState, useMemo } from 'react';
import { View, ScrollView, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Chip } from '@/components/ui/Chip';
import { useTheme } from '@/theme/ThemeContext';
import { type AppColors } from '@/theme/palettes';
import { radius, spacing } from '@/theme/spacing';
import type { CoinTransaction } from '@/data/types';
import * as monetisation from '@/services/monetisation';
import { getSession } from '@/services/auth';

const FILTERS = ['All', 'Purchases', 'Spent', 'Rewards'] as const;

export default function PurchaseHistoryScreen() {
  const { colors } = useTheme();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const [all, setAll] = useState<CoinTransaction[] | null>(null);
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: spacing.lg, paddingBottom: spacing.md,
    },
    statsRow: {
      flexDirection: 'row', gap: spacing.md, paddingHorizontal: spacing.lg, marginBottom: spacing.lg,
    },
    statCard: {
      flex: 1,
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1, borderColor: colors.border,
      padding: spacing.md,
    },
    filters: {
      paddingHorizontal: spacing.lg,
      marginBottom: spacing.lg,
    },
    row: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.md,
      paddingVertical: spacing.md,
      borderBottomWidth: 1, borderBottomColor: colors.divider,
    },
    rowIcon: {
      width: 36, height: 36, borderRadius: 18,
      alignItems: 'center', justifyContent: 'center',
    },
  }), [colors]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const session = await getSession();
      if (!session) { if (!cancelled) setAll([]); return; }
      try {
        const txs = await monetisation.listCoinTransactions(session.userId, 200);
        if (!cancelled) setAll(txs);
      } catch (e) {
        if (!cancelled) setAll([]);
        if (__DEV__) console.warn('Purchase history load failed', e);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const txs = useMemo(() => {
    const list = all ?? [];
    if (filter === 'All') return list;
    if (filter === 'Purchases') return list.filter((t) => t.type === 'purchase');
    if (filter === 'Spent') return list.filter((t) => t.type === 'spend');
    return list.filter((t) => t.type === 'reward');
  }, [filter, all]);

  const list = all ?? [];
  const spent = list.filter((t) => t.type === 'spend').reduce((s, t) => s + Math.abs(t.amount), 0);
  const earned = list.filter((t) => t.type === 'reward').reduce((s, t) => s + t.amount, 0);
  const purchased = list.filter((t) => t.type === 'purchase').reduce((s, t) => s + t.amount, 0);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <Text variant="title">Purchase History</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 60 }}>
        {/* Stats summary */}
        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <Ionicons name="card" size={18} color={colors.success} />
            <Text variant="caption" muted style={{ marginTop: 4 }}>Purchased</Text>
            <Text variant="h3">{purchased.toLocaleString()}</Text>
          </View>
          <View style={styles.statCard}>
            <Ionicons name="gift" size={18} color={colors.gold} />
            <Text variant="caption" muted style={{ marginTop: 4 }}>Earned</Text>
            <Text variant="h3">{earned.toLocaleString()}</Text>
          </View>
          <View style={styles.statCard}>
            <Ionicons name="lock-closed" size={18} color={colors.brand} />
            <Text variant="caption" muted style={{ marginTop: 4 }}>Spent</Text>
            <Text variant="h3">{spent.toLocaleString()}</Text>
          </View>
        </View>

        {/* Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          {FILTERS.map((f) => (
            <Chip key={f} label={f} active={filter === f} onPress={() => setFilter(f)} />
          ))}
        </ScrollView>

        {/* List */}
        <View style={{ paddingHorizontal: spacing.lg }}>
          {all === null && (
            <View style={{ paddingVertical: spacing.xl, alignItems: 'center' }}>
              <ActivityIndicator color={colors.brand} />
            </View>
          )}
          {txs.map((t) => (
            <View key={t.id} style={styles.row}>
              <View style={[styles.rowIcon, { backgroundColor: bgFor(t.type) }]}>
                <Ionicons name={iconFor(t.type)} size={16} color={fgFor(t.type, colors)} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="bodyBold" numberOfLines={1}>{t.label}</Text>
                <Text variant="small" muted>{new Date(t.timestamp).toLocaleString()}</Text>
              </View>
              <Text variant="bodyBold" style={{ color: t.amount > 0 ? colors.success : colors.danger }}>
                {t.amount > 0 ? `+${t.amount}` : t.amount}
              </Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const iconFor = (type: string): any => (type === 'purchase' ? 'card' : type === 'reward' ? 'gift' : type === 'refund' ? 'return-up-back' : 'lock-closed');
const bgFor = (type: string) => (type === 'reward' ? 'rgba(245,197,66,0.14)' : type === 'purchase' ? 'rgba(34,197,94,0.14)' : 'rgba(229,9,20,0.14)');
const fgFor = (type: string, colors: AppColors) =>
  type === 'reward' ? colors.gold : type === 'purchase' ? colors.success : colors.brand;
