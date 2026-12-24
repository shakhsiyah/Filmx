// 10-foot left-rail navigation. Widths, icon sizes and typography all pull
// from useTVScale so the sidebar stays proportional whether the panel is
// 960 dp or 1920 dp wide.

import React, { useMemo, useState } from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { TVFocusable } from './TVFocusable';
import { useTVScale } from './tvTokens';

type Dest = {
  label: string;
  route: '/(tv)' | '/(tv)/movies' | '/(tv)/series' | '/(tv)/search' | '/(tv)/mylist' | '/(tv)/profile' | '/(tv)/settings';
  icon: keyof typeof Ionicons.glyphMap;
};

const DESTINATIONS: Dest[] = [
  { label: 'Search',   route: '/(tv)/search',   icon: 'search-outline' },
  { label: 'Home',     route: '/(tv)',          icon: 'home-outline' },
  { label: 'Movies',   route: '/(tv)/movies',   icon: 'film-outline' },
  { label: 'Series',   route: '/(tv)/series',   icon: 'albums-outline' },
  { label: 'My List',  route: '/(tv)/mylist',   icon: 'bookmark-outline' },
  { label: 'Profile',  route: '/(tv)/profile',  icon: 'person-outline' },
  { label: 'Settings', route: '/(tv)/settings', icon: 'settings-outline' },
];

type Props = {
  /** Set true from the parent when any destination here gains focus. */
  expanded?: boolean;
};

export function TVSidebar({ expanded: controlledExpanded }: Props) {
  const { colors } = useTheme();
  const pathname = usePathname();
  const t = useTVScale();
  const [internalExpanded, setInternalExpanded] = useState(false);
  const expanded = controlledExpanded ?? internalExpanded;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: {
          width: expanded ? t.sidebar.expanded : t.sidebar.collapsed,
          backgroundColor: 'rgba(0,0,0,0.72)',
          paddingVertical: t.s(24),
          paddingHorizontal: t.s(8),
          gap: t.s(4),
        },
        item: {
          flexDirection: 'row',
          alignItems: 'center',
          paddingVertical: t.s(10),
          paddingHorizontal: t.s(12),
          borderRadius: 999,
          gap: t.s(12),
        },
        label: {
          fontSize: t.f(14),
          fontWeight: '600',
          color: colors.text,
        },
      }),
    [expanded, t, colors],
  );

  const isActive = (route: string) => {
    if (route === '/(tv)') return pathname === '/' || pathname === '/(tv)' || pathname === '';
    return pathname.endsWith(route.replace('/(tv)/', '/'));
  };

  const iconSize = t.f(18);

  return (
    <View style={styles.root as ViewStyle}>
      {DESTINATIONS.map((d) => {
        const active = isActive(d.route);
        return (
          <TVFocusable
            key={d.route}
            style={{
              ...styles.item,
              backgroundColor: active ? 'rgba(212,175,55,0.14)' : 'transparent',
            }}
            onFocus={() => setInternalExpanded(true)}
            onBlur={() => setInternalExpanded(false)}
            onPress={() => router.replace(d.route as any)}
            focusedStyle={{ backgroundColor: 'rgba(212,175,55,0.22)' }}
          >
            <Ionicons name={d.icon} size={iconSize} color={active ? colors.gold : colors.text} />
            {expanded && (
              <Text style={{ ...styles.label, color: active ? colors.gold : colors.text }}>
                {d.label}
              </Text>
            )}
          </TVFocusable>
        );
      })}
    </View>
  );
}
