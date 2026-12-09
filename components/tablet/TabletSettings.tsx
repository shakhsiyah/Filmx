import React, { useMemo, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, Switch, Alert, Image } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import { useBranding } from '@/services/branding';
import { tablet } from './tokens';

type Section = 'account' | 'appearance' | 'playback' | 'notifications' | 'about';

const SECTIONS: { key: Section; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'account', label: 'Account', icon: 'person-outline' },
  { key: 'appearance', label: 'Appearance', icon: 'color-palette-outline' },
  { key: 'playback', label: 'Playback', icon: 'play-circle-outline' },
  { key: 'notifications', label: 'Notifications', icon: 'notifications-outline' },
  { key: 'about', label: 'About', icon: 'information-circle-outline' },
];

function appVersion(): string | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const C = require('expo-constants') as typeof import('expo-constants');
    return ((C.default ?? C) as any)?.expoConfig?.version ?? null;
  } catch { return null; }
}

/**
 * Tablet Settings: sections on the left, the chosen section on the right,
 * like the iPad Settings app. Same options and stores as the phone screen.
 */
export function TabletSettings() {
  const { colors, mode, setMode } = useTheme();
  const insets = useSafeAreaInsets();
  const [section, setSection] = useState<Section>('playback');

  const user = useAppStore((s) => s.user);
  const logout = useAppStore((s) => s.logout);
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const activeProfile = profiles.find((p) => p.id === activeProfileId);
  const autoplayNext = useAppStore((s) => s.autoplayNext);
  const setAutoplayNext = useAppStore((s) => s.setAutoplayNext);
  const wifiOnlyDownloads = useAppStore((s) => s.wifiOnlyDownloads);
  const setWifiOnlyDownloads = useAppStore((s) => s.setWifiOnlyDownloads);
  const smartDownloads = useAppStore((s) => s.smartDownloads);
  const setSmartDownloads = useAppStore((s) => s.setSmartDownloads);
  const [notifEpisodes, setNotifEpisodes] = useState(true);
  const [notifPromos, setNotifPromos] = useState(true);
  const [notifRewards, setNotifRewards] = useState(true);

  const branding = useBranding();
  const version = appVersion();
  // RN's Image can't draw SVG, so an SVG logo falls back to the letter badge.
  const rawLogo = branding.inAppLogoDarkUrl ?? branding.inAppLogoUrl;
  const aboutLogo = rawLogo && !/\.svg(\?|$)/i.test(rawLogo) ? rawLogo : null;

  const confirmLogout = () =>
    Alert.alert('Log out?', 'You will need to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: () => { logout(); router.replace('/(auth)/login'); } },
    ]);

  const hint: Record<Section, string> = useMemo(() => ({
    account: user.email,
    appearance: mode === 'system' ? 'Device' : mode === 'dark' ? 'Dark' : 'Light',
    playback: '',
    notifications: `${[notifEpisodes, notifPromos, notifRewards].filter(Boolean).length} on`,
    about: version ? `v${version}` : '',
  }), [user.email, mode, notifEpisodes, notifPromos, notifRewards, version]);

  const sw = (value: boolean, onChange: (v: boolean) => void) => (
    <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.brand }} />
  );

  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.bg }}>
      {/* Sections */}
      <View style={[styles.listPane, { borderRightColor: colors.border, paddingTop: insets.top + spacing.lg, paddingLeft: insets.left + spacing.xl, paddingBottom: Math.max(insets.bottom, spacing.xl) }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.lg }}>
          <Pressable accessibilityLabel="Back" hitSlop={10} onPress={() => router.back()}>
            <Ionicons name="chevron-back" size={26} color={colors.text} />
          </Pressable>
          <Text variant="h1">Settings</Text>
        </View>

        <Pressable
          onPress={() => router.push('/profile-picker')}
          style={[styles.profileCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <View style={[styles.avatar, { backgroundColor: colors.surfaceHover, borderColor: colors.brand }]}>
            <Text variant="title">{(activeProfile?.name ?? user.name ?? 'U').slice(0, 1).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="title" numberOfLines={1}>{activeProfile?.name ?? user.name}</Text>
            <Text variant="small" muted numberOfLines={1} style={{ marginTop: 2 }}>{`${user.email} · Switch profile`}</Text>
          </View>
        </Pressable>

        <View style={{ marginTop: spacing.lg, gap: 4 }}>
          {SECTIONS.map((s) => {
            const on = s.key === section;
            return (
              <Pressable
                key={s.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setSection(s.key)}
                style={[styles.sectionRow, { backgroundColor: on ? colors.surfaceAlt : 'transparent' }]}
              >
                <View style={[styles.icon, { backgroundColor: on ? colors.brand : colors.surfaceAlt }]}>
                  <Ionicons name={s.icon} size={18} color={on ? colors.textInverse : colors.text} />
                </View>
                <Text variant="bodyBold" style={{ flex: 1 }}>{s.label}</Text>
                <Text variant="caption" muted numberOfLines={1} style={{ maxWidth: 140 }}>{hint[s.key]}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ flex: 1 }} />
        <Pressable accessibilityRole="button" onPress={confirmLogout} style={[styles.logout, { backgroundColor: colors.surface, borderColor: colors.borderStrong }]}>
          <Text variant="bodyBold">Log out</Text>
        </Pressable>
      </View>

      {/* Detail */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: spacing.xxxl, paddingTop: insets.top + spacing.xl, paddingBottom: spacing.massive, paddingRight: insets.right + spacing.xxxl }}>
        <Text variant="h2" style={{ marginBottom: spacing.xl }}>{SECTIONS.find((s) => s.key === section)?.label}</Text>

        {section === 'account' ? (
          <Group title="Account">
            <Row icon="person-outline" label="Edit profile" onPress={() => router.push('/edit-profile')} />
            <Row icon="mail-outline" label="Email" hint={user.email} />
            <Row icon="lock-closed-outline" label="Change password" onPress={() => router.push('/change-password')} />
            <Row icon="people-outline" label="Switch profile" hint={activeProfile?.name} onPress={() => router.push('/profile-picker')} last />
          </Group>
        ) : null}

        {section === 'appearance' ? (
          <Group title="Theme">
            <View style={{ flexDirection: 'row', gap: 6, padding: 4 }}>
              {([['dark', 'Dark'], ['light', 'Light'], ['system', 'Device']] as const).map(([m, label]) => {
                const on = mode === m;
                return (
                  <Pressable
                    key={m}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => { void setMode(m); }}
                    style={[styles.segBtn, { backgroundColor: on ? colors.brand : 'transparent' }]}
                  >
                    <Text variant="bodyBold" style={{ color: on ? colors.textInverse : colors.text }}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Group>
        ) : null}

        {section === 'playback' ? (
          <>
            <Group title="Playback & downloads">
              <Row icon="play-circle-outline" label="Autoplay next episode" hint="Starts the next episode when one ends" right={sw(autoplayNext, (v) => { void setAutoplayNext(v); })} />
              <Row icon="cloud-download-outline" label="Downloads over Wi-Fi only" hint="Saves your mobile data" right={sw(wifiOnlyDownloads, setWifiOnlyDownloads)} />
              <Row icon="sparkles-outline" label="Smart downloads" hint="Auto-delete watched, auto-queue next" right={sw(smartDownloads, setSmartDownloads)} />
              <Row icon="download-outline" label="Manage downloads" hint="Delete offline episodes" onPress={() => router.push('/downloads')} last />
            </Group>
            <Group title="Video">
              <Row icon="videocam-outline" label="Video quality" hint="Auto" />
              <Row icon="closed-captioning-outline" label="Subtitles" hint="English · Medium" last />
            </Group>
          </>
        ) : null}

        {section === 'notifications' ? (
          <Group title="Notifications">
            <Row icon="megaphone-outline" label="New episodes" right={sw(notifEpisodes, setNotifEpisodes)} />
            <Row icon="pricetag-outline" label="Promotions" right={sw(notifPromos, setNotifPromos)} />
            <Row icon="gift-outline" label="Coin rewards" right={sw(notifRewards, setNotifRewards)} last />
          </Group>
        ) : null}

        {section === 'about' ? (
          <Group title="About">
            <View style={{ alignItems: 'center', paddingVertical: spacing.xxl }}>
              {aboutLogo ? (
                <Image source={{ uri: aboutLogo }} style={{ width: 120, height: 60 }} resizeMode="contain" />
              ) : (
                <View style={[styles.logoFallback, { backgroundColor: colors.brand }]}>
                  <Text variant="h2" style={{ color: colors.textInverse, fontWeight: '900' }}>{branding.appDisplayName.slice(0, 1)}</Text>
                </View>
              )}
              <Text variant="h3" style={{ marginTop: spacing.md }}>{branding.appDisplayName}</Text>
              {branding.tagline ? <Text variant="small" muted style={{ marginTop: 4 }}>{branding.tagline}</Text> : null}
              {version ? <Text variant="small" muted style={{ marginTop: spacing.sm }}>{`Version ${version}`}</Text> : null}
            </View>
          </Group>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ marginBottom: spacing.xl }}>
      <Text variant="overline" muted style={{ marginBottom: spacing.sm, paddingHorizontal: spacing.xs }}>{title}</Text>
      <View style={{ backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
        {children}
      </View>
    </View>
  );
}

function Row({
  icon, label, hint, right, onPress, last,
}: { icon: keyof typeof Ionicons.glyphMap; label: string; hint?: string; right?: React.ReactNode; onPress?: () => void; last?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress && !right}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: colors.divider, borderBottomWidth: last ? 0 : 1 },
        pressed && onPress ? { opacity: 0.8 } : null,
      ]}
    >
      <View style={[styles.icon, { backgroundColor: colors.surfaceAlt }]}>
        <Ionicons name={icon} size={18} color={colors.text} />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyBold">{label}</Text>
        {hint ? <Text variant="small" muted style={{ marginTop: 2 }}>{hint}</Text> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={colors.textMuted} /> : null)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  listPane: { width: tablet.listPaneWidth - 40, paddingRight: spacing.xl, borderRightWidth: StyleSheet.hairlineWidth },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1 },
  avatar: { width: 52, height: 52, borderRadius: 26, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, height: 56, paddingHorizontal: spacing.md, borderRadius: radius.lg },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  logout: { height: 48, borderRadius: radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, minHeight: 64, paddingVertical: spacing.md },
  segBtn: { flex: 1, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  logoFallback: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
});
