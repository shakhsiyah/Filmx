// SupportCreatorPrompt
// ====================
// Prompt shown to the viewer to tip the creator at moments of high intent:
//   1. Overlay variant — rendered over the paused video after the FINAL
//      episode of a drama ends. Catches the emotional peak right after
//      the arc resolves (where completion → intent-to-pay is highest).
//   2. Inline variant — rendered at the bottom of the Episodes tab on
//      drama detail, so users who haven't finished yet still see a soft
//      reminder every time they open the series page.
//
// Both variants open TipCreatorSheet (same money flow as the gold $ button
// in the drama-detail hero). Single component so the copy, CTA, and gold
// treatment stay in lockstep across phone, tablet, and TV.

import React, { useMemo, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { Drama } from '@/data/types';
import { TipCreatorSheet } from '@/components/drama/TipCreatorSheet';

type Props = {
  drama: Drama | null;
  variant: 'inline' | 'overlay';
  // Overlay only — called when the user dismisses without tipping. Inline
  // never dismisses (it's part of the page).
  onDismiss?: () => void;
};

export function SupportCreatorPrompt({ drama, variant, onDismiss }: Props) {
  const { colors } = useTheme();
  const [sheetOpen, setSheetOpen] = useState(false);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        inlineCard: {
          marginTop: spacing.lg,
          padding: spacing.lg,
          borderRadius: radius.lg,
          backgroundColor: 'rgba(212,175,55,0.08)',
          borderWidth: 1,
          borderColor: 'rgba(212,175,55,0.35)',
          gap: spacing.md,
        },
        overlayRoot: {
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: 0,
          right: 0,
          backgroundColor: 'rgba(0,0,0,0.75)',
          alignItems: 'center',
          justifyContent: 'center',
          padding: spacing.xl,
        },
        overlayCard: {
          maxWidth: 520,
          width: '100%',
          padding: spacing.xl,
          borderRadius: radius.lg,
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: 'rgba(212,175,55,0.45)',
          gap: spacing.lg,
          alignItems: 'center',
        },
        iconCircle: {
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: 'rgba(212,175,55,0.14)',
          alignItems: 'center',
          justifyContent: 'center',
        },
        headlineInline: {
          fontSize: 18,
          fontWeight: '800',
          color: colors.text,
        },
        headlineOverlay: {
          fontSize: 24,
          fontWeight: '900',
          color: colors.text,
          textAlign: 'center',
        },
        body: {
          color: colors.textMuted,
          fontSize: 14,
          lineHeight: 20,
        },
        bodyOverlay: {
          textAlign: 'center',
        },
        actionsRow: {
          flexDirection: 'row',
          gap: spacing.md,
          width: '100%',
        },
        primaryBtn: {
          flex: 1,
          paddingVertical: spacing.md,
          paddingHorizontal: spacing.lg,
          borderRadius: radius.md,
          backgroundColor: '#D4AF37',
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: spacing.sm,
        },
        primaryLabel: {
          color: '#1A1407',
          fontWeight: '800',
          fontSize: 15,
        },
        secondaryBtn: {
          paddingVertical: spacing.md,
          paddingHorizontal: spacing.lg,
          borderRadius: radius.md,
          backgroundColor: 'transparent',
          borderWidth: 1,
          borderColor: colors.divider ?? 'rgba(255,255,255,0.15)',
          alignItems: 'center',
          justifyContent: 'center',
        },
        secondaryLabel: {
          color: colors.textMuted,
          fontWeight: '600',
          fontSize: 14,
        },
      }),
    [colors],
  );

  if (!drama) return null;

  const content = (
    <>
      <View style={variant === 'overlay' ? styles.iconCircle : undefined}>
        <Ionicons
          name="logo-usd"
          size={variant === 'overlay' ? 28 : 22}
          color="#D4AF37"
        />
      </View>
      <View style={{ gap: spacing.sm, alignItems: variant === 'overlay' ? 'center' : 'flex-start' }}>
        <Text style={variant === 'overlay' ? styles.headlineOverlay : styles.headlineInline}>
          Loved this series?
        </Text>
        <Text style={[styles.body, variant === 'overlay' && styles.bodyOverlay]}>
          Support the talented creators behind this story and help them bring
          their next production to life.
        </Text>
      </View>
      <View style={styles.actionsRow}>
        <Pressable
          onPress={() => setSheetOpen(true)}
          style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }]}
          hasTVPreferredFocus={variant === 'overlay'}
        >
          <Ionicons name="logo-usd" size={16} color="#1A1407" />
          <Text style={styles.primaryLabel}>Send a tip</Text>
        </Pressable>
        {variant === 'overlay' && onDismiss ? (
          <Pressable
            onPress={onDismiss}
            style={({ pressed }) => [styles.secondaryBtn, pressed && { opacity: 0.6 }]}
          >
            <Text style={styles.secondaryLabel}>Not now</Text>
          </Pressable>
        ) : null}
      </View>
    </>
  );

  return (
    <>
      {variant === 'overlay' ? (
        <View style={styles.overlayRoot} pointerEvents="box-none">
          <View style={styles.overlayCard}>{content}</View>
        </View>
      ) : (
        <View style={styles.inlineCard}>{content}</View>
      )}
      <TipCreatorSheet
        visible={sheetOpen}
        drama={drama}
        onClose={() => setSheetOpen(false)}
      />
    </>
  );
}
