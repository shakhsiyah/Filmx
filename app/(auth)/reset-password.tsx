import React, { useMemo, useState } from 'react';
import { View, StyleSheet, KeyboardAvoidingView, Platform, Pressable, TouchableWithoutFeedback, Keyboard } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import * as authService from '@/services/auth';

// Step 2 of OTP password reset. User lands here after submitting their
// email on the forgot-password screen. They enter the 6-digit code they
// received and their new password. One form, one submit — no deep link.
export default function ResetPasswordScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ email?: string | string[] }>();
  const email = String(Array.isArray(params.email) ? params.email[0] : params.email ?? '').trim().toLowerCase();
  const styles = useMemo(() => StyleSheet.create({
    successBox: {
      marginTop: spacing.xxxl,
      alignItems: 'center',
      padding: spacing.xl,
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
    },
  }), [colors]);

  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [resentAt, setResentAt] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = code.length === 6 && password.length >= 8 && password === confirmPassword;

  const submit = async () => {
    if (!email || !canSubmit) return;
    setError(null);
    setLoading(true);
    try {
      await authService.confirmPasswordReset(email, code, password);
      setDone(true);
    } catch (e: any) {
      if (e?.code === 'invalid_or_expired') {
        setError('That code is invalid or has expired. Request a new one.');
      } else if (e?.code === 'password_too_short') {
        setError(`Password must be at least ${e?.minLength ?? 8} characters.`);
      } else {
        setError("Couldn't reset password. Check your connection and try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    if (!email || resending) return;
    setError(null);
    setResending(true);
    try {
      await authService.requestPasswordReset(email);
      setResentAt(Date.now());
    } catch {
      setError("Couldn't resend the code. Check your connection.");
    } finally {
      setResending(false);
    }
  };

  if (!email) {
    return (
      <Screen edges={['top', 'bottom']}>
        <View style={{ padding: spacing.xl, flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <Ionicons name="alert-circle" size={42} color={colors.danger} />
          <Text variant="title" style={{ marginTop: spacing.md }}>Missing email</Text>
          <Text variant="body" muted align="center" style={{ marginTop: spacing.sm }}>
            Start again from the sign-in screen.
          </Text>
          <Button
            title="Back to sign in"
            onPress={() => router.replace('/(auth)/login')}
            size="md"
            variant="outline"
            style={{ marginTop: spacing.xl }}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm }}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={{ padding: 4, alignSelf: 'flex-start' }}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
       <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <View style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, flex: 1 }}>
          <Text variant="h1">Enter the code</Text>
          <Text variant="body" muted style={{ marginTop: spacing.sm }}>
            If an account exists for <Text variant="bodyBold">{email}</Text>, we sent a 6-digit code. It expires in 10 minutes. Check Junk/Spam.
          </Text>

          {done ? (
            <View style={styles.successBox}>
              <Ionicons name="checkmark-circle" size={42} color={colors.success} />
              <Text variant="title" style={{ marginTop: spacing.md }}>Password updated</Text>
              <Text variant="body" muted align="center" style={{ marginTop: spacing.sm }}>
                Your password has been changed. Sign in with your new password.
              </Text>
              <Button
                title="Go to sign in"
                onPress={() => router.replace('/(auth)/login')}
                size="md"
                fullWidth
                style={{ marginTop: spacing.xl }}
              />
            </View>
          ) : (
            <View style={{ marginTop: spacing.xxl }}>
              <TextField
                label="6-digit code"
                leftIcon="keypad-outline"
                placeholder="123456"
                value={code}
                onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                maxLength={6}
              />
              <TextField
                label="New password"
                leftIcon="lock-closed-outline"
                placeholder="At least 8 characters"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoComplete="password-new"
                style={{ marginTop: spacing.md }}
              />
              <TextField
                label="Confirm new password"
                leftIcon="lock-closed-outline"
                placeholder="Re-enter your new password"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                secureTextEntry
                autoComplete="password-new"
                style={{ marginTop: spacing.md }}
              />
              {error ? (
                <Text variant="caption" style={{ color: colors.danger, marginTop: spacing.sm }}>{error}</Text>
              ) : null}
              <Button
                title="Reset password"
                onPress={submit}
                loading={loading}
                disabled={!canSubmit}
                fullWidth
                size="lg"
                style={{ marginTop: spacing.lg }}
              />
              <Pressable onPress={resend} disabled={resending} hitSlop={6} style={{ alignSelf: 'center', marginTop: spacing.lg, padding: 6 }}>
                <Text variant="caption" style={{ color: resending ? colors.textMuted : colors.brand, fontWeight: '600' }}>
                  {resending ? 'Resending…' : resentAt ? 'Code re-sent' : "Didn't get a code? Resend"}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
       </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </Screen>
  );
}

