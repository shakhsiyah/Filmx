import React, { useMemo } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/theme/ThemeContext';
import { type AppColors } from '@/theme/palettes';
import { radius, spacing } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import { useBranding } from '@/services/branding';
import * as purchases from '@/services/purchases';
import { getSession } from '@/services/auth';
import { shouldUseMock } from '@/lib/env';

type RowProps = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  hint?: string;
  onPress?: () => void;
  danger?: boolean;
};

function SettingsRow({
  icon,
  label,
  hint,
  onPress,
  danger,
  colors,
  styles,
}: RowProps & { colors: AppColors; styles: any }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }]}>
      <View style={[styles.rowIcon, danger && { backgroundColor: 'rgba(239,68,68,0.14)' }]}>
        <Ionicons name={icon} size={18} color={danger ? colors.danger : colors.text} />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyBold" color={danger ? colors.danger : undefined}>{label}</Text>
        {hint ? <Text variant="small" muted style={{ marginTop: 2 }}>{hint}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </Pressable>
  );
}

export default function ProfileScreen() {
  const { colors } = useTheme();
  const branding = useBranding();
  const user = useAppStore((s) => s.user);
  const logout = useAppStore((s) => s.logout);
  const hydrate = useAppStore((s) => s.hydrateFromServices);
  const vipActive = user.vipStatus === 'active';
  const [restoring, setRestoring] = React.useState(false);
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    hero: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.xl,
      paddingBottom: spacing.xxl,
    },
    avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.brand },
    avatarPlaceholder: { alignItems: 'center', justifyContent: 'center' },
    statsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: spacing.xl,
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      paddingVertical: spacing.md,
      borderWidth: 1, borderColor: colors.border,
    },
    stat: { flex: 1, alignItems: 'center' },
    statDivider: { width: 1, backgroundColor: colors.divider, height: '60%' },
    cardsRow: {
      flexDirection: 'row',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      marginTop: -spacing.xxl / 2,
      marginBottom: spacing.xl,
    },
    coinCard: {
      flex: 1,
      backgroundColor: colors.surface,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: 'rgba(255,184,0,0.3)',
      overflow: 'hidden',
    },
    vipCard: {
      flex: 1,
      padding: spacing.md,
      borderRadius: radius.md,
      overflow: 'hidden',
    },
    section: {
      marginHorizontal: spacing.lg,
      marginBottom: spacing.xl,
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    sectionTitle: {
      paddingTop: spacing.md,
      paddingHorizontal: spacing.md,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    rowIcon: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }), [colors]);

  // Required by Apple for IAP apps. Asks RevenueCat to pull every past
  // purchase tied to the user's App Store / Play account, re-validate the
  // receipts, and let the revenuecat-webhook write any missing rows into
  // public.subscriptions + public.coin_transactions. Then we re-hydrate
  // so the Profile tab reflects the restored VIP / coin state.
  const handleRestorePurchases = async () => {
    if (restoring) return;
    if (shouldUseMock()) {
      Alert.alert('Not available', 'Restore purchases only works in a real build.');
      return;
    }
    setRestoring(true);
    try {
      const info = await purchases.restorePurchases();
      const hasVip = purchases.hasVipEntitlement(info);
      const session = await getSession();
      if (session) await hydrate(session.userId);
      Alert.alert(
        'Purchases restored',
        hasVip
          ? 'Your VIP membership is active again. Coin purchases have also been re-synced.'
          : "We checked with the store — nothing to restore on this account.",
      );
    } catch (e: any) {
      const msg = e?.message ?? '';
      if (/user ?cancel/i.test(msg)) return;
      Alert.alert(
        'Restore failed',
        'Could not reach the store. Check your connection and try again.',
      );
    } finally {
      setRestoring(false);
    }
  };

  const confirmLogout = () =>
    Alert.alert('Log out?', 'You will need to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: () => { logout(); router.replace('/(auth)/login'); } },
    ]);

  const confirmDelete = () =>
    Alert.alert('Delete account?', 'This will permanently remove your account and data. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive' },
    ]);

  return (
    <SafeAreaView edges={['top']} style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 140 }}>
        {/* Header */}
        <LinearGradient colors={['#1a0404', '#000']} style={styles.hero}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <Pressable
              onPress={() => router.push('/edit-profile')}
              style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
              hitSlop={6}
            >
              {user.avatarUrl ? (
                <Image source={{ uri: user.avatarUrl }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.avatarPlaceholder]}>
                  <Ionicons name="person" size={28} color={colors.onMediaMuted} />
                </View>
              )}
            </Pressable>
            <Pressable
              onPress={() => router.push('/edit-profile')}
              style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.7 : 1 })}
              hitSlop={6}
            >
              <Text variant="h3" style={{ color: colors.onMedia }}>{user.name}</Text>
              <Text variant="caption" style={{ color: colors.onMediaMuted }}>{user.email}</Text>
              <Text variant="small" style={{ marginTop: 4, color: colors.onMediaDim }}>
                Member since {new Date(user.memberSince).toLocaleDateString(undefined, { year: 'numeric', month: 'short' })}
              </Text>
            </Pressable>
            <Pressable hitSlop={10} onPress={() => router.push('/settings')}>
              <Ionicons name="settings-outline" size={22} color={colors.onMedia} />
            </Pressable>
          </View>

          {/* Stats — sits on a themed surface card (white in light, dark in
              dark). Uses theme-aware text so numbers stay legible either way.
              NOT `onMedia` (which was wrong — these aren't over imagery). */}
          <View style={styles.statsRow}>
            <View style={styles.stat}>
              <Text variant="h3">{user.totalDramasWatched}</Text>
              <Text variant="small" muted>Dramas</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.stat}>
              <Text variant="h3">{user.totalEpisodesWatched}</Text>
              <Text variant="small" muted>Episodes</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.stat}>
              <Text variant="h3">{user.streakDays}</Text>
              <Text variant="small" muted>Day streak</Text>
            </View>
          </View>
        </LinearGradient>

        {/* Coin + VIP cards */}
        <View style={styles.cardsRow}>
          <Pressable onPress={() => router.push('/coin-store')} style={styles.coinCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text variant="overline" muted>COIN WALLET</Text>
              <Ionicons name="logo-usd" size={16} color={colors.coin} />
            </View>
            <Text variant="h2" style={{ marginTop: 4 }}>{user.coins.toLocaleString()}</Text>
            <Text variant="small" style={{ color: colors.coin, fontWeight: '700' }}>Buy more coins →</Text>
          </Pressable>
          <Pressable onPress={() => router.push('/vip')} style={styles.vipCard}>
            <LinearGradient colors={colors.goldGradient} style={StyleSheet.absoluteFill} />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text variant="overline" style={{ color: '#0A0A0C' }}>MEMBERSHIP</Text>
              <Ionicons name="star" size={16} color="#0A0A0C" />
            </View>
            <Text variant="h3" style={{ color: '#0A0A0C', marginTop: 4 }}>{vipActive ? 'VIP' : 'Upgrade'}</Text>
            <Text variant="small" style={{ color: '#0A0A0C', fontWeight: '700' }}>{vipActive ? 'Manage plan →' : 'Go VIP →'}</Text>
          </Pressable>
        </View>

        <View style={styles.section}>
          <Text variant="overline" muted style={styles.sectionTitle}>ACCOUNT</Text>
          <SettingsRow colors={colors} styles={styles} icon="person-outline" label="Edit profile" onPress={() => router.push('/settings')} />
          <SettingsRow colors={colors} styles={styles} icon="card-outline" label="Purchase history" hint="Coins, episodes, subscriptions" onPress={() => router.push('/purchase-history')} />
          <SettingsRow colors={colors} styles={styles} icon="star-outline" label="Manage subscription" hint={vipActive ? 'VIP active' : 'Not a VIP member'} onPress={() => router.push('/vip')} />
          <SettingsRow
            colors={colors}
            styles={styles}
            icon="refresh"
            label="Restore purchases"
            hint={restoring ? 'Restoring…' : 'Re-sync App Store / Play purchases'}
            onPress={handleRestorePurchases}
          />
        </View>

        <View style={styles.section}>
          <Text variant="overline" muted style={styles.sectionTitle}>PREFERENCES</Text>
          <SettingsRow colors={colors} styles={styles} icon="language" label="Language" hint="English" onPress={() => router.push('/settings')} />
          <SettingsRow colors={colors} styles={styles} icon="closed-captioning-outline" label="Subtitles" hint="English · Medium" onPress={() => router.push('/settings')} />
          <SettingsRow colors={colors} styles={styles} icon="notifications-outline" label="Notifications" hint="New episodes, promos" onPress={() => router.push('/notifications')} />
          <SettingsRow colors={colors} styles={styles} icon="shield-checkmark-outline" label="Privacy" onPress={() => router.push('/settings')} />
        </View>

        <View style={styles.section}>
          <Text variant="overline" muted style={styles.sectionTitle}>SUPPORT</Text>
          <SettingsRow colors={colors} styles={styles} icon="help-circle-outline" label="Help center" />
          <SettingsRow colors={colors} styles={styles} icon="chatbubble-ellipses-outline" label="Contact support" />
          <SettingsRow colors={colors} styles={styles} icon="document-text-outline" label="User policy" onPress={() => router.push('/legal/user-policy')} />
          <SettingsRow colors={colors} styles={styles} icon="lock-closed-outline" label="Privacy policy" onPress={() => router.push('/legal/privacy-policy')} />
        </View>

        <View style={styles.section}>
          <Text variant="overline" muted style={styles.sectionTitle}>ACCOUNT ACTIONS</Text>
          <SettingsRow colors={colors} styles={styles} icon="log-out-outline" label="Log out" onPress={confirmLogout} />
          <SettingsRow colors={colors} styles={styles} icon="trash-outline" label="Delete account" danger onPress={confirmDelete} />
        </View>

        <Text variant="small" dim align="center" style={{ marginTop: spacing.xl }}>
          {branding.appDisplayName}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

