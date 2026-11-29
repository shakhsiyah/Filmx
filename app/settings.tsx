import React, { useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Switch, Alert, Image, Modal, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/theme/ThemeContext';
import { type AppColors } from '@/theme/palettes';
import { radius, spacing } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import * as account from '@/services/account';
import { useBranding } from '@/services/branding';

/**
 * Device region derived from the OS region (not the language). Uses
 * expo-localization because Hermes on Android often returns a locale
 * without a region. Loaded ONCE at module eval time — if the native
 * module isn't linked yet (before the next Xcode build), the try/catch
 * swallows the throw, we cache "—", and no further renders retry (which
 * would spam the global error handler with the same missing-module log).
 */
let cachedRegion: string | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Localization = require('expo-localization');
  const code = Localization.getLocales?.()?.[0]?.regionCode;
  if (code && typeof code === 'string' && code.length === 2) {
    try {
      cachedRegion = new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
    } catch {
      cachedRegion = code;
    }
  } else {
    cachedRegion = '—';
  }
} catch {
  cachedRegion = '—';
}
const detectRegion = (): string => cachedRegion ?? '—';

function appVersion(): string | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const C = require('expo-constants') as typeof import('expo-constants');
    return ((C.default ?? C) as any)?.expoConfig?.version ?? null;
  } catch { return null; }
}

type RowProps = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  hint?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  danger?: boolean;
};

function Row({ icon, label, hint, right, onPress, danger, colors, styles }: RowProps & { colors: AppColors; styles: any }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }]}>
      <View style={[styles.rowIcon, danger && { backgroundColor: 'rgba(239,68,68,0.14)' }]}>
        <Ionicons name={icon} size={18} color={danger ? colors.danger : colors.text} />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyBold" color={danger ? colors.danger : undefined}>{label}</Text>
        {hint ? <Text variant="small" muted style={{ marginTop: 2 }}>{hint}</Text> : null}
      </View>
      {right ?? <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />}
    </Pressable>
  );
}

function Section({ title, children, styles }: { title: string; children: React.ReactNode; styles: any }) {
  return (
    <View style={styles.section}>
      <Text variant="overline" muted style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionCard}>{children}</View>
    </View>
  );
}

export default function SettingsScreen() {
  const { colors } = useTheme();
  const branding = useBranding();
  const version = appVersion();
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: spacing.lg, paddingBottom: spacing.md,
    },
    section: {
      marginHorizontal: spacing.lg,
      marginBottom: spacing.lg,
    },
    sectionTitle: {
      paddingHorizontal: spacing.sm,
      marginBottom: spacing.sm,
    },
    sectionCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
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
    aboutCard: {
      alignItems: 'center',
      paddingVertical: spacing.xl,
      paddingHorizontal: spacing.lg,
    },
    aboutLogo: { width: 96, height: 96 },
    aboutLogoFallback: {
      width: 72,
      height: 72,
      borderRadius: 36,
      backgroundColor: colors.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // Delete-account confirmation modal — SaaS pattern (GitHub/Stripe/
    // Vercel). Type "DELETE" exactly to arm the destructive button.
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'center',
      padding: spacing.lg,
    },
    modalCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      padding: spacing.lg,
      borderWidth: 1,
      borderColor: colors.border,
    },
    modalBullet: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      marginBottom: 6,
    },
    modalInput: {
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
    modalRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.lg,
    },
    modalBtn: {
      flex: 1,
      paddingVertical: spacing.md,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }), [colors]);
  const [notifEpisodes, setNotifEpisodes] = useState(true);
  const [notifPromos, setNotifPromos] = useState(true);
  const [notifRewards, setNotifRewards] = useState(true);
  // Note: `autoplay` local state removed — the toggle now binds directly to
  // the store-backed autoplayNext + setAutoplayNext (persists to the DB).
  const logout = useAppStore((s) => s.logout);
  const email = useAppStore((s) => s.user.email);
  // Playback preference lives in the store (mirrored from
  // public.user_preferences). setAutoplayNext persists immediately.
  const autoplayNext = useAppStore((s) => s.autoplayNext);
  const setAutoplayNext = useAppStore((s) => s.setAutoplayNext);
  const wifiOnlyDownloads = useAppStore((s) => s.wifiOnlyDownloads);
  const setWifiOnlyDownloads = useAppStore((s) => s.setWifiOnlyDownloads);
  const smartDownloads = useAppStore((s) => s.smartDownloads);
  const setSmartDownloads = useAppStore((s) => s.setSmartDownloads);

  const confirmLogout = () =>
    Alert.alert('Log out?', 'You will need to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: () => { logout(); router.replace('/(auth)/login'); } },
    ]);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <Text variant="title">Settings</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 60 }}>
        <Section styles={styles} title="ACCOUNT">
          <Row colors={colors} styles={styles} icon="person-outline" label="Edit profile" onPress={() => router.push('/edit-profile')} />
          <Row colors={colors} styles={styles} icon="mail-outline" label="Email" hint={email} />
          <Row colors={colors} styles={styles} icon="lock-closed-outline" label="Change password" onPress={() => router.push('/change-password')} />
        </Section>

        <Section styles={styles} title="APPEARANCE">
          <Row colors={colors} styles={styles} icon="color-palette-outline" label="Theme" hint="Dark, Light, or Device" onPress={() => router.push('/appearance')} />
        </Section>

        <Section styles={styles} title="PLAYBACK">
          <Row colors={colors} styles={styles} icon="play-circle-outline" label="Autoplay next episode" right={<Switch value={autoplayNext} onValueChange={setAutoplayNext} trackColor={{ true: colors.brand }} />} />
          <Row colors={colors} styles={styles} icon="cloud-download-outline" label="Downloads over Wi-Fi only" right={<Switch value={wifiOnlyDownloads} onValueChange={setWifiOnlyDownloads} trackColor={{ true: colors.brand }} />} />
          <Row colors={colors} styles={styles} icon="sparkles-outline" label="Smart downloads" hint="Auto-delete watched, auto-queue next" right={<Switch value={smartDownloads} onValueChange={setSmartDownloads} trackColor={{ true: colors.brand }} />} />
          <Row colors={colors} styles={styles} icon="download-outline" label="Manage downloads" hint="Delete offline episodes" onPress={() => router.push('/downloads')} />
          <Row colors={colors} styles={styles} icon="videocam-outline" label="Video quality" hint="Auto" />
          <Row colors={colors} styles={styles} icon="closed-captioning-outline" label="Subtitles" hint="English · Medium" />
        </Section>

        <Section styles={styles} title="NOTIFICATIONS">
          <Row colors={colors} styles={styles} icon="megaphone-outline" label="New episodes" right={<Switch value={notifEpisodes} onValueChange={setNotifEpisodes} trackColor={{ true: colors.brand }} />} />
          <Row colors={colors} styles={styles} icon="pricetag-outline" label="Promotions" right={<Switch value={notifPromos} onValueChange={setNotifPromos} trackColor={{ true: colors.brand }} />} />
          <Row colors={colors} styles={styles} icon="gift-outline" label="Coin rewards" right={<Switch value={notifRewards} onValueChange={setNotifRewards} trackColor={{ true: colors.brand }} />} />
        </Section>

        <Section styles={styles} title="LANGUAGE & REGION">
          <Row colors={colors} styles={styles} icon="language" label="App language" hint="English" />
          <Row colors={colors} styles={styles} icon="flag-outline" label="Region" hint={detectRegion()} />
        </Section>

        <Section styles={styles} title="PRIVACY">
          <Row colors={colors} styles={styles} icon="document-text-outline" label="User policy" onPress={() => router.push('/legal/user-policy')} />
          <Row colors={colors} styles={styles} icon="shield-checkmark-outline" label="Privacy policy" onPress={() => router.push('/legal/privacy-policy')} />
          <Row colors={colors} styles={styles} icon="download-outline" label="Download my data" />
        </Section>

        <Section styles={styles} title="SUPPORT">
          <Row colors={colors} styles={styles} icon="help-circle-outline" label="Help center" />
          <Row colors={colors} styles={styles} icon="chatbubble-ellipses-outline" label="Contact support" hint="We reply within 24 hours" />
          <Row colors={colors} styles={styles} icon="star-outline" label={`Rate ${branding.appDisplayName}`} />
        </Section>

        <Section styles={styles} title="ABOUT">
          <View style={styles.aboutCard}>
            {branding.inAppLogoDarkUrl || branding.inAppLogoUrl ? (
              <Image
                source={{ uri: (branding.inAppLogoDarkUrl ?? branding.inAppLogoUrl)! }}
                style={styles.aboutLogo}
                resizeMode="contain"
              />
            ) : (
              <View style={styles.aboutLogoFallback}>
                <Text variant="h2" style={{ color: colors.text, fontWeight: '900' }}>
                  {branding.appDisplayName.slice(0, 1)}
                </Text>
              </View>
            )}
            <Text variant="h3" style={{ marginTop: spacing.md }}>
              {branding.appDisplayName}
            </Text>
            {branding.tagline ? (
              <Text variant="small" muted align="center" style={{ marginTop: 4 }}>
                {branding.tagline}
              </Text>
            ) : null}
            {version ? (
              <Text variant="small" muted style={{ marginTop: spacing.sm }}>
                Version {version}
              </Text>
            ) : null}
          </View>
        </Section>

        {/* Hardcoded footer removed — the ABOUT section above now carries
            the CMS-driven brand name + the real app version. */}
      </ScrollView>
    </SafeAreaView>
  );
}

