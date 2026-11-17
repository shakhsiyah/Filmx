import React, { useState } from 'react';
import { View, StyleSheet, KeyboardAvoidingView, Platform, Pressable, ScrollView, Alert } from 'react-native';
import { router, Link } from 'expo-router';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { colors } from '@/theme/colors';
import { spacing } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import * as authService from '@/services/auth';
import { shouldUseMock } from '@/lib/env';

export default function RegisterScreen() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [agree, setAgree] = useState(false);
  const login = useAppStore((s) => s.login);
  const hydrate = useAppStore((s) => s.hydrateFromServices);

  const submit = async () => {
    if (!agree) {
      Alert.alert('Terms required', 'Please agree to the Terms and Privacy Policy.');
      return;
    }
    setLoading(true);
    try {
      if (shouldUseMock()) {
        await new Promise((r) => setTimeout(r, 300));
      } else {
        if (!email || !password) {
          Alert.alert('Missing fields', 'Email and password are required.');
          return;
        }
        const session = await authService.signUpWithPassword(email.trim(), password, name || undefined);
        await hydrate(session.userId);
      }
      login();
      router.replace('/(tabs)/home');
    } catch (e) {
      Alert.alert('Sign-up failed', e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.xxxl }}>
          <Text variant="h1">Create account</Text>
          <Text variant="body" muted style={{ marginTop: spacing.sm }}>Start streaming in under a minute.</Text>

          <View style={{ marginTop: spacing.xxl }}>
            <TextField label="Name" leftIcon="person-outline" placeholder="Your name" value={name} onChangeText={setName} />
            <TextField label="Email" leftIcon="mail-outline" placeholder="you@filmx.app" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
            <TextField label="Password" leftIcon="lock-closed-outline" placeholder="At least 8 characters" value={password} onChangeText={setPassword} secureTextEntry passwordToggle />

            <Pressable onPress={() => setAgree((a) => !a)} style={styles.agreeRow}>
              <View style={[styles.checkbox, agree && styles.checkboxActive]}>
                {agree ? <Text variant="small" style={{ color: '#000', fontWeight: '800' }}>✓</Text> : null}
              </View>
              <Text variant="caption" muted style={{ flex: 1 }}>
                I agree to the <Text variant="caption" style={{ color: colors.brand, fontWeight: '600' }}>Terms</Text> and <Text variant="caption" style={{ color: colors.brand, fontWeight: '600' }}>Privacy Policy</Text>
              </Text>
            </Pressable>

            <Button title="Create account" onPress={submit} loading={loading} disabled={!agree} fullWidth size="lg" style={{ marginTop: spacing.xl }} />

            <View style={styles.footer}>
              <Text variant="caption" muted>Already have an account?</Text>
              <Link href="/(auth)/login" asChild>
                <Pressable hitSlop={6}>
                  <Text variant="caption" style={{ color: colors.brand, fontWeight: '700', marginLeft: 6 }}>Sign in</Text>
                </Pressable>
              </Link>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  agreeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
  checkbox: {
    width: 20, height: 20, borderRadius: 4,
    borderWidth: 1.5, borderColor: colors.borderStrong,
    alignItems: 'center', justifyContent: 'center',
  },
  checkboxActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  footer: { flexDirection: 'row', justifyContent: 'center', marginTop: spacing.xxxl },
});
