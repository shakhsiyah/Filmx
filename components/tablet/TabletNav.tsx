import React, { useMemo } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { router, usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components/ui/Text';
import { TopBar } from '@/components/drama/TopBar';
import { CoinPill } from '@/components/drama/CoinPill';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import { tablet } from './tokens';

/** Same five destinations and icons as the phone bottom tab bar. */
export const TABLET_TABS = [
  { name: 'home', title: 'Home', active: 'home', inactive: 'home-outline' },
  { name: 'discover', title: 'Discover', active: 'compass', inactive: 'compass-outline' },
  { name: 'rewards', title: 'Rewards', active: 'gift', inactive: 'gift-outline' },
  { name: 'mylist', title: 'My List', active: 'heart', inactive: 'heart-outline' },
  { name: 'profile', title: 'Profile', active: 'person-circle', inactive: 'person-circle-outline' },
] as const satisfies ReadonlyArray<{
  name: string;
  title: string;
  active: keyof typeof Ionicons.glyphMap;
  inactive: keyof typeof Ionicons.glyphMap;
}>;

function useActiveTab(): string {
  const pathname = usePathname();
  const hit = TABLET_TABS.find((t) => pathname === `/${t.name}` || pathname.startsWith(`/${t.name}/`));
  return hit?.name ?? 'home';
}

const goTab = (name: string) => router.navigate(`/(tabs)/${name}` as any);

/** Landscape: a left sidebar that replaces the phone's bottom tab bar. */
export function TabletSidebar() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const active = useActiveTab();
  const coins = useAppStore((s) => s.user.coins);
  const vip = useAppStore((s) => s.user.vipStatus === 'active');

  const styles = useMemo(() => StyleSheet.create({
    wrap: {
      width: tablet.sidebarWidth + insets.left,
      paddingLeft: insets.left + spacing.lg,
      paddingRight: spacing.lg,
      paddingTop: insets.top + spacing.xl,
      paddingBottom: Math.max(insets.bottom, spacing.xl),
      backgroundColor: colors.bgElevated,
      borderRightWidth: StyleSheet.hairlineWidth,
      borderRightColor: colors.border,
    },
    logo: { marginLeft: -spacing.lg + spacing.xs, marginBottom: spacing.xl },
    item: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      height: 48,
      paddingHorizontal: 14,
      borderRadius: radius.lg,
      marginBottom: 6,
    },
    vipCard: {
      marginTop: spacing.md,
      padding: spacing.lg,
      borderRadius: radius.lg,
      backgroundColor: 'rgba(245,197,66,0.08)',
      borderWidth: 1,
      borderColor: 'rgba(245,197,66,0.35)',
    },
    vipBtn: {
      marginTop: spacing.md,
      height: 36,
      borderRadius: radius.md,
      backgroundColor: colors.gold,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }), [colors, insets]);

  return (
    <View style={styles.wrap}>
      <View style={styles.logo}>
        <TopBar right={<View />} />
      </View>

      {TABLET_TABS.map((t) => {
        const on = t.name === active;
        return (
          <Pressable
            key={t.name}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => goTab(t.name)}
            style={({ pressed }) => [
              styles.item,
              { backgroundColor: on ? 'rgba(245,182,58,0.14)' : 'transparent' },
              pressed && { opacity: 0.8 },
            ]}
          >
            <Ionicons name={on ? t.active : t.inactive} size={22} color={on ? colors.brand : colors.textMuted} />
            <Text variant="bodyBold" style={{ fontSize: 16, color: on ? colors.brand : colors.textMuted }}>
              {t.title}
            </Text>
          </Pressable>
        );
      })}

      <View style={{ flex: 1 }} />

      <CoinPill coins={coins} onPress={() => router.push('/coin-store')} style={{ alignSelf: 'flex-start' }} />

      {!vip ? (
        <View style={styles.vipCard}>
          <Text variant="overline" style={{ color: colors.gold }}>VIP</Text>
          <Text variant="bodyBold" style={{ marginTop: spacing.xs }}>Unlock every episode, no ads</Text>
          <Pressable accessibilityRole="button" onPress={() => router.push('/vip')} style={styles.vipBtn}>
            <Text variant="bodyBold" style={{ color: colors.textInverse }}>Go VIP</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

/** Portrait: logo + floating pill of tabs + coins / notifications / search. */
export function TabletTopBar() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const active = useActiveTab();
  const coins = useAppStore((s) => s.user.coins);

  const styles = useMemo(() => StyleSheet.create({
    wrap: {
      paddingTop: insets.top + spacing.sm,
      paddingBottom: spacing.md,
      paddingHorizontal: tablet.pagePadding - spacing.lg,
      backgroundColor: colors.bg,
    },
    pill: {
      alignSelf: 'center',
      flexDirection: 'row',
      gap: 4,
      padding: 4,
      marginTop: spacing.md,
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceAlt,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    tab: {
      height: 40,
      paddingHorizontal: 20,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }), [colors, insets]);

  return (
    <View style={styles.wrap}>
      <TopBar
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <CoinPill coins={coins} size="sm" onPress={() => router.push('/coin-store')} />
            <Pressable accessibilityLabel="Notifications" hitSlop={8} onPress={() => router.push('/notifications')}>
              <Ionicons name="notifications-outline" size={22} color={colors.text} />
            </Pressable>
            <Pressable accessibilityLabel="Search" hitSlop={8} onPress={() => router.push('/search')}>
              <Ionicons name="search" size={22} color={colors.text} />
            </Pressable>
          </View>
        }
      />
      <View style={styles.pill} accessibilityRole="tablist">
        {TABLET_TABS.map((t) => {
          const on = t.name === active;
          return (
            <Pressable
              key={t.name}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => goTab(t.name)}
              style={[styles.tab, { backgroundColor: on ? colors.brand : 'transparent' }]}
            >
              <Text variant="bodyBold" style={{ color: on ? colors.textInverse : colors.textMuted }}>{t.title}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
