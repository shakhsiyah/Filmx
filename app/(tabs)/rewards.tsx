import React, { useEffect, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { CoinPill } from '@/components/drama/CoinPill';
import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/spacing';
// Daily check-in + achievements are still display-only mocks.
// REWARD_TASKS now comes from Payload via services.rewards.
import { ACHIEVEMENTS, DAILY_CHECK_IN, MOCK_USER, REWARD_HISTORY } from '@/data';
import type { RewardTask } from '@/data/types';
import * as rewardsService from '@/services/rewards';
import { useAppStore } from '@/store/useAppStore';

export default function RewardsScreen() {
  const addCoins = useAppStore((s) => s.addCoins);
  const coins = useAppStore((s) => s.user.coins);
  const streak = useAppStore((s) => s.user.streakDays);
  const [rewardTasks, setRewardTasks] = useState<RewardTask[]>([]);

  useEffect(() => {
    let cancelled = false;
    rewardsService
      .listRewardTasks()
      .then((tasks) => { if (!cancelled) setRewardTasks(tasks); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  return (
    <SafeAreaView edges={['top']} style={styles.container}>
      <View style={styles.header}>
        <Text variant="h2">Rewards</Text>
        <CoinPill coins={coins} size="md" onPress={() => router.push('/coin-store')} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 140 }}>
        {/* Streak hero */}
        <LinearGradient colors={['#1a0404', '#0A0A0C']} style={styles.streakHero}>
          <View style={styles.streakRow}>
            <View style={styles.flame}>
              <Ionicons name="flame" size={28} color={colors.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="overline" muted>CURRENT STREAK</Text>
              <Text variant="h1">{streak} days</Text>
              <Text variant="caption" muted>Keep watching daily to grow your rewards.</Text>
            </View>
          </View>

          {/* Daily check-in */}
          <View style={styles.daysRow}>
            {DAILY_CHECK_IN.map((d) => (
              <View key={d.day} style={[styles.dayCell, d.isToday && styles.dayToday, d.claimed && styles.dayClaimed]}>
                <Ionicons
                  name={d.claimed ? 'checkmark' : 'logo-usd'}
                  size={14}
                  color={d.claimed ? colors.success : d.isToday ? '#000' : colors.coin}
                />
                <Text variant="small" style={{ fontWeight: '700', color: d.claimed ? colors.success : d.isToday ? '#000' : colors.text }}>
                  +{d.reward}
                </Text>
                <Text variant="small" muted>Day {d.day}</Text>
              </View>
            ))}
          </View>
          <Button title="Claim today's 80 coins" icon="gift" onPress={() => addCoins(80)} fullWidth style={{ marginTop: spacing.md }} />
        </LinearGradient>

        {/* Earn coins tasks */}
        <View style={{ marginTop: spacing.xxl }}>
          <SectionHeader title="Earn more coins" subtitle="Complete tasks, watch ads, invite friends" />
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
            {rewardTasks.map((t) => {
              const isAd = t.id === 'rt-1';
              const hasProgress = typeof t.progress === 'number' && typeof t.total === 'number';
              return (
                <View key={t.id} style={styles.taskRow}>
                  <View style={styles.taskIcon}>
                    <Ionicons name={t.icon as any} size={20} color={colors.brand} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyBold">{t.title}</Text>
                    <Text variant="small" muted style={{ marginTop: 2 }}>{t.description}</Text>
                    {hasProgress ? (
                      <View style={{ marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                        <ProgressBar progress={(t.progress ?? 0) / (t.total ?? 1)} height={4} style={{ flex: 1 }} />
                        <Text variant="small" muted>{t.progress}/{t.total}</Text>
                      </View>
                    ) : null}
                  </View>
                  <Button
                    title={isAd ? `+${t.reward}` : t.cta ?? 'Go'}
                    icon={isAd ? 'play' : undefined}
                    size="sm"
                    variant={isAd ? 'primary' : 'outline'}
                    onPress={() => isAd && addCoins(t.reward)}
                  />
                </View>
              );
            })}
          </View>
        </View>

        {/* Referral */}
        <View style={{ marginTop: spacing.xxl, paddingHorizontal: spacing.lg }}>
          <LinearGradient colors={['#2a1a06', '#0A0A0C']} style={styles.referCard}>
            <Ionicons name="people" size={28} color={colors.gold} />
            <View style={{ flex: 1 }}>
              <Text variant="title">Invite friends. Earn 100 coins each.</Text>
              <Text variant="caption" muted style={{ marginTop: 4 }}>They get a welcome bonus. You get coins for every friend who signs up.</Text>
            </View>
            <Button title="Invite" variant="gold" size="sm" />
          </LinearGradient>
        </View>

        {/* Achievements */}
        <View style={{ marginTop: spacing.xxl }}>
          <SectionHeader title="Achievements" />
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
            {ACHIEVEMENTS.map((a) => (
              <View key={a.id} style={[styles.achievementRow, a.unlocked && styles.achievementUnlocked]}>
                <View style={[styles.achievementIcon, a.unlocked && { backgroundColor: 'rgba(245,197,66,0.14)' }]}>
                  <Ionicons name={a.icon as any} size={20} color={a.unlocked ? colors.gold : colors.textMuted} />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <Text variant="bodyBold">{a.title}</Text>
                    {a.unlocked ? <Ionicons name="checkmark-circle" size={14} color={colors.success} /> : null}
                  </View>
                  <Text variant="small" muted>{a.description}</Text>
                  <View style={{ marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <ProgressBar progress={a.progress / a.total} height={4} style={{ flex: 1 }} />
                    <Text variant="small" muted>{a.progress}/{a.total}</Text>
                  </View>
                </View>
                <View style={styles.rewardChip}>
                  <Ionicons name="logo-usd" size={12} color={colors.coin} />
                  <Text variant="small" style={{ color: colors.coin, fontWeight: '700' }}>{a.reward}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* History */}
        <View style={{ marginTop: spacing.xxl }}>
          <SectionHeader title="Recent activity" actionLabel="View all" onActionPress={() => router.push('/purchase-history')} />
          <View style={{ paddingHorizontal: spacing.lg }}>
            {REWARD_HISTORY.map((h) => (
              <View key={h.id} style={styles.historyRow}>
                <View style={styles.historyIcon}>
                  <Ionicons name="gift-outline" size={16} color={colors.textMuted} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyBold">{h.label}</Text>
                  <Text variant="small" muted>{new Date(h.timestamp).toLocaleDateString()}</Text>
                </View>
                <Text variant="bodyBold" style={{ color: colors.success }}>+{h.amount}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  streakHero: {
    marginHorizontal: spacing.lg,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  streakRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flame: { width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(229,9,20,0.15)', alignItems: 'center', justifyContent: 'center' },
  daysRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.lg },
  dayCell: {
    width: 44,
    height: 70,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  dayClaimed: { backgroundColor: 'rgba(34,197,94,0.12)', borderWidth: 1, borderColor: 'rgba(34,197,94,0.3)' },
  dayToday: { backgroundColor: colors.gold },
  taskRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.surface, padding: spacing.md,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
  },
  taskIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(229,9,20,0.14)', alignItems: 'center', justifyContent: 'center' },
  referCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  achievementRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.surface, padding: spacing.md,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
  },
  achievementUnlocked: { borderColor: 'rgba(245,197,66,0.4)' },
  achievementIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  rewardChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: 'rgba(255,184,0,0.12)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.sm,
  },
  historyRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider,
  },
  historyIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
});
