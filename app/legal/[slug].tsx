import React, { useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, Pressable, ScrollView, ActivityIndicator, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import * as legal from '@/services/legal';

/**
 * Renders a CMS-driven legal document (User Policy, Privacy Policy, etc).
 *
 * Text is wrapped in <Text selectable> so users can long-press to copy any
 * paragraph — a basic accessibility expectation for legal docs.
 *
 * Route: /legal/user-policy, /legal/privacy-policy, ...
 */
export default function LegalDocumentScreen() {
  const params = useLocalSearchParams<{ slug?: string | string[] }>();
  const rawSlug = Array.isArray(params.slug) ? params.slug[0] : params.slug;
  const slug = (rawSlug ?? 'user-policy') as legal.LegalSlug;

  const { colors } = useTheme();
  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    headerTitle: { flex: 1, textAlign: 'center' },
    content: { padding: spacing.xl, paddingBottom: spacing.xxxl },
    meta: {
      color: colors.textMuted,
      marginTop: spacing.xs,
      marginBottom: spacing.xl,
    },
    intro: {
      color: colors.text,
      lineHeight: 22,
      marginBottom: spacing.xxl,
    },
    section: { marginBottom: spacing.xl },
    heading: {
      color: colors.text,
      fontWeight: '700',
      fontSize: 17,
      marginBottom: spacing.sm,
    },
    body: {
      color: colors.textMuted,
      lineHeight: 22,
    },
    footer: {
      marginTop: spacing.xl,
      padding: spacing.lg,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xxl },
  }), [colors]);

  const [doc, setDoc] = useState<legal.LegalDocument | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    legal.getLegalDocument(slug)
      .then((d) => { if (!cancelled) setDoc(d); })
      .catch(() => { if (!cancelled) setDoc(null); });
    return () => { cancelled = true; };
  }, [slug]);

  const titleForSlug = (s: string) =>
    s.split('-').map((w) => w[0]?.toUpperCase() + w.slice(1)).join(' ');

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <Text variant="title" numberOfLines={1} style={styles.headerTitle}>
          {doc?.title ?? titleForSlug(slug)}
        </Text>
        <View style={{ width: 24 }} />
      </View>

      {doc === undefined ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.brand} />
        </View>
      ) : doc === null ? (
        <View style={styles.centered}>
          <Ionicons name="document-text-outline" size={42} color={colors.textMuted} />
          <Text variant="title" style={{ marginTop: spacing.md }}>Document unavailable</Text>
          <Text variant="body" muted align="center" style={{ marginTop: spacing.sm }}>
            We couldn't load this document. Check your connection and try again.
          </Text>
        </View>
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          <Text selectable style={styles.meta}>
            Version {doc.version} · Effective {new Date(doc.effectiveDate).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}
          </Text>

          {doc.intro ? (
            <Text selectable style={styles.intro}>{doc.intro}</Text>
          ) : null}

          {doc.sections.map((s, i) => (
            <View key={`${i}-${s.heading}`} style={styles.section}>
              <Text selectable style={styles.heading}>{s.heading}</Text>
              <Text selectable style={styles.body}>{s.body}</Text>
            </View>
          ))}

          {doc.contactEmail ? (
            <View style={styles.footer}>
              <Text variant="caption" muted>Questions about this document?</Text>
              <Pressable onPress={() => Linking.openURL(`mailto:${doc.contactEmail}`)} hitSlop={6}>
                <Text variant="bodyBold" style={{ color: colors.brand, marginTop: 4 }} selectable>
                  {doc.contactEmail}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
