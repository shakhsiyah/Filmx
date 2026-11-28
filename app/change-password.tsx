import React, { useMemo, useState } from 'react';
import {
  View, StyleSheet, KeyboardAvoidingView, Platform, Pressable,
  ScrollView, Alert, TouchableWithoutFeedback, Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import * as authService from '@/services/auth';

/**
 * Change password screen. Industry standard pattern:
 * current password → new password → confirm → re-authenticate → update.
 *
 * The service layer handles the verify + update calls; this screen only
 * does UX validation (lengths match, confirm matches) and surfaces the
 * service's error codes as human messages.
 */
export default function ChangePasswordScreen() {
  const { colors } = useTheme();
  const [current, setCurrent] = useState('');
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
  }), [colors]);
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSave =
    current.length > 0 &&
    next.length >= 8 &&
    next === confirm &&
    !loading;

  const submit = async () => {
    setError(null);
    if (next.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (next !== confirm) {
      setError("New passwords don't match.");
      return;
    }
    if (next === current) {
      setError('New password must be different from the current one.');
      return;
    }
    setLoading(true);
    try {
      await authService.changePassword(current, next);
      Alert.alert(
        'Password updated',
        'Your password has been changed. Use the new one next time you sign in.',
      );
      router.back();
    } catch (e: any) {
      switch (e?.code) {
        case 'wrong_password':
          setError('Current password is incorrect.');
          break;
        case 'password_too_short':
          setError(`New password must be at least ${e?.minLength ?? 8} characters.`);
          break;
        case 'same_password':
          setError('New password must be different from the current one.');
          break;
        case 'not_authenticated':
          setError('Session expired. Sign in again and retry.');
          break;
        default:
          setError("Couldn't change password. Check your connection and try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <Text variant="title">Change password</Text>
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
            <Text variant="body" muted style={{ marginBottom: spacing.xl }}>
              For your security, enter your current password before setting a new one.
            </Text>

            <TextField
              label="Current password"
              leftIcon="lock-closed-outline"
              placeholder="••••••••"
              value={current}
              onChangeText={setCurrent}
              secureTextEntry
              passwordToggle
              autoComplete="password"
              textContentType="password"
            />

            <TextField
              label="New password"
              leftIcon="key-outline"
              placeholder="At least 8 characters"
              value={next}
              onChangeText={setNext}
              secureTextEntry
              passwordToggle
              autoComplete="password-new"
              textContentType="newPassword"
              style={{ marginTop: spacing.md }}
            />

            <TextField
              label="Confirm new password"
              leftIcon="key-outline"
              placeholder="Re-enter your new password"
              value={confirm}
              onChangeText={setConfirm}
              secureTextEntry
              passwordToggle
              autoComplete="password-new"
              textContentType="newPassword"
              style={{ marginTop: spacing.md }}
            />

            {error ? (
              <Text variant="caption" style={{ color: colors.danger, marginTop: spacing.sm }}>
                {error}
              </Text>
            ) : null}

            <Button
              title="Update password"
              onPress={submit}
              loading={loading}
              disabled={!canSave}
              fullWidth
              size="lg"
              style={{ marginTop: spacing.xxl }}
            />

            <Pressable
              onPress={() => router.push('/(auth)/forgot-password')}
              hitSlop={6}
              style={{ alignSelf: 'center', marginTop: spacing.lg, padding: 6 }}
            >
              <Text variant="caption" style={{ color: colors.brand, fontWeight: '600' }}>
                Forgot current password?
              </Text>
            </Pressable>
          </ScrollView>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

