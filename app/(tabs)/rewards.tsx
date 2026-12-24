import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Alert, Image, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { CoinPill } from '@/components/drama/CoinPill';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
// Daily check-in + achievements are still display-only mocks.
// REWARD_TASKS now comes from Payload via services.rewards.
import { MOCK_USER } from '@/data';
import type { RewardTask, RewardHistoryEntry } from '@/data/types';
import * as rewardsService from '@/services/rewards';
import * as rewardedAds from '@/services/rewardedAds';
import { getMonetizationSettings, type MonetizationSettings } from '@/services/monetizationSettings';
import { getSession } from '@/services/auth';
import { shouldUseMock } from '@/lib/env';
import { useAppStore } from '@/store/useAppStore';
import { useIsTablet } from '@/lib/useDeviceLayout';
import { TabletCentered } from '@/components/tablet/TabletParts';

function RewardsScreen() {
  const { colors } = useTheme();
  const addCoins = useAppStore((s) => s.addCoins);
  const coins = useAppStore((s) => s.user.coins);
  const styles = useMemo(() => StyleSheet.create({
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
  }), [colors]);
  const [rewardTasks, setRewardTasks] = useState<RewardTask[]>([]);
  // Per-task progress keyed by task id. Populated after rewardTasks loads.
  const [taskProgress, setTaskProgress] = useState<Record<string, rewardsService.RewardTaskProgress>>({});
  const [claiming, setClaiming] = useState<string | null>(null);
  const [history, setHistory] = useState<RewardHistoryEntry[]>([]);
  type AchievementRow = Awaited<ReturnType<typeof rewardsService.listAchievements>>[number];
  const [achievements, setAchievements] = useState<AchievementRow[]>([]);
  const [achievementProgress, setAchievementProgress] = useState<Record<string, rewardsService.RewardTaskProgress>>({});
  const [adSettings, setAdSettings] = useState<MonetizationSettings | null>(null);
  const [adRemaining, setAdRemaining] = useState<number | null>(null);
  const [adWatching, setAdWatching] = useState(false);

  // Server-backed daily check-in state. Replaces the hardcoded client-side
  // addCoins(80) call which was spoofable from a modified client.
  const [checkInStatus, setCheckInStatus] = useState<rewardsService.DailyCheckInStatus | null>(null);
  const [checkInClaiming, setCheckInClaiming] = useState(false);
  const streak = checkInStatus?.streak ?? 0;

  // Load progress for each task in parallel. Called after the task list
  // arrives and again after a successful claim so the UI reflects the
  // "already claimed" state without a full reload.
  const loadTaskProgress = useCallback(async (tasks: RewardTask[]) => {
    if (shouldUseMock()) return;
    const results = await Promise.all(
      tasks
        // Skip the ad task — it has its own ledger and renders via adRemaining.
        .filter((t) => t.id !== 'rt-1' && t.kind)
        .map(async (t) => {
          try {
            const p = await rewardsService.getRewardTaskProgress(
              t.id,
              t.kind!,
              t.total ?? 1,
              (t.cooldown ?? 'none'),
            );
            return [t.id, p] as const;
          } catch { return null; }
        }),
    );
    const next: Record<string, rewardsService.RewardTaskProgress> = {};
    for (const r of results) if (r) next[r[0]] = r[1];
    setTaskProgress(next);
  }, []);

  // Pull the user's recent wallet credits (reward_task, daily check-in,
  // promo, purchase, etc). Fed by coin_transactions, labelled in the
  // service. Refreshed on focus so a fresh claim shows up immediately.
  const loadHistory = useCallback(async () => {
    if (shouldUseMock()) return;
    try {
      const session = await getSession();
      if (!session) return;
      const rows = await rewardsService.listRewardHistory(session.userId, 10);
      setHistory(rows);
    } catch { /* leave stale history visible */ }
  }, []);

  // Pull live per-achievement progress. Achievements are always one-shot
  // ('none' cooldown), so the period key is always null.
  const loadAchievementProgress = useCallback(async (list: AchievementRow[]) => {
    if (shouldUseMock()) return;
    const results = await Promise.all(
      list.map(async (a) => {
        try {
          const p = await rewardsService.getRewardTaskProgress(a.id, a.kind, a.total, 'none');
          return [a.id, p] as const;
        } catch { return null; }
      }),
    );
    const next: Record<string, rewardsService.RewardTaskProgress> = {};
    for (const r of results) if (r) next[r[0]] = r[1];
    setAchievementProgress(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    rewardsService
      .listRewardTasks()
      .then((tasks) => {
        if (cancelled) return;
        setRewardTasks(tasks);
        loadTaskProgress(tasks);
      })
      .catch(() => {});
    rewardsService
      .getDailyCheckInStatus()
      .then((s) => { if (!cancelled) setCheckInStatus(s); })
      .catch(() => {});
    loadHistory();
    rewardsService
      .listAchievements()
      .then((list) => {
        if (cancelled) return;
        setAchievements(list);
        loadAchievementProgress(list);
      })
      .catch((err) => {
        // Make the failure visible in Metro — silent swallow here is what
        // made "Complete your profile" look broken for hours.
        if (__DEV__) console.warn('[rewards] listAchievements failed:', err);
      });
    return () => { cancelled = true; };
  }, [loadTaskProgress, loadHistory, loadAchievementProgress]);

  // Re-check progress every time the Rewards tab regains focus. Covers the
  // common flow: user taps Go on "Complete your profile" → Settings → Edit
  // → Save → Back to Rewards. Without this, the tab shows the cached
  // pre-edit progress and the Claim button never appears.
  useFocusEffect(
    React.useCallback(() => {
      if (rewardTasks.length > 0) loadTaskProgress(rewardTasks);
      if (achievements.length > 0) loadAchievementProgress(achievements);
      loadHistory();
    }, [rewardTasks, loadTaskProgress, achievements, loadAchievementProgress, loadHistory]),
  );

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

  // Scroll-to-top handler used by same-screen task actions
  // (daily_check_in, watch_ad). Both panels live above the Earn-more list so
  // scrolling to 0 reveals them.
  const scrollRef = useRef<React.ElementRef<typeof ScrollView> | null>(null);
  const scrollToTop = () => scrollRef.current?.scrollTo({ y: 0, animated: true });

  const handleTaskAction = (task: RewardTask) => {
    switch (task.action) {
      case 'daily_check_in':
      case 'watch_ad':
        scrollToTop();
        return;
      case 'open_home':       router.push('/(tabs)/home'); return;
      case 'open_discover':   router.push('/(tabs)/discover'); return;
      case 'open_profile':    router.push('/(tabs)/profile'); return;
      case 'open_settings':   router.push('/settings'); return;
      case 'open_coin_store': router.push('/coin-store'); return;
      case 'open_vip':        router.push('/vip'); return;
      case 'custom_url': {
        const link = (task.customDeepLink ?? '').trim();
        if (!link) return;
        // Absolute URLs (filmx://..., https://...) go through Linking so
        // they can escape the router if needed. In-app routes start with "/".
        if (link.startsWith('/')) router.push(link as any);
        else Linking.openURL(link).catch(() => {});
        return;
      }
      case 'none':
      default:
        return;
    }
  };

  // Credit coins for a completed non-ad task. The claim-reward Edge Function
  // re-fetches rewardCoins from Payload (client can't spoof the amount) and
  // enforces idempotency per (user, task, period) via a unique constraint.
  const handleClaimTask = async (task: RewardTask) => {
    if (claiming || !task.kind) return;
    const prog = taskProgress[task.id];
    if (!prog?.claimable) return;
    setClaiming(task.id);
    try {
      const result = await rewardsService.claimRewardTask({ taskId: task.id });
      if (result.claimed && result.coinsAwarded > 0) {
        addCoins(result.coinsAwarded);
      }
      setTaskProgress((prev) => ({
        ...prev,
        [task.id]: { ...prog, claimable: false, alreadyClaimed: true },
      }));
      Alert.alert('Reward claimed', `+${result.coinsAwarded} coins`);
    } catch (e) {
      Alert.alert('Claim failed', 'Please try again in a moment.');
    } finally {
      setClaiming(null);
    }
  };

  // Same server-verified claim path as reward tasks — passes collection
  // so the Edge Function fetches rewardCoins from the right Payload slug.
  const handleClaimAchievement = async (ach: AchievementRow) => {
    const prog = achievementProgress[ach.id];
    if (claiming || !prog?.claimable) return;
    setClaiming(ach.id);
    try {
      const result = await rewardsService.claimRewardTask({
        taskId: ach.id,
        collection: 'achievements',
      });
      if (result.claimed && result.coinsAwarded > 0) addCoins(result.coinsAwarded);
      setAchievementProgress((prev) => ({
        ...prev,
        [ach.id]: { ...prog, claimable: false, alreadyClaimed: true },
      }));
      Alert.alert('Achievement unlocked', `+${result.coinsAwarded} coins`);
      loadHistory();
    } catch {
      Alert.alert('Claim failed', 'Please try again in a moment.');
    } finally {
      setClaiming(null);
    }
  };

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

      <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 140 }}>
        {/* Streak hero */}
        <LinearGradient colors={['#1a0404', '#0A0A0C']} style={styles.streakHero}>
          <View style={styles.streakRow}>
            <View style={styles.flame}>
              <Ionicons name="flame" size={28} color={colors.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="overline" style={{ color: colors.onMediaMuted }}>CURRENT STREAK</Text>
              <Text variant="h1" style={{ color: colors.onMedia }}>{streak} days</Text>
              <Text variant="caption" style={{ color: colors.onMediaMuted }}>Keep watching daily to grow your rewards.</Text>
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
                  <Text
                    variant="small"
                    // Match the +N label above: dark on the gold "today"
                    // tile, muted otherwise. `muted` on gold was unreadable.
                    muted={!isToday}
                    style={isToday ? { color: '#000', fontWeight: '700' } : undefined}
                  >
                    Day {d.day}
                  </Text>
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
              // Legacy special-case kept so the old rt-1 "Watch an ad" row (if
              // still present) uses the rewarded-ad flow directly. New tasks
              // should set action='watch_ad' which scrolls up to the ad card.
              const isAd = t.id === 'rt-1';
              const prog = taskProgress[t.id];
              const hasProgress = !isAd && prog && typeof t.total === 'number';
              const claimable = !isAd && prog?.claimable === true;
              const alreadyClaimed = !isAd && prog?.alreadyClaimed === true;
              const isClaimingThis = claiming === t.id;
              return (
                <View key={t.id} style={styles.taskRow}>
                  <View style={styles.taskIcon}>
                    {t.iconKind === 'image' && t.icon ? (
                      <Image source={{ uri: t.icon }} style={{ width: 22, height: 22, borderRadius: 4 }} />
                    ) : (
                      <Ionicons name={(t.icon || 'star-outline') as any} size={20} color={colors.brand} />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyBold">{t.title}</Text>
                    <Text variant="small" muted style={{ marginTop: 2 }}>{t.description}</Text>
                    {hasProgress ? (
                      <View style={{ marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                        <ProgressBar progress={Math.min(1, (prog!.progress) / (t.total ?? 1))} height={4} style={{ flex: 1 }} />
                        <Text variant="small" muted>{Math.min(prog!.progress, t.total ?? 0)}/{t.total}</Text>
                      </View>
                    ) : null}
                  </View>
                  <Button
                    title={
                      isAd
                        ? (adWatching ? '…' : `+${t.reward}`)
                        : alreadyClaimed
                          ? 'Claimed'
                          : claimable
                            ? (isClaimingThis ? '…' : `Claim +${t.reward}`)
                            : t.cta ?? 'Go'
                    }
                    icon={isAd ? 'play' : claimable ? 'gift-outline' : undefined}
                    size="sm"
                    variant={isAd || claimable ? 'primary' : 'outline'}
                    disabled={
                      (isAd && (adWatching || adRemaining === 0)) ||
                      alreadyClaimed ||
                      isClaimingThis
                    }
                    onPress={() => {
                      if (isAd) { handleWatchAdForCoins(); return; }
                      if (claimable) { handleClaimTask(t); return; }
                      handleTaskAction(t);
                    }}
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
              <Text variant="title" style={{ color: colors.onMedia }}>Invite friends. Earn 100 coins each.</Text>
              <Text variant="caption" style={{ marginTop: 4, color: colors.onMediaMuted }}>They get a welcome bonus. You get coins for every friend who signs up.</Text>
            </View>
            <Button title="Invite" variant="gold" size="sm" />
          </LinearGradient>
        </View>

        {/* Achievements */}
        <View style={{ marginTop: spacing.xxl }}>
          <SectionHeader title="Achievements" />
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
            {achievements.length === 0 ? (
              <Text variant="small" muted style={{ paddingVertical: spacing.md }}>
                No achievements loaded. Pull-to-refresh or check your connection.
              </Text>
            ) : (
              achievements.map((a) => {
                const prog = achievementProgress[a.id];
                const progress = Math.min(prog?.progress ?? 0, a.total);
                const unlocked = Boolean(prog?.alreadyClaimed);
                const claimable = Boolean(prog?.claimable);
                const isClaimingThis = claiming === a.id;
                return (
                  <View key={a.id} style={[styles.achievementRow, unlocked && styles.achievementUnlocked]}>
                    <View style={[styles.achievementIcon, unlocked && { backgroundColor: 'rgba(245,197,66,0.14)' }]}>
                      <Ionicons name={(a.icon || 'trophy-outline') as any} size={20} color={unlocked ? colors.gold : colors.textMuted} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                        <Text variant="bodyBold">{a.title}</Text>
                        {unlocked ? <Ionicons name="checkmark-circle" size={14} color={colors.success} /> : null}
                      </View>
                      <Text variant="small" muted>{a.description}</Text>
                      <View style={{ marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                        <ProgressBar progress={progress / Math.max(a.total, 1)} height={4} style={{ flex: 1 }} />
                        <Text variant="small" muted>{progress}/{a.total}</Text>
                      </View>
                    </View>
                    {claimable ? (
                      <Button
                        title={isClaimingThis ? '…' : `Claim +${a.reward}`}
                        icon="gift-outline"
                        size="sm"
                        variant="primary"
                        disabled={isClaimingThis}
                        onPress={() => handleClaimAchievement(a)}
                      />
                    ) : (
                      <View style={styles.rewardChip}>
                        <Ionicons name="logo-usd" size={12} color={colors.coin} />
                        <Text variant="small" style={{ color: colors.coin, fontWeight: '700' }}>{a.reward}</Text>
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </View>
        </View>

        {/* History */}
        <View style={{ marginTop: spacing.xxl }}>
          <SectionHeader title="Recent activity" actionLabel="View all" onActionPress={() => router.push('/purchase-history')} />
          <View style={{ paddingHorizontal: spacing.lg }}>
            {history.length === 0 ? (
              <Text variant="small" muted style={{ paddingVertical: spacing.md }}>
                No coin activity yet — earn your first coins above.
              </Text>
            ) : (
              history.map((h) => (
                <View key={h.id} style={styles.historyRow}>
                  <View style={styles.historyIcon}>
                    <Ionicons name={historyIconFor(h.source)} size={16} color={colors.textMuted} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyBold">{h.label}</Text>
                    <Text variant="small" muted>{new Date(h.timestamp).toLocaleDateString()}</Text>
                  </View>
                  <Text variant="bodyBold" style={{ color: colors.success }}>+{h.amount}</Text>
                </View>
              ))
            )}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// Icon per credit source. Falls back to gift for unknown kinds.
const historyIconFor = (source: RewardHistoryEntry['source']): any => {
  switch (source) {
    case 'daily': return 'calendar-outline';
    case 'ads': return 'play-circle-outline';
    case 'referral': return 'people-outline';
    case 'achievement': return 'trophy-outline';
    case 'promo': return 'pricetag-outline';
    case 'purchase': return 'card-outline';
    default: return 'gift-outline';
  }
};

/**
 * Tablets (iPad + Android tablets) get their own layout; phones get the
 * original screen above, unchanged.
 */
export default function RewardsScreenRoute() {
  const isTablet = useIsTablet();
  return isTablet ? <TabletCentered><RewardsScreen /></TabletCentered> : <RewardsScreen />;
}
