import React, { useState } from 'react';
import { View, StyleSheet, KeyboardAvoidingView, Platform, Pressable } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { colors } from '@/theme/colors';
import { spacing } from '@/theme/spacing';
import * as authService from '@/services/auth';

// Step 1 of OTP password reset: user enters their email. The server emails
// a 6-digit code. We always navigate forward to the code-entry screen so
// the UI reveals nothing about whether the email is registered.
export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    setLoading(true);
    const normalized = email.trim().toLowerCase();
    try {
      await authService.requestPasswordReset(normalized);
      // Navigate immediately regardless of whether the email exists —
      // the "if an account exists, we've sent a code" message lives on
      // the next screen, so no enumeration signal leaks either way.
      router.push({ pathname: '/(auth)/reset-password', params: { email: normalized } });
    } catch (e) {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm }}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={{ padding: 4, alignSelf: 'flex-start' }}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.xxl }}>
          <Text variant="h1">Forgot password</Text>
          <Text variant="body" muted style={{ marginTop: spacing.sm }}>
            Enter the email you signed up with. We'll send a 6-digit code to reset your password.
          </Text>

          <View style={{ marginTop: spacing.xxl }}>
            <TextField
              label="Email"
              leftIcon="mail-outline"
              placeholder="you@example.com"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
            />
            {error ? (
              <Text variant="caption" style={{ color: colors.danger, marginTop: spacing.sm }}>{error}</Text>
            ) : null}
            <Button
              title="Send code"
              onPress={submit}
              loading={loading}
              disabled={!email.includes('@')}
              fullWidth
              size="lg"
              style={{ marginTop: spacing.lg }}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({});
