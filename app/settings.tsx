import React, { useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable, Switch, Alert, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import * as account from '@/services/account';
import { useBranding } from '@/services/branding';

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

function Row({ icon, label, hint, right, onPress, danger }: RowProps) {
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

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="overline" muted style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionCard}>{children}</View>
    </View>
  );
}

export default function SettingsScreen() {
  const branding = useBranding();
  const version = appVersion();
  const [notifEpisodes, setNotifEpisodes] = useState(true);
  const [notifPromos, setNotifPromos] = useState(true);
  const [notifRewards, setNotifRewards] = useState(true);
  // Note: `autoplay` local state removed — the toggle now binds directly to
  // the store-backed autoplayNext + setAutoplayNext (persists to the DB).
  const [downloads, setDownloads] = useState(false);
  const [analytics, setAnalytics] = useState(true);
  const logout = useAppStore((s) => s.logout);
  const email = useAppStore((s) => s.user.email);
  // Playback preference lives in the store (mirrored from
  // public.user_preferences). setAutoplayNext persists immediately.
  const autoplayNext = useAppStore((s) => s.autoplayNext);
  const setAutoplayNext = useAppStore((s) => s.setAutoplayNext);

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
        <Section title="ACCOUNT">
          <Row icon="person-outline" label="Edit profile" onPress={() => router.push('/edit-profile')} />
          <Row icon="mail-outline" label="Email" hint={email} />
          <Row icon="lock-closed-outline" label="Change password" onPress={() => router.push('/change-password')} />
        </Section>

        <Section title="PLAYBACK">
          <Row icon="play-circle-outline" label="Autoplay next episode" right={<Switch value={autoplayNext} onValueChange={setAutoplayNext} trackColor={{ true: colors.brand }} />} />
          <Row icon="cloud-download-outline" label="Downloads over Wi-Fi only" right={<Switch value={downloads} onValueChange={setDownloads} trackColor={{ true: colors.brand }} />} />
          <Row icon="videocam-outline" label="Video quality" hint="Auto" />
          <Row icon="closed-captioning-outline" label="Subtitles" hint="English · Medium" />
        </Section>

        <Section title="NOTIFICATIONS">
          <Row icon="megaphone-outline" label="New episodes" right={<Switch value={notifEpisodes} onValueChange={setNotifEpisodes} trackColor={{ true: colors.brand }} />} />
          <Row icon="pricetag-outline" label="Promotions" right={<Switch value={notifPromos} onValueChange={setNotifPromos} trackColor={{ true: colors.brand }} />} />
          <Row icon="gift-outline" label="Coin rewards" right={<Switch value={notifRewards} onValueChange={setNotifRewards} trackColor={{ true: colors.brand }} />} />
        </Section>

        <Section title="LANGUAGE & REGION">
          <Row icon="language" label="App language" hint="English" />
          <Row icon="flag-outline" label="Region" hint="United States" />
        </Section>

        <Section title="PRIVACY">
          <Row icon="analytics-outline" label="Usage analytics" right={<Switch value={analytics} onValueChange={setAnalytics} trackColor={{ true: colors.brand }} />} />
          <Row icon="shield-checkmark-outline" label="Privacy policy" />
          <Row icon="document-text-outline" label="Terms of service" />
          <Row icon="download-outline" label="Download my data" />
        </Section>

        <Section title="SUPPORT">
          <Row icon="help-circle-outline" label="Help center" />
          <Row icon="chatbubble-ellipses-outline" label="Contact support" hint="We reply within 24 hours" />
          <Row icon="star-outline" label={`Rate ${branding.appDisplayName}`} />
        </Section>

        <Section title="ABOUT">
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

        <Section title="ACCOUNT ACTIONS">
          <Row icon="log-out-outline" label="Log out" onPress={confirmLogout} />
          <Row icon="trash-outline" label="Delete account" danger
            onPress={() =>
              Alert.alert(
                'Delete account?',
                'This is permanent. All your data, purchases, and progress will be erased.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                      try {
                        await account.deleteAccount();
                        useAppStore.getState().logout();
                        router.replace('/(auth)/onboarding');
                      } catch (e) {
                        Alert.alert(
                          'Could not delete account',
                          e instanceof Error ? e.message : 'Try again later or contact support.',
                        );
                      }
                    },
                  },
                ]
              )
            }
          />
        </Section>

        {/* Hardcoded footer removed — the ABOUT section above now carries
            the CMS-driven brand name + the real app version. */}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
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
});
