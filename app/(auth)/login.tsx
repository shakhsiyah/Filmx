import React, { useMemo, useState } from 'react';
import { View, StyleSheet, KeyboardAvoidingView, Platform, Pressable, ScrollView, Alert } from 'react-native';
import { router, Link } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import * as authService from '@/services/auth';
import { shouldUseMock } from '@/lib/env';
import { useBranding } from '@/services/branding';

export default function LoginScreen() {
  const { colors } = useTheme();
  const branding = useBranding();
  const styles = useMemo(() => StyleSheet.create({
    hero: { alignItems: 'flex-start' },
    dividerRow: { flexDirection: 'row', alignItems: 'center', marginVertical: spacing.xl },
    divider: { flex: 1, height: 1, backgroundColor: colors.border },
    socialRow: { flexDirection: 'row', justifyContent: 'center', gap: spacing.md },
    socialBtn: {
      width: 56, height: 56, borderRadius: 28,
      backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
      alignItems: 'center', justifyContent: 'center',
    },
    footer: { flexDirection: 'row', justifyContent: 'center', marginTop: spacing.xxxl },
  }), [colors]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const login = useAppStore((s) => s.login);
  const hydrate = useAppStore((s) => s.hydrateFromServices);

  const submit = async () => {
    setLoading(true);
    try {
      if (shouldUseMock()) {
        // Mock mode — accept anything, flip local auth flag.
        await new Promise((r) => setTimeout(r, 300));
      } else {
        if (!email || !password) {
          Alert.alert('Missing fields', 'Enter your email and password.');
          return;
        }
        const session = await authService.signInWithPassword(email.trim(), password);
        await hydrate(session.userId);
      }
      login();
      router.replace('/(tabs)/home');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const isLocked = /locked|too many.*attempt|rate.?limit/i.test(msg);
      if (isLocked) {
        Alert.alert(
          'Account temporarily locked',
          'Too many failed sign-in attempts. Wait a few minutes and try again, or reset your password.',
          [
            { text: 'Reset password', onPress: () => router.push('/(auth)/forgot-password') },
            { text: 'OK', style: 'cancel' },
          ],
        );
      } else {
        Alert.alert('Sign-in failed', msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const signInWithApple = async () => {
    setLoading(true);
    try {
      const session = await authService.signInWithApple();
      await hydrate(session.userId);
      login();
      router.replace('/(tabs)/home');
    } catch (e) {
      if (authService.isAppleCancelError(e)) return;
      Alert.alert('Apple Sign-In failed', e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const signInWithGoogle = async () => {
    setLoading(true);
    try {
      const session = await authService.signInWithGoogle();
      await hydrate(session.userId);
      login();
      router.replace('/(tabs)/home');
    } catch (e) {
      if (authService.isGoogleCancelError(e)) return;
      Alert.alert('Google Sign-In failed', e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const signInWithFacebook = async () => {
    setLoading(true);
    try {
      const session = await authService.signInWithFacebook();
      await hydrate(session.userId);
      login();
      router.replace('/(tabs)/home');
    } catch (e) {
      if (authService.isFacebookCancelError(e)) return;
      Alert.alert('Facebook Sign-In failed', e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.xxxl }}>
          <View style={styles.hero}>
            <Text variant="title" style={{ color: colors.brand, letterSpacing: 4 }}>{branding.appDisplayName}</Text>
            <Text variant="h1" style={{ marginTop: spacing.xxl, marginBottom: spacing.sm }}>Welcome back</Text>
            <Text variant="body" muted>Sign in to continue watching your dramas.</Text>
          </View>

          <View style={{ marginTop: spacing.xxxl }}>
            <TextField
              label="Email"
              leftIcon="mail-outline"
              placeholder="you@example.com"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />
            <TextField
              label="Password"
              leftIcon="lock-closed-outline"
              placeholder="••••••••"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              passwordToggle
            />
            <Link href="/(auth)/forgot-password" asChild>
              <Pressable hitSlop={6} style={{ alignSelf: 'flex-end', marginTop: -spacing.xs }}>
                <Text variant="caption" style={{ color: colors.brand, fontWeight: '600' }}>Forgot password?</Text>
              </Pressable>
            </Link>

            <Button title="Sign in" onPress={submit} loading={loading} fullWidth size="lg" style={{ marginTop: spacing.xl }} />

            <View style={styles.dividerRow}>
              <View style={styles.divider} />
              <Text variant="caption" muted style={{ marginHorizontal: spacing.md }}>or continue with</Text>
              <View style={styles.divider} />
            </View>

            <View style={styles.socialRow}>
              {Platform.OS === 'ios' && (
                <Pressable
                  style={styles.socialBtn}
                  onPress={signInWithApple}
                  disabled={loading}
                  accessibilityLabel="Continue with Apple"
                >
                  <Ionicons name="logo-apple" size={22} color={colors.text} />
                </Pressable>
              )}
              <Pressable
                style={styles.socialBtn}
                onPress={signInWithGoogle}
                disabled={loading}
                accessibilityLabel="Continue with Google"
              >
                <Ionicons name="logo-google" size={22} color={colors.text} />
              </Pressable>
              {Platform.OS === 'ios' && (
                <Pressable
                  style={styles.socialBtn}
                  onPress={signInWithFacebook}
                  disabled={loading}
                  accessibilityLabel="Continue with Facebook"
                >
                  <Ionicons name="logo-facebook" size={22} color={colors.text} />
                </Pressable>
              )}
            </View>

            <View style={styles.footer}>
              <Text variant="caption" muted>Don't have an account?</Text>
              <Link href="/(auth)/register" asChild>
                <Pressable hitSlop={6}>
                  <Text variant="caption" style={{ color: colors.brand, fontWeight: '700', marginLeft: 6 }}>Create one</Text>
                </Pressable>
              </Link>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

