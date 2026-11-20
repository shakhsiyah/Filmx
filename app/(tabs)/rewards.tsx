import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Alert } from 'react-native';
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
import { ACHIEVEMENTS, MOCK_USER, REWARD_HISTORY } from '@/data';
import type { RewardTask } from '@/data/types';
import * as rewardsService from '@/services/rewards';
import * as rewardedAds from '@/services/rewardedAds';
import { getMonetizationSettings, type MonetizationSettings } from '@/services/monetizationSettings';
import { getSession } from '@/services/auth';
import { useAppStore } from '@/store/useAppStore';

export default function RewardsScreen() {
  const addCoins = useAppStore((s) => s.addCoins);
  const coins = useAppStore((s) => s.user.coins);
  const [rewardTasks, setRewardTasks] = useState<RewardTask[]>([]);
  const [adSettings, setAdSettings] = useState<MonetizationSettings | null>(null);
  const [adRemaining, setAdRemaining] = useState<number | null>(null);
  const [adWatching, setAdWatching] = useState(false);

  // Server-backed daily check-in state. Replaces the hardcoded client-side
  // addCoins(80) call which was spoofable from a modified client.
  const [checkInStatus, setCheckInStatus] = useState<rewardsService.DailyCheckInStatus | null>(null);
  const [checkInClaiming, setCheckInClaiming] = useState(false);
  const streak = checkInStatus?.streak ?? 0;

  useEffect(() => {
    let cancelled = false;
    rewardsService
      .listRewardTasks()
      .then((tasks) => { if (!cancelled) setRewardTasks(tasks); })
      .catch(() => {});
    rewardsService
      .getDailyCheckInStatus()
      .then((s) => { if (!cancelled) setCheckInStatus(s); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const handleClaimCheckIn = async () => {
    if (checkInClaiming || checkInStatus?.claimedToday) return;
    setCheckInClaiming(true);
    try {
      const result = await rewardsService.claimDailyCheckIn();
      if (result.alreadyClaimed) {
        // Someone else's device or a tab that beat us to it — just refresh.
        const fresh = await rewardsService.getDailyCheckInStatus();
        setCheckInStatus(fresh);
        return;
      }
      addCoins(result.coins);
      setCheckInStatus({
        streak: result.streak,
        dayOfCycle: result.dayOfCycle,
        coinsToday: result.coins,
        claimedToday: true,
      });
      Alert.alert('Daily reward', `+${result.coins} coins · ${result.streak}-day streak`);
    } catch (e) {
      Alert.alert('Check-in failed', 'Please try again in a moment.');
    } finally {
      setCheckInClaiming(false);
    }
  };

  // Pull the Payload-driven caps + today's remaining count from the ad_rewards
  // ledger. Exposed via a refresher so we can update after each successful watch.
  const loadAdState = useCallback(async () => {
    try {
      const settings = await getMonetizationSettings();
      setAdSettings(settings);
      if (settings.rewardedAdEnabled) {
        const session = await getSession();
        if (session) {
          const left = await rewardedAds.dailyRewardsRemaining(session.userId, settings.dailyLimitPerUser, settings.adCapResetHours);
          setAdRemaining(left);
        } else {
          setAdRemaining(settings.dailyLimitPerUser);
        }
      }
    } catch { /* leaves card hidden */ }
  }, []);
  useEffect(() => { loadAdState(); }, [loadAdState]);

  const handleWatchAdForCoins = async () => {
    if (adWatching) return;
    setAdWatching(true);
    try {
      const result = await rewardedAds.showRewardedAd({ unit: 'coin_bonus' });
      if (result.granted && typeof result.coins === 'number') {
        addCoins(result.coins);
        Alert.alert('Reward earned', `+${result.coins} coins credited to your wallet.`);
      } else {
        const msg = result.reason === 'daily_limit'
          ? "You've used all your free rewards for today."
          : result.reason === 'no_fill'
            ? 'No ads available right now. Try again in a minute.'
            : 'Please try again.';
        Alert.alert('Ad reward failed', msg);
      }
      await loadAdState();
    } finally {
      setAdWatching(false);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.container}>
      <View style={styles.header}>
        <Text variant="h2">Rewards</Text>
        <CoinPill
          coins={coins}
          size="md"
          lowThreshold={adSettings?.minEpisodeCost}
          onPress={() => router.push('/coin-store')}
        />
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

          {/* Daily check-in — grid is driven by the fixed 7-day reward curve,
              highlights come from server-side streak state. */}
          <View style={styles.daysRow}>
            {[
              { day: 1, reward: 10 },
              { day: 2, reward: 10 },
              { day: 3, reward: 15 },
              { day: 4, reward: 20 },
              { day: 5, reward: 20 },
              { day: 6, reward: 30 },
              { day: 7, reward: 80 },
            ].map((d) => {
              const todayDay = checkInStatus?.dayOfCycle ?? 1;
              const isToday = d.day === todayDay;
              const claimed = d.day < todayDay || (isToday && !!checkInStatus?.claimedToday);
              return (
                <View key={d.day} style={[styles.dayCell, isToday && styles.dayToday, claimed && styles.dayClaimed]}>
                  <Ionicons
                    name={claimed ? 'checkmark' : 'logo-usd'}
                    size={14}
                    color={claimed ? colors.success : isToday ? '#000' : colors.coin}
                  />
                  <Text variant="small" style={{ fontWeight: '700', color: claimed ? colors.success : isToday ? '#000' : colors.text }}>
                    +{d.reward}
                  </Text>
                  <Text variant="small" muted>Day {d.day}</Text>
                </View>
              );
            })}
          </View>
          <Button
            title={
              checkInStatus?.claimedToday
                ? 'Come back tomorrow'
                : checkInClaiming
                  ? 'Claiming…'
                  : `Claim today's ${checkInStatus?.coinsToday ?? 10} coins`
            }
            icon="gift"
            disabled={checkInStatus?.claimedToday || checkInClaiming}
            onPress={handleClaimCheckIn}
            fullWidth
            style={{ marginTop: spacing.md }}
          />
        </LinearGradient>

        {/* Watch-ad card — shown only when the Payload MonetizationSettings
            global has rewardedAdEnabled=true. Hidden silently otherwise.
            Copy adapts when the user is below minEpisodeCost so the goal is
            clear ("watch N more ads to unlock an episode"). */}
        {adSettings?.rewardedAdEnabled && adRemaining !== null && (
          <View style={{ marginTop: spacing.xxl, paddingHorizontal: spacing.lg }}>
            <View style={styles.watchAdCard}>
              <View style={styles.watchAdIcon}>
                <Ionicons name="play" size={22} color={colors.brand} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="bodyBold">Watch an ad, get {adSettings.coinsPerAd} coins</Text>
                <Text variant="small" muted style={{ marginTop: 2 }}>
                  {(() => {
                    if (adRemaining === 0) return 'Come back tomorrow for more free rewards';
                    const needed = Math.max(0, adSettings.minEpisodeCost - coins);
                    if (needed > 0) {
                      const adsNeeded = Math.ceil(needed / adSettings.coinsPerAd);
                      return `${needed} coins to unlock an episode · ~${adsNeeded} more ${adsNeeded === 1 ? 'ad' : 'ads'}`;
                    }
                    return `${adRemaining} of ${adSettings.dailyLimitPerUser} free rewards left today`;
                  })()}
                </Text>
              </View>
              <Button
                title={adWatching ? 'Loading…' : 'Watch'}
                size="sm"
                disabled={adRemaining === 0 || adWatching}
                onPress={handleWatchAdForCoins}
              />
            </View>
          </View>
        )}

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
                    title={isAd ? (adWatching ? '…' : `+${t.reward}`) : t.cta ?? 'Go'}
                    icon={isAd ? 'play' : undefined}
                    size="sm"
                    variant={isAd ? 'primary' : 'outline'}
                    disabled={isAd && (adWatching || adRemaining === 0)}
                    onPress={() => { if (isAd) handleWatchAdForCoins(); }}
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
  watchAdCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: 'rgba(229,9,20,0.08)',
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1, borderColor: 'rgba(229,9,20,0.35)',
  },
  watchAdIcon: {
    width: 46, height: 46, borderRadius: 23,
    backgroundColor: 'rgba(229,9,20,0.25)',
    alignItems: 'center', justifyContent: 'center',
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
