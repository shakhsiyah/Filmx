import React, { useMemo, useState } from 'react';
import { View, StyleSheet, ScrollView, Pressable, Alert, Switch, Image } from 'react-native';
import { router, useLocalSearchParams, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useTheme } from '@/theme/ThemeContext';
import { spacing, radius } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import { PROFILE_AVATARS, getAvatar } from '@/data/profileAvatars';

export default function ProfileEditScreen() {
  const { colors } = useTheme();
  const { id: editingId } = useLocalSearchParams<{ id?: string }>();
  const profiles = useAppStore((s) => s.profiles);
  const createProfile = useAppStore((s) => s.createProfile);
  const updateProfile = useAppStore((s) => s.updateProfile);
  const deleteProfile = useAppStore((s) => s.deleteProfile);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const setActiveProfile = useAppStore((s) => s.setActiveProfile);

  const existing = editingId ? profiles.find((p) => p.id === editingId) : undefined;
  const isEdit = !!existing;

  const [name, setName] = useState(existing?.name ?? '');
  const [avatarKey, setAvatarKey] = useState(existing?.avatar_key ?? 'default');
  // OAuth-seeded profiles show the provider photo until the user picks a
  // preset from the grid — at which point we clear the URL so the preset
  // wins. Tracked as its own state to differentiate "no change" from "user
  // explicitly cleared it".
  const [avatarUrl, setAvatarUrl] = useState<string | null>(existing?.avatar_url ?? null);
  const [isKids, setIsKids] = useState(existing?.is_kids ?? false);
  const [busy, setBusy] = useState(false);

  const styles = useMemo(() => StyleSheet.create({
    closeBtn: {
      position: 'absolute',
      top: spacing.md,
      right: spacing.md,
      width: 36, height: 36, borderRadius: 18,
      backgroundColor: colors.surface,
      alignItems: 'center', justifyContent: 'center',
      zIndex: 10,
    },
    titleRow: {
      alignItems: 'center',
      paddingTop: spacing.xl,
      paddingBottom: spacing.sm,
    },
    heroAvatarWrap: {
      alignItems: 'center',
      paddingTop: spacing.xl,
      paddingBottom: spacing.lg,
    },
    heroAvatar: {
      width: 120, height: 120, borderRadius: radius.lg,
      alignItems: 'center', justifyContent: 'center',
    },
    sectionLabel: {
      marginTop: spacing.lg, marginBottom: spacing.sm,
      paddingHorizontal: spacing.xl,
    },
    avatarGrid: {
      flexDirection: 'row', flexWrap: 'wrap',
      gap: spacing.md, justifyContent: 'center',
      paddingHorizontal: spacing.lg,
    },
    avatarChoice: {
      width: 64, height: 64, borderRadius: radius.lg,
      alignItems: 'center', justifyContent: 'center',
    },
    avatarChoiceActive: {
      borderWidth: 3, borderColor: colors.brand,
    },
    kidsRow: {
      flexDirection: 'row', alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.md,
      marginTop: spacing.lg,
      backgroundColor: colors.surface,
      marginHorizontal: spacing.lg,
      borderRadius: radius.md,
    },
    actions: { paddingHorizontal: spacing.xl, marginTop: spacing.xxl, gap: spacing.md },
    deleteBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      gap: spacing.sm, paddingVertical: spacing.md,
    },
  }), [colors]);

  const av = getAvatar(avatarKey);

  const onSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      Alert.alert('Name required', 'Please enter a profile name.');
      return;
    }
    setBusy(true);
    try {
      if (isEdit && existing) {
        await updateProfile({ id: existing.id, name: trimmed, avatarKey, avatarUrl, isKids });
      } else {
        const created = await createProfile({ name: trimmed, avatarKey, isKids });
        // If this was the first profile the user explicitly created, make it
        // active so tapping Save drops them straight into the app.
        if (!activeProfileId) setActiveProfile(created.id);
      }
      router.back();
    } catch (e) {
      Alert.alert('Save failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onDelete = () => {
    if (!existing) return;
    Alert.alert(
      `Delete ${existing.name}?`,
      "This profile's favorites, watchlist, and watch history will be lost.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await deleteProfile(existing.id);
              router.back();
            } catch (e) {
              Alert.alert('Delete failed', e instanceof Error ? e.message : String(e));
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />
      <Pressable onPress={() => router.back()} style={styles.closeBtn} hitSlop={8} accessibilityLabel="Close">
        <Ionicons name="close" size={22} color={colors.text} />
      </Pressable>
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xxxl }}>
        <View style={styles.titleRow}>
          <Text variant="h2">{isEdit ? 'Edit Profile' : 'Add Profile'}</Text>
        </View>
        <View style={styles.heroAvatarWrap}>
          <View style={[styles.heroAvatar, { backgroundColor: `#${av.bg}`, overflow: 'hidden' }]}>
            {avatarUrl ? (
              <Image source={{ uri: avatarUrl }} style={StyleSheet.absoluteFill} />
            ) : (
              <Image source={av.image} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
            )}
          </View>
        </View>

        <View style={{ paddingHorizontal: spacing.xl }}>
          <TextField
            label="Name"
            value={name}
            onChangeText={setName}
            placeholder="e.g. Sam"
            maxLength={40}
            autoCapitalize="words"
          />
        </View>

        <Text variant="caption" muted style={styles.sectionLabel}>CHOOSE AN AVATAR</Text>
        <View style={styles.avatarGrid}>
          {PROFILE_AVATARS.map((a) => (
            <Pressable
              key={a.key}
              onPress={() => { setAvatarKey(a.key); setAvatarUrl(null); }}
              style={[
                styles.avatarChoice,
                { backgroundColor: `#${a.bg}`, overflow: 'hidden' },
                avatarKey === a.key && styles.avatarChoiceActive,
              ]}
            >
              <Image source={a.image} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
            </Pressable>
          ))}
        </View>

        <View style={styles.kidsRow}>
          <View style={{ flex: 1 }}>
            <Text variant="bodyBold">Kids</Text>
            <Text variant="caption" muted>Hides mature content for this profile.</Text>
          </View>
          <Switch value={isKids} onValueChange={setIsKids} />
        </View>

        <View style={styles.actions}>
          <Button title={isEdit ? 'Save' : 'Create profile'} onPress={onSave} loading={busy} fullWidth size="lg" />
          {isEdit && (
            <Pressable onPress={onDelete} style={styles.deleteBtn} disabled={busy}>
              <Ionicons name="trash-outline" size={18} color={colors.danger ?? '#E04A3B'} />
              <Text variant="bodyBold" style={{ color: colors.danger ?? '#E04A3B' }}>Delete profile</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </Screen>
  );
}
