// TV sign-in via email + password only. The device-pairing / activation-code
// flow was removed — operators prefer that TV viewers type credentials with
// the on-screen remote keyboard rather than hop to a second device. If you
// want pairing back, restore this file from git; the server-side helpers in
// services/tvPair.ts still exist.

import React, { useMemo, useState } from 'react';
import { View, StyleSheet, ActivityIndicator, TextInput } from 'react-native';
import { router } from 'expo-router';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { spacing, radius } from '@/theme/spacing';
import * as authService from '@/services/auth';
import { useAppStore } from '@/store/useAppStore';
import { TVFocusable } from '@/components/tv/TVFocusable';

export default function TVLogin() {
  return <EmailLogin onSuccess={() => router.replace('/(tv)')} />;
}

// --- Email sign-in --------------------------------------------------------

function EmailLogin({ onSuccess }: { onSuccess: () => void }) {
  const { colors } = useTheme();
  const setAuthed = useAppStore((s) => s.setAuthed);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: {
          flex: 1,
          backgroundColor: colors.bg,
          alignItems: 'center',
          justifyContent: 'center',
          padding: spacing.xl * 2,
        },
        card: {
          width: '100%',
          maxWidth: 720,
          backgroundColor: colors.surface,
          borderRadius: radius.lg,
          padding: spacing.xl * 1.5,
          borderWidth: 1,
          borderColor: colors.divider ?? 'rgba(255,255,255,0.08)',
        },
        brand: {
          color: colors.gold,
          fontSize: 14,
          fontWeight: '800',
          letterSpacing: 3,
          textTransform: 'uppercase',
          marginBottom: spacing.sm,
        },
        headline: {
          color: colors.text,
          fontSize: 40,
          fontWeight: '900',
          lineHeight: 48,
          marginBottom: spacing.md,
        },
        sub: {
          color: colors.textMuted,
          fontSize: 16,
          marginBottom: spacing.xl,
          lineHeight: 22,
        },
        label: {
          color: colors.textMuted,
          fontSize: 12,
          fontWeight: '700',
          letterSpacing: 2,
          textTransform: 'uppercase',
          marginBottom: 4,
        },
        signIn: {
          marginTop: spacing.md,
          paddingVertical: spacing.md + 2,
          borderRadius: 999,
          backgroundColor: colors.gold,
          alignItems: 'center',
        },
        signInDisabled: { opacity: 0.5 },
        signInLabel: { color: '#000', fontSize: 18, fontWeight: '800' },
        error: {
          color: colors.danger ?? '#ff6b6b',
          marginTop: spacing.md,
          textAlign: 'center',
        },
      }),
    [colors],
  );

  const canSubmit = email.trim().length > 0 && password.length > 0 && !busy;

  const handleSignIn = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const session = await authService.signInWithPassword(email.trim(), password);
      setAuthed({ authed: true, user: { email: session.email ?? email.trim() } });
      onSuccess();
    } catch (e: any) {
      setError(e?.message ?? 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <View style={styles.card}>
        <Text style={styles.brand}>Origin Max · TV</Text>
        <Text style={styles.headline}>Sign in</Text>
        <Text style={styles.sub}>Enter the email and password you use on the mobile app.</Text>

        <Text style={styles.label}>Email</Text>
        <TVField
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
        />
        <Text style={styles.label}>Password</Text>
        <TVField
          value={password}
          onChangeText={setPassword}
          placeholder="••••••••"
          secureTextEntry
        />

        <TVFocusable
          hasTVPreferredFocus
          style={{ ...styles.signIn, ...(canSubmit ? {} : styles.signInDisabled) }}
          onPress={handleSignIn}
          disabled={!canSubmit}
        >
          {busy ? (
            <ActivityIndicator color="#000" />
          ) : (
            <Text style={styles.signInLabel}>Sign in</Text>
          )}
        </TVFocusable>

        {error && <Text style={styles.error}>{error}</Text>}
      </View>
    </View>
  );
}

function TVField(props: React.ComponentProps<typeof TextInput>) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      {...props}
      onFocus={(e) => {
        setFocused(true);
        props.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        props.onBlur?.(e);
      }}
      placeholderTextColor={colors.textDim}
      style={{
        backgroundColor: colors.surfaceAlt ?? colors.bg,
        color: colors.text,
        borderRadius: radius.md,
        borderWidth: 2,
        borderColor: focused ? colors.gold : colors.divider ?? 'rgba(255,255,255,0.08)',
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md + 2,
        fontSize: 18,
        marginBottom: spacing.lg,
      }}
    />
  );
}
