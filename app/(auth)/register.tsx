import React, { useMemo, useState } from 'react';
import { View, StyleSheet, KeyboardAvoidingView, Platform, Pressable, ScrollView, Alert, Linking } from 'react-native';
import { router, Link } from 'expo-router';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useTheme } from '@/theme/ThemeContext';
import { type AppColors } from '@/theme/palettes';
import { spacing } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import * as authService from '@/services/auth';
import { enterAppAfterSignIn } from '@/lib/launch';
import { shouldUseMock } from '@/lib/env';
import { useAuthScreens } from '@/services/authScreens';

export default function RegisterScreen() {
  const { colors } = useTheme();
  const auth = useAuthScreens();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [agree, setAgree] = useState(false);
  const login = useAppStore((s) => s.login);
  const hydrate = useAppStore((s) => s.hydrateFromServices);

  // If terms aren't required by the CMS, the checkbox is hidden and we treat
  // the user as implicitly consenting (the Terms line is still shown as a
  // caption below the button for legal visibility).
  const needsTerms = auth.terms.required;
  const canSubmit =
    (!needsTerms || agree) &&
    (!auth.register.nameRequired || name.trim().length > 0);

  const submit = async () => {
    if (needsTerms && !agree) {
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
      await enterAppAfterSignIn();
    } catch (e) {
      Alert.alert('Sign-up failed', e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  // Render the terms line with inline tappable Terms + Privacy Policy links.
  // Highlights any case-insensitive match of "terms" or "privacy policy" in
  // the CMS-provided sentence so admins can rewrite the copy freely without
  // breaking the link anchors.
  const termsLine = useMemo(() => renderTermsLine(auth.terms, colors), [auth.terms, colors]);
  const styles = useMemo(() => StyleSheet.create({
    agreeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
    checkbox: {
      width: 20, height: 20, borderRadius: 4,
      borderWidth: 1.5, borderColor: colors.borderStrong,
      alignItems: 'center', justifyContent: 'center',
    },
    checkboxActive: { backgroundColor: colors.brand, borderColor: colors.brand },
    footer: { flexDirection: 'row', justifyContent: 'center', marginTop: spacing.xxxl },
  }), [colors]);

  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.xxxl }}>
          <Text variant="h1">{auth.register.title}</Text>
          <Text variant="body" muted style={{ marginTop: spacing.sm }}>{auth.register.subtitle}</Text>

          <View style={{ marginTop: spacing.xxl }}>
            <TextField
              label={auth.register.nameLabel}
              leftIcon="person-outline"
              placeholder={auth.register.namePlaceholder}
              value={name}
              onChangeText={setName}
            />
            <TextField
              label={auth.register.emailLabel}
              leftIcon="mail-outline"
              placeholder={auth.register.emailPlaceholder}
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />
            <TextField
              label={auth.register.passwordLabel}
              leftIcon="lock-closed-outline"
              placeholder={auth.register.passwordPlaceholder}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              passwordToggle
            />

            {needsTerms ? (
              <Pressable onPress={() => setAgree((a) => !a)} style={styles.agreeRow}>
                <View style={[styles.checkbox, agree && styles.checkboxActive]}>
                  {agree ? <Text variant="small" style={{ color: '#000', fontWeight: '800' }}>✓</Text> : null}
                </View>
                <Text variant="caption" muted style={{ flex: 1 }}>{termsLine}</Text>
              </Pressable>
            ) : (
              <Text variant="caption" muted style={{ marginTop: spacing.md }}>{termsLine}</Text>
            )}

            <Button
              title={auth.register.submitButtonText}
              onPress={submit}
              loading={loading}
              disabled={!canSubmit}
              fullWidth
              size="lg"
              style={{ marginTop: spacing.xl }}
            />

            <View style={styles.footer}>
              <Text variant="caption" muted>{auth.register.signInPromptText}</Text>
              <Link href="/(auth)/login" asChild>
                <Pressable hitSlop={6}>
                  <Text variant="caption" style={{ color: colors.brand, fontWeight: '700', marginLeft: 6 }}>{auth.register.signInLinkText}</Text>
                </Pressable>
              </Link>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

// Splits the CMS-provided terms sentence into text runs + highlighted links.
// Matches "terms" and "privacy policy" (or "privacy") case-insensitively so
// admins can edit the copy without breaking the links.
function renderTermsLine(
  terms: { agreementText: string; termsUrl: string; privacyUrl: string },
  colors: AppColors,
) {
  const parts: React.ReactNode[] = [];
  const rx = /(terms(?: and conditions| of service)?|privacy(?: policy)?)/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = rx.exec(terms.agreementText)) !== null) {
    if (match.index > lastIndex) {
      parts.push(terms.agreementText.slice(lastIndex, match.index));
    }
    const label = match[0];
    const url = /privacy/i.test(label) ? terms.privacyUrl : terms.termsUrl;
    parts.push(
      <Text
        key={`l${key++}`}
        variant="caption"
        style={{ color: colors.brand, fontWeight: '600' }}
        onPress={() => url && Linking.openURL(url).catch(() => {})}
      >
        {label}
      </Text>,
    );
    lastIndex = rx.lastIndex;
  }
  if (lastIndex < terms.agreementText.length) {
    parts.push(terms.agreementText.slice(lastIndex));
  }
  return <>{parts}</>;
}
