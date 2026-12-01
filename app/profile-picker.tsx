import React, { useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, Pressable, ScrollView, ActivityIndicator, Alert, Image } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { spacing, radius } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import * as auth from '@/services/auth';
import { getAvatar } from '@/data/profileAvatars';
import { useAccountSettings } from '@/services/accountSettings';

export default function ProfilePickerScreen() {
  const { colors } = useTheme();
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const setActiveProfile = useAppStore((s) => s.setActiveProfile);
  const hydrateProfiles = useAppStore((s) => s.hydrateProfiles);
  const { maxProfilesPerAccount } = useAccountSettings();
  const [loading, setLoading] = useState(true);
  const [editMode, setEditMode] = useState(false);
  // Only let the user dismiss the picker if they already have an active
  // profile — otherwise they'd exit into a profile-less app state and the
  // splash router would just bounce them back here.
  const canClose = !!activeProfileId;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const session = await auth.getSession();
        if (!session) {
          router.replace('/(auth)/login');
          return;
        }
        await hydrateProfiles(session.userId);
      } catch (e) {
        Alert.alert('Could not load profiles', e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [hydrateProfiles]);

  const styles = useMemo(() => StyleSheet.create({
    header: { alignItems: 'center', paddingTop: spacing.xxxl, paddingBottom: spacing.xl },
    closeBtn: {
      position: 'absolute',
      top: spacing.md,
      right: spacing.md,
      width: 36, height: 36, borderRadius: 18,
      backgroundColor: colors.surface,
      alignItems: 'center', justifyContent: 'center',
      zIndex: 10,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: spacing.xl,
      paddingHorizontal: spacing.lg,
    },
    tile: { alignItems: 'center', width: 96 },
    avatar: {
      width: 92, height: 92, borderRadius: radius.lg,
      alignItems: 'center', justifyContent: 'center',
      overflow: 'hidden',
    },
    avatarEditRing: {
      position: 'absolute', inset: 0,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center', justifyContent: 'center',
    },
    name: { marginTop: spacing.sm },
    kidsBadge: {
      marginTop: 4,
      paddingHorizontal: 6, paddingVertical: 1,
      backgroundColor: colors.brand,
      borderRadius: radius.sm,
    },
    footerBtnRow: {
      flexDirection: 'row', justifyContent: 'center', gap: spacing.xl,
      marginTop: spacing.xxxl, paddingHorizontal: spacing.lg,
    },
    footerBtn: { alignItems: 'center', width: 96 },
    footerIconWrap: {
      width: 68, height: 68, borderRadius: radius.lg,
      backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
      alignItems: 'center', justifyContent: 'center',
    },
  }), [colors]);

  if (loading) {
    return (
      <Screen edges={['top', 'bottom']}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={colors.brand} />
        </View>
      </Screen>
    );
  }

  const canAddMore = profiles.length < maxProfilesPerAccount;

  const onTileTap = (profileId: string) => {
    if (editMode) {
      router.push({ pathname: '/profile-edit', params: { id: profileId } });
      return;
    }
    setActiveProfile(profileId);
    router.replace('/(tabs)/home');
  };

  return (
    <Screen edges={['top', 'bottom']}>
      {canClose && (
        <Pressable onPress={() => router.back()} style={styles.closeBtn} hitSlop={8} accessibilityLabel="Close">
          <Ionicons name="close" size={22} color={colors.text} />
        </Pressable>
      )}
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xxxl }}>
        <View style={styles.header}>
          <Text variant="h2">{editMode ? 'Manage Profiles' : 'Choose your profile'}</Text>
        </View>

        <View style={styles.grid}>
          {profiles.map((p) => {
            const av = getAvatar(p.avatar_key);
            return (
              <Pressable key={p.id} onPress={() => onTileTap(p.id)} style={styles.tile}>
                <View style={[styles.avatar, { backgroundColor: `#${av.bg}` }]}>
                  {p.avatar_url ? (
                    <Image source={{ uri: p.avatar_url }} style={StyleSheet.absoluteFill} />
                  ) : (
                    <Image source={av.image} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
                  )}
                  {editMode && (
                    <View style={styles.avatarEditRing}>
                      <Ionicons name="pencil" size={28} color="#fff" />
                    </View>
                  )}
                </View>
                <Text variant="body" style={styles.name} numberOfLines={1}>{p.name}</Text>
                {p.is_kids && (
                  <View style={styles.kidsBadge}>
                    <Text variant="small" style={{ color: colors.textInverse, fontWeight: '700' }}>KIDS</Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>

        <View style={styles.footerBtnRow}>
          {canAddMore && (
            <Pressable
              onPress={() => router.push('/profile-edit')}
              style={styles.footerBtn}
              disabled={editMode}
            >
              <View style={[styles.footerIconWrap, editMode && { opacity: 0.4 }]}>
                <Ionicons name="add" size={32} color={colors.text} />
              </View>
              <Text variant="caption" muted={editMode} style={{ marginTop: spacing.sm }}>Add</Text>
            </Pressable>
          )}

          <Pressable onPress={() => setEditMode((v) => !v)} style={styles.footerBtn}>
            <View style={styles.footerIconWrap}>
              <Ionicons name={editMode ? 'checkmark' : 'pencil'} size={28} color={colors.text} />
            </View>
            <Text variant="caption" style={{ marginTop: spacing.sm }}>
              {editMode ? 'Done' : 'Edit'}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </Screen>
  );
}
