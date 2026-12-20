// Bottom-sheet modal shown on long-press of a drama poster — mirrors the
// DramaBox "Reason for disliking" sheet. Each reason is a one-tap action
// that logs a content-report to the CMS so support can act on patterns.

import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  View,
  ActivityIndicator,
} from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { Drama } from '@/data/types';
import { submitContentReport, DislikeReason } from '@/services/contentReports';

type ReasonRow = { value: DislikeReason; label: string };

const REASONS: ReasonRow[] = [
  { value: 'not_interested', label: 'Not interested' },
  { value: 'not_interested_in_tag', label: 'Not interested in this tag' },
  { value: 'dislike_cast', label: 'Dislike the cast' },
  { value: 'already_watched', label: 'Already watched' },
];

type Props = {
  visible: boolean;
  drama: Drama | null;
  onClose: () => void;
};

export function DislikeContentSheet({ visible, drama, onClose }: Props) {
  const { colors } = useTheme();
  const [submitting, setSubmitting] = useState<DislikeReason | null>(null);
  const [error, setError] = useState<string | null>(null);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        backdrop: {
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.55)',
          justifyContent: 'flex-end',
        },
        sheet: {
          backgroundColor: colors.surface,
          borderTopLeftRadius: radius.lg,
          borderTopRightRadius: radius.lg,
          paddingTop: spacing.lg,
          paddingBottom: spacing.xl,
          paddingHorizontal: spacing.lg,
        },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          marginBottom: spacing.lg,
        },
        poster: {
          width: 52,
          height: 70,
          borderRadius: radius.sm,
          backgroundColor: colors.surfaceAlt ?? colors.surface,
        },
        card: {
          backgroundColor: colors.surfaceAlt ?? colors.surface,
          borderRadius: radius.md,
          overflow: 'hidden',
        },
        sectionLabel: {
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.md,
          paddingBottom: spacing.sm,
        },
        row: {
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        },
        rowPressed: { opacity: 0.6 },
        divider: {
          height: StyleSheet.hairlineWidth,
          backgroundColor: colors.divider ?? 'rgba(255,255,255,0.08)',
          marginHorizontal: spacing.lg,
        },
        error: {
          marginTop: spacing.md,
          color: colors.danger ?? '#ff6b6b',
          textAlign: 'center',
        },
      }),
    [colors],
  );

  const handlePick = async (reason: DislikeReason) => {
    if (!drama || submitting) return;
    setSubmitting(reason);
    setError(null);
    try {
      await Haptics.selectionAsync();
      await submitContentReport({ dramaId: drama.id, reason });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onClose();
    } catch (e: any) {
      setError(e?.message ?? 'Could not send feedback. Try again.');
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable onPress={() => {}} style={styles.sheet}>
          {drama && (
            <View style={styles.header}>
              <Image
                source={{ uri: drama.posterUrl }}
                style={styles.poster}
                contentFit="cover"
                transition={120}
              />
              <Text variant="bodyBold" numberOfLines={2} style={{ flex: 1 }}>
                {drama.title}
              </Text>
            </View>
          )}

          <View style={styles.card}>
            <View style={styles.sectionLabel}>
              <Text variant="small" muted>Reason for disliking:</Text>
            </View>
            {REASONS.map((r, i) => (
              <React.Fragment key={r.value}>
                {i > 0 && <View style={styles.divider} />}
                <Pressable
                  style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                  onPress={() => handlePick(r.value)}
                  disabled={submitting !== null}
                >
                  <Text variant="body">{r.label}</Text>
                  {submitting === r.value && (
                    <ActivityIndicator size="small" color={colors.textMuted} />
                  )}
                </Pressable>
              </React.Fragment>
            ))}
          </View>

          {error && <Text variant="small" style={styles.error}>{error}</Text>}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
