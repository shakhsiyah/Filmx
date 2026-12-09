import React from 'react';
import { StyleSheet, View, Platform } from 'react-native';
import { Tabs } from 'expo-router';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/ThemeContext';
import { useDeviceLayout } from '@/lib/useDeviceLayout';
import { TabletSidebar, TabletTopBar } from '@/components/tablet/TabletNav';

const TAB_ICONS: Record<string, { active: keyof typeof Ionicons.glyphMap; inactive: keyof typeof Ionicons.glyphMap }> = {
  home: { active: 'home', inactive: 'home-outline' },
  discover: { active: 'compass', inactive: 'compass-outline' },
  rewards: { active: 'gift', inactive: 'gift-outline' },
  mylist: { active: 'heart', inactive: 'heart-outline' },
  profile: { active: 'person-circle', inactive: 'person-circle-outline' },
};

export default function TabLayout() {
  const { isTablet } = useDeviceLayout();
  return isTablet ? <TabletTabLayout /> : <PhoneTabLayout />;
}

/**
 * Tablet / iPad: the bottom tab bar is replaced by a left sidebar in landscape
 * and a floating top tab pill in portrait. The same five routes are mounted,
 * so deep links and router.navigate('/(tabs)/…') behave exactly as on phone.
 */
function TabletTabLayout() {
  const { colors } = useTheme();
  const { isLandscape } = useDeviceLayout();
  return (
    <View style={{ flex: 1, flexDirection: isLandscape ? 'row' : 'column', backgroundColor: colors.bg }}>
      {isLandscape ? <TabletSidebar /> : <TabletTopBar />}
      <View style={{ flex: 1 }}>
        <Tabs tabBar={() => null} screenOptions={{ headerShown: false }}>
          <Tabs.Screen name="home" options={{ title: 'Home' }} />
          <Tabs.Screen name="discover" options={{ title: 'Discover' }} />
          <Tabs.Screen name="rewards" options={{ title: 'Rewards' }} />
          <Tabs.Screen name="mylist" options={{ title: 'My List' }} />
          <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
        </Tabs>
      </View>
    </View>
  );
}

/** Phone: the original bottom tab bar, unchanged. */
function PhoneTabLayout() {
  const { colors, resolvedMode } = useTheme();
  const insets = useSafeAreaInsets();
  // iOS uses a fixed 24pt bottom pad for the home-indicator curve; on
  // Android the system nav bar (gesture pill OR 3-button bar) sits
  // directly below the tab bar and its height varies per device, so we
  // read it from the safe-area inset and add a little extra breathing
  // room on top so the labels sit visibly above the nav bar instead of
  // flush against it.
  const bottomInset = Platform.OS === 'ios'
    ? 24
    : Math.max(insets.bottom, 12) + 14;
  const BASE_TAB_HEIGHT = 58;
  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarShowLabel: true,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600', letterSpacing: 0.3, marginTop: 2 },
        tabBarStyle: {
          position: 'absolute',
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.border,
          backgroundColor: Platform.OS === 'ios' ? 'transparent' : colors.bgElevated,
          height: BASE_TAB_HEIGHT + bottomInset,
          paddingTop: 10,
          paddingBottom: bottomInset,
          elevation: 0,
        },
        tabBarBackground: () =>
          Platform.OS === 'ios' ? (
            <BlurView tint={resolvedMode === 'light' ? 'light' : 'dark'} intensity={60} style={StyleSheet.absoluteFill} />
          ) : (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bgElevated }]} />
          ),
        tabBarIcon: ({ color, focused, size }) => {
          const icons = TAB_ICONS[route.name as keyof typeof TAB_ICONS];
          if (!icons) return null;
          return <Ionicons name={focused ? icons.active : icons.inactive} size={size - 2} color={color} />;
        },
      })}
    >
      <Tabs.Screen name="home" options={{ title: 'Home' }} />
      <Tabs.Screen name="discover" options={{ title: 'Discover' }} />
      <Tabs.Screen name="rewards" options={{ title: 'Rewards' }} />
      <Tabs.Screen name="mylist" options={{ title: 'My List' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}
