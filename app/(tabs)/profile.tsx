import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Alert, Modal, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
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
import { getAvatar } from '@/data/profileAvatars';
import { useBranding } from '@/services/branding';
import * as purchases from '@/services/purchases';
import * as account from '@/services/account';
import { getSession } from '@/services/auth';
import { shouldUseMock } from '@/lib/env';
import { useIsTablet } from '@/lib/useDeviceLayout';
import { TabletCentered } from '@/components/tablet/TabletParts';
import { DiscountOfferModal } from '@/components/paywall/DiscountOfferModal';
import { rateApp } from '@/services/rateApp';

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

function ProfileScreen() {
  const { colors } = useTheme();
  const branding = useBranding();
  const user = useAppStore((s) => s.user);
  const logout = useAppStore((s) => s.logout);
  const hydrate = useAppStore((s) => s.hydrateFromServices);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const profiles = useAppStore((s) => s.profiles);
  const activeProfile = profiles.find((p) => p.id === activeProfileId);
  // The header shows the active account_profile (viewing identity), not the
  // Supabase account owner. Email + stats stay account-level below.
  //
  // Avatar resolution order:
  //   1. Profile's own avatar_url (uploaded in-app or captured from OAuth)
  //   2. Account owner's photo (set via Edit Profile → Supabase Storage)
  //   3. Profile's selected preset PNG (the 12-tile picker)
  //   4. Generic person icon
  const headerName = activeProfile?.name ?? user.name;
  const headerPreset = activeProfile ? getAvatar(activeProfile.avatar_key) : null;
  const headerAvatarUrl = activeProfile?.avatar_url || user.avatarUrl || null;
  const vipActive = user.vipStatus === 'active';
  const [restoring, setRestoring] = React.useState(false);
  // Discount paywall preview (manual trigger for now — will later be opened
  // automatically by RevenueCat eligibility rules).
  const [discountOpen, setDiscountOpen] = React.useState(false);
  const [discountBusy, setDiscountBusy] = React.useState(false);
  // Real builds: the offer comes from RevenueCat's `discount` offering. The
  // row is hidden when that offering isn't set up (nothing to sell).
  const [discount, setDiscount] = React.useState<purchases.DiscountOffer | null>(null);
  useEffect(() => {
    if (shouldUseMock() || vipActive) return;
    let cancelled = false;
    purchases.getDiscountOffer().then((d) => { if (!cancelled) setDiscount(d); });
    return () => { cancelled = true; };
  }, [vipActive]);
  const showDiscountRow = !vipActive && (shouldUseMock() || !!discount);

  const buyDiscount = async () => {
    if (shouldUseMock() || !discount) {
      setDiscountOpen(false);
      router.push('/vip');
      return;
    }
    setDiscountBusy(true);
    try {
      const active = await purchases.purchaseVipPackage(discount.offer.pkg);
      const session = await getSession();
      if (session) await hydrate(session.userId);
      setDiscountOpen(false);
      Alert.alert(
        active ? 'You are VIP!' : 'Purchase received',
        active ? 'All episodes are now unlocked. Enjoy!' : 'Your VIP membership will be activated shortly.',
      );
    } catch (e) {
      if (!purchases.isUserCancelled(e)) {
        Alert.alert('Purchase failed', e instanceof Error ? e.message : String(e));
      }
    } finally {
      setDiscountBusy(false);
    }
  };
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
    deleteBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'center',
      padding: spacing.lg,
    },
    deleteCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      padding: spacing.lg,
      borderWidth: 1,
      borderColor: colors.border,
    },
    deleteBullet: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      marginBottom: 6,
    },
    deleteInput: {
      marginTop: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: Platform.OS === 'ios' ? 12 : 8,
      backgroundColor: colors.bg,
      color: colors.text,
      fontSize: 16,
      letterSpacing: 2,
    },
    deleteRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.lg,
    },
    deleteBtn: {
      flex: 1,
      paddingVertical: spacing.md,
      borderRadius: radius.md,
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

  // Delete-account confirmation. SaaS pattern (GitHub / Stripe / Vercel):
  // user must type "DELETE" exactly before the red button arms. Modal
  // rather than Alert so we can render the typed-input gate + a clear
  // list of what gets erased.
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);
  const canDelete = deleteConfirm.trim().toUpperCase() === 'DELETE' && !deleting;
  const confirmDelete = () => { setDeleteConfirm(''); setDeleteModalOpen(true); };
  const runDelete = async () => {
    if (!canDelete) return;
    setDeleting(true);
    try {
      await account.deleteAccount();
      useAppStore.getState().logout();
      setDeleteModalOpen(false);
      setDeleteConfirm('');
      router.replace('/(auth)/login');
    } catch (e) {
      Alert.alert('Could not delete account', e instanceof Error ? e.message : 'Try again later or contact support.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 140 }}>
        {/* Header */}
        <LinearGradient colors={['#1a0404', '#000']} style={styles.hero}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <Pressable
              onPress={() => router.push('/profile-picker')}
              style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
              hitSlop={6}
            >
              {headerAvatarUrl ? (
                <Image source={{ uri: headerAvatarUrl }} style={styles.avatar} />
              ) : headerPreset ? (
                <View style={[styles.avatar, { backgroundColor: `#${headerPreset.bg}`, overflow: 'hidden' }]}>
                  <Image source={headerPreset.image} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
                </View>
              ) : (
                <View style={[styles.avatar, styles.avatarPlaceholder]}>
                  <Ionicons name="person" size={28} color={colors.onMediaMuted} />
                </View>
              )}
            </Pressable>
            <Pressable
              onPress={() => router.push('/profile-picker')}
              style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.7 : 1 })}
              hitSlop={6}
            >
              <Text variant="h3" style={{ color: colors.onMedia }}>{headerName}</Text>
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
          <SettingsRow colors={colors} styles={styles} icon="settings-outline" label="Settings" onPress={() => router.push('/settings')} />
          <SettingsRow colors={colors} styles={styles} icon="card-outline" label="Purchase history" hint="Coins, episodes, subscriptions" onPress={() => router.push('/purchase-history')} />
          <SettingsRow
            colors={colors}
            styles={styles}
            icon="star-outline"
            label="Manage subscription"
            hint={vipActive ? 'VIP active' : 'Not a VIP member'}
            onPress={() => {
              // VIP members manage (change / cancel) in the store's own UI.
              if (vipActive && !shouldUseMock()) purchases.openManageSubscription().catch(() => router.push('/vip'));
              else router.push('/vip');
            }}
          />
          {/* Manual trigger for the discount paywall preview. Temporary — the
              real surface for this will be RevenueCat's eligibility signal
              (first-open after N days, cart abandonment, etc.). */}
          {showDiscountRow && (
            <SettingsRow
              colors={colors}
              styles={styles}
              icon="pricetag-outline"
              label="View special offer"
              hint="Limited-time discount preview"
              onPress={() => setDiscountOpen(true)}
            />
          )}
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
          <SettingsRow colors={colors} styles={styles} icon="language" label="App language" hint="English" onPress={() => router.push('/settings')} />
          <SettingsRow colors={colors} styles={styles} icon="closed-captioning-outline" label="Subtitles" hint="English · Medium" onPress={() => router.push('/settings')} />
          <SettingsRow colors={colors} styles={styles} icon="notifications-outline" label="Notifications" hint="New episodes, promos" onPress={() => router.push('/notifications')} />
        </View>

        <View style={styles.section}>
          <Text variant="overline" muted style={styles.sectionTitle}>SUPPORT</Text>
          <SettingsRow colors={colors} styles={styles} icon="chatbubble-ellipses-outline" label="Customer support" hint="We reply within 24 hours" onPress={() => router.push('/legal/customer-support')} />
          <SettingsRow colors={colors} styles={styles} icon="star-outline" label={`Rate ${branding.appDisplayName}`} onPress={rateApp} />
          <SettingsRow colors={colors} styles={styles} icon="warning-outline" label="DMCA / Copyright" onPress={() => router.push('/legal/dmca')} />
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

      {/* Delete-account confirmation modal. Type "DELETE" to arm the red
          button — mirrors GitHub / Stripe / Vercel. */}
      <Modal
        visible={deleteModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => { if (!deleting) setDeleteModalOpen(false); }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.deleteBackdrop}
        >
          <View style={styles.deleteCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm }}>
              <Ionicons name="warning" size={24} color={colors.danger} />
              <Text variant="h3" style={{ color: colors.danger }}>Delete account</Text>
            </View>
            <Text variant="body" style={{ marginBottom: spacing.md, lineHeight: 20 }}>
              This is permanent. We will erase:
            </Text>
            {[
              'All watch history and progress',
              'Coins, VIP status, and purchased episodes',
              'Downloads on this device and your watchlist',
              'Profile, saved preferences, and login',
            ].map((line) => (
              <View key={line} style={styles.deleteBullet}>
                <Ionicons name="close" size={16} color={colors.textMuted} style={{ marginTop: 2 }} />
                <Text variant="caption" muted style={{ flex: 1 }}>{line}</Text>
              </View>
            ))}
            <Text variant="caption" muted style={{ marginTop: spacing.md }}>
              Type <Text variant="caption" style={{ color: colors.text, fontWeight: '800' }}>DELETE</Text> to confirm:
            </Text>
            <TextInput
              value={deleteConfirm}
              onChangeText={setDeleteConfirm}
              autoCapitalize="characters"
              autoCorrect={false}
              editable={!deleting}
              placeholder="DELETE"
              placeholderTextColor={colors.textDim}
              style={styles.deleteInput}
            />
            <View style={styles.deleteRow}>
              <Pressable
                onPress={() => { if (!deleting) setDeleteModalOpen(false); }}
                style={[styles.deleteBtn, { backgroundColor: colors.surfaceAlt }]}
              >
                <Text variant="bodyBold">Cancel</Text>
              </Pressable>
              <Pressable
                onPress={runDelete}
                disabled={!canDelete}
                style={[
                  styles.deleteBtn,
                  { backgroundColor: canDelete ? colors.danger : colors.surfaceAlt, opacity: canDelete ? 1 : 0.5 },
                ]}
              >
                <Text variant="bodyBold" style={{ color: canDelete ? colors.textInverse : colors.textMuted }}>
                  {deleting ? 'Deleting…' : 'Delete forever'}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <DiscountOfferModal
        visible={discountOpen}
        onClose={() => setDiscountOpen(false)}
        onSubscribe={buyDiscount}
        busy={discountBusy}
        {...(discount
          ? {
              discountedPrice: discount.discountedPriceString,
              fullPrice: discount.regularPriceString ?? '',
              discountLabel: discount.discountLabel ?? 'SPECIAL OFFER',
              caption: discount.caption,
            }
          : {})}
      />
    </SafeAreaView>
  );
}

/**
 * Tablets (iPad + Android tablets) get their own layout; phones get the
 * original screen above, unchanged.
 */
export default function ProfileScreenRoute() {
  const isTablet = useIsTablet();
  return isTablet ? <TabletCentered><ProfileScreen /></TabletCentered> : <ProfileScreen />;
}
