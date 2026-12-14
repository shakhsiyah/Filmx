import React, { useEffect, useMemo, useState } from 'react';
import {
  View, StyleSheet, KeyboardAvoidingView, Platform, Pressable,
  ScrollView, Alert, Image, TouchableWithoutFeedback, Keyboard,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import { getSession } from '@/services/auth';
import * as userService from '@/services/user';

/**
 * Minimal edit-profile screen covering the two fields "Complete your profile"
 * reward checks: display_name + avatar_url.
 *
 * Avatar is picked from the device camera roll and uploaded to the public
 * `avatars` Supabase Storage bucket, scoped per-user via RLS. We keep the
 * returned public URL in a staged state so the user can preview before
 * committing on Save.
 */
const AVATAR_SIZE = 108;

const AVATAR_COLORS = ['#E44D26', '#F5A623', '#7B68EE', '#20B2AA', '#FF6B9D', '#4A90D9', '#50C878'];
function getInitialsColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}
function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0][0].toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function EditProfileScreen() {
  const { colors } = useTheme();
  const storeUser = useAppStore((s) => s.user);
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    avatarWrap: { alignItems: 'center', marginBottom: spacing.xl },
    avatar: {
      width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2,
      backgroundColor: colors.surface,
    },
    avatarPlaceholder: {
      alignItems: 'center', justifyContent: 'center',
    },
    initialsText: {
      fontSize: 38,
      fontWeight: '700',
      color: '#fff',
      letterSpacing: 1,
    },
    cameraBadge: {
      position: 'absolute', right: 0, bottom: 0,
      width: 32, height: 32, borderRadius: 16,
      backgroundColor: colors.brand,
      alignItems: 'center', justifyContent: 'center',
      borderWidth: 3, borderColor: colors.bg,
    },
    uploadOverlay: {
      position: 'absolute',
      top: 0, left: 0, right: 0, bottom: 0,
      borderRadius: AVATAR_SIZE / 2,
      backgroundColor: 'rgba(0,0,0,0.5)',
      alignItems: 'center', justifyContent: 'center',
    },
  }), [colors]);
  const setStoreUser = (patch: Partial<typeof storeUser>) =>
    useAppStore.setState((s) => ({ user: { ...s.user, ...patch } }));

  const [userId, setUserId] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState(
    storeUser.name && storeUser.name !== 'Member' ? storeUser.name : '',
  );
  const [avatarUrl, setAvatarUrl] = useState(storeUser.avatarUrl ?? '');
  // Non-null while an upload is in flight; shown as spinner over the avatar.
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const session = await getSession();
        if (!session) { setInitialLoading(false); return; }
        setUserId(session.userId);
        const profile = await userService.getProfile(session.userId);
        if (cancelled) return;
        if (profile?.display_name) setDisplayName(profile.display_name);
        if (profile?.avatar_url) setAvatarUrl(profile.avatar_url);
      } finally {
        if (!cancelled) setInitialLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const pickAndUploadAvatar = async () => {
    if (uploading || !userId) {
      if (!userId) Alert.alert('Not signed in', 'Sign in again and try.');
      return;
    }

    // Lazy-require so a stale dev-client binary without the native module
    // only errors here (on tap) instead of crashing the screen at import
    // time. Rebuild the native app (pnpm ios) once expo-image-picker has
    // been added and this path starts working.
    let ImagePicker: typeof import('expo-image-picker');
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      ImagePicker = require('expo-image-picker');
    } catch (e) {
      Alert.alert(
        'Rebuild required',
        'The photo picker native module isn\'t in this build. Stop Metro and run `pnpm ios` to rebuild.',
      );
      return;
    }

    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Photo access denied',
        'Enable photo library access in Settings → Origin Max → Photos to upload an avatar.',
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (result.canceled || !result.assets?.[0]) return;

    const asset = result.assets[0];
    setUploading(true);
    try {
      const mime = asset.mimeType ?? 'image/jpeg';
      const publicUrl = await userService.uploadAvatar(userId, asset.uri, mime);
      setAvatarUrl(publicUrl);
    } catch (e: any) {
      Alert.alert('Upload failed', e?.message ?? 'Please try again.');
    } finally {
      setUploading(false);
    }
  };

  const canSave =
    displayName.trim().length > 0 && !saving && !uploading && !initialLoading;

  const save = async () => {
    if (!userId) {
      Alert.alert('Not signed in', 'Please sign in again and try saving.');
      return;
    }
    setSaving(true);
    try {
      await userService.updateProfile(userId, {
        display_name: displayName.trim(),
        avatar_url: avatarUrl.trim() || null,
      });
      setStoreUser({ name: displayName.trim(), avatarUrl: avatarUrl.trim() || undefined });
      // Re-sync store from DB so any other screen that reads the store sees the new values.
      useAppStore.getState().hydrateFromServices(userId).catch(() => {});
      Alert.alert('Profile saved', 'Your changes are live.');
      router.back();
    } catch (e: any) {
      Alert.alert('Save failed', e?.message ?? 'Please try again in a moment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <Text variant="title">Edit profile</Text>
        <View style={{ width: 24 }} />
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: spacing.xl, paddingBottom: spacing.xxxl }}
          >
            <View style={styles.avatarWrap}>
              <Pressable onPress={pickAndUploadAvatar} disabled={uploading} hitSlop={6}>
                {avatarUrl ? (
                  <Image source={{ uri: avatarUrl }} style={styles.avatar} />
                ) : (
                  <View style={[styles.avatar, styles.avatarPlaceholder, { backgroundColor: getInitialsColor(displayName || storeUser.name || 'U') }]}>
                    <Text style={styles.initialsText}>
                      {getInitials(displayName || storeUser.name || 'U')}
                    </Text>
                  </View>
                )}
                <View style={styles.cameraBadge}>
                  <Ionicons name="camera" size={16} color={colors.bg} />
                </View>
                {uploading ? (
                  <View style={styles.uploadOverlay}>
                    <ActivityIndicator color={colors.text} />
                  </View>
                ) : null}
              </Pressable>
              <Text
                variant="caption"
                style={{ color: colors.brand, fontWeight: '700', marginTop: spacing.sm }}
              >
                {uploading ? 'Uploading…' : avatarUrl ? 'Change photo' : 'Add photo'}
              </Text>
            </View>

            <TextField
              label="Display name"
              leftIcon="person-outline"
              placeholder="Your name"
              value={displayName}
              onChangeText={setDisplayName}
              autoCapitalize="words"
              autoComplete="name"
              maxLength={60}
            />

            <Text variant="small" muted style={{ marginTop: spacing.sm }}>
              A display name and an avatar are both required to claim the
              Complete your profile reward.
            </Text>

            <Button
              title="Save"
              onPress={save}
              loading={saving}
              disabled={!canSave}
              fullWidth
              size="lg"
              style={{ marginTop: spacing.xxl }}
            />
          </ScrollView>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

