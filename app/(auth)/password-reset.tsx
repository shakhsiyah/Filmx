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

export default function PasswordResetScreen() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = () => {
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      setSent(true);
    }, 400);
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
          <Text variant="h1">Reset password</Text>
          <Text variant="body" muted style={{ marginTop: spacing.sm }}>
            Enter the email you signed up with. We'll send you a link to set a new password.
          </Text>

          {sent ? (
            <View style={styles.successBox}>
              <Ionicons name="checkmark-circle" size={42} color={colors.success} />
              <Text variant="title" style={{ marginTop: spacing.md }}>Check your inbox</Text>
              <Text variant="body" muted align="center" style={{ marginTop: spacing.sm }}>
                We sent a reset link to <Text variant="bodyBold">{email}</Text>. The link expires in 15 minutes.
              </Text>
              <Button title="Back to sign in" onPress={() => router.replace('/(auth)/login')} size="md" variant="outline" style={{ marginTop: spacing.xl }} />
            </View>
          ) : (
            <View style={{ marginTop: spacing.xxl }}>
              <TextField
                label="Email"
                leftIcon="mail-outline"
                placeholder="you@example.com"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
              />
              <Button title="Send reset link" onPress={submit} loading={loading} disabled={!email.includes('@')} fullWidth size="lg" style={{ marginTop: spacing.lg }} />
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  successBox: {
    marginTop: spacing.xxxl,
    alignItems: 'center',
    padding: spacing.xl,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
