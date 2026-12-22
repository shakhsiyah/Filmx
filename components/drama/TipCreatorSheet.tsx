// Bottom-sheet modal shown when a viewer taps the gold $ button on the
// drama detail. Sends real money (not coins) to the creator — 70% to the
// creator, 30% to the platform.
//
// IAP note: the actual purchase flow (Apple IAP / Google Play Billing) is
// NOT wired yet. For now submitting the sheet records a `pending_payment`
// tip on the server; the creator doesn't actually receive funds until the
// IAP integration lands (see docs/creator-tipping.md). The UI below is
// honest about that — success state says "Tip reserved" not "Tip sent".

import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { Drama } from '@/data/types';
import { submitTipIntent } from '@/services/creatorTips';

// Amounts in cents — match these to your IAP SKUs when you wire the real
// purchase flow (e.g. com.filmx.tip.100, com.filmx.tip.300, etc.).
const PRESETS = [100, 300, 500, 1000] as const; // $1, $3, $5, $10
const CREATOR_SPLIT_PCT = 70;
// Mobile tips always route through IAP → the store takes 30% at the standard
// tier. We surface this to the user honestly: "Creator gets X of your $3".
// (For Apple Small Business tier this becomes 15%; the webhook reconciles the
// actual figures when the capture lands.)
const STORE_FEE_PCT = 30;

const formatUsd = (cents: number) =>
  `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;

type Props = {
  visible: boolean;
  drama: Drama | null;
  onClose: () => void;
};

export function TipCreatorSheet({ visible, drama, onClose }: Props) {
  const { colors } = useTheme();
  const [selected, setSelected] = useState<number | 'custom'>(300);
  const [customDollars, setCustomDollars] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cents =
    selected === 'custom'
      ? Math.floor(Number(customDollars.replace(',', '.')) * 100) || 0
      : selected;
  const tooLow = cents > 0 && cents < 100;
  const canSubmit = cents >= 100 && !submitting && !done && !!drama;
  // Store takes its cut first, then the remainder is split 70/30 (creator/us).
  const storeFee = Math.floor((cents * STORE_FEE_PCT) / 100);
  const postStore = cents - storeFee;
  const creatorShare = Math.floor((postStore * CREATOR_SPLIT_PCT) / 100);
  const platformShare = postStore - creatorShare;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        backdrop: {
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.6)',
          justifyContent: 'flex-end',
        },
        sheet: {
          backgroundColor: colors.surface,
          borderTopLeftRadius: radius.lg,
          borderTopRightRadius: radius.lg,
          padding: spacing.lg,
          maxHeight: '90%',
        },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          marginBottom: spacing.lg,
        },
        poster: {
          width: 46,
          height: 62,
          borderRadius: radius.sm,
          backgroundColor: colors.surfaceAlt ?? colors.surface,
        },
        sectionLabel: {
          marginTop: spacing.md,
          marginBottom: spacing.sm,
        },
        amountRow: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: spacing.sm,
        },
        chip: {
          flexGrow: 1,
          minWidth: '22%',
          paddingVertical: spacing.sm + 4,
          borderRadius: radius.md,
          backgroundColor: colors.surfaceAlt ?? colors.surface,
          borderWidth: 1,
          borderColor: colors.divider ?? 'rgba(255,255,255,0.08)',
          alignItems: 'center',
          justifyContent: 'center',
        },
        chipActive: {
          borderColor: colors.gold,
          backgroundColor: 'rgba(212,175,55,0.08)',
        },
        chipLabel: { fontWeight: '800', color: colors.text, fontSize: 18 },
        chipLabelActive: { color: colors.gold },
        customInput: {
          marginTop: spacing.sm,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.divider ?? 'rgba(255,255,255,0.08)',
          backgroundColor: colors.surfaceAlt ?? colors.surface,
          color: colors.text,
          fontSize: 16,
        },
        messageInput: {
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.divider ?? 'rgba(255,255,255,0.08)',
          backgroundColor: colors.surfaceAlt ?? colors.surface,
          color: colors.text,
          minHeight: 64,
          textAlignVertical: 'top',
        },
        splitRow: {
          marginTop: spacing.md,
          paddingHorizontal: spacing.sm,
          paddingVertical: spacing.sm,
          borderRadius: radius.md,
          backgroundColor: 'rgba(212,175,55,0.06)',
        },
        confirm: {
          marginTop: spacing.md,
          paddingVertical: spacing.md,
          borderRadius: radius.pill ?? 999,
          backgroundColor: colors.gold,
          alignItems: 'center',
        },
        confirmDisabled: { opacity: 0.45 },
        confirmLabel: { color: '#000', fontWeight: '800', fontSize: 16 },
        error: {
          marginTop: spacing.md,
          color: colors.danger ?? '#ff6b6b',
          textAlign: 'center',
        },
        success: {
          alignItems: 'center',
          paddingVertical: spacing.xl,
        },
      }),
    [colors],
  );

  const reset = () => {
    setSelected(300);
    setCustomDollars('');
    setMessage('');
    setSubmitting(false);
    setDone(false);
    setError(null);
  };

  const close = () => {
    reset();
    onClose();
  };

  const handleSubmit = async () => {
    if (!canSubmit || !drama) return;
    setSubmitting(true);
    setError(null);
    try {
      await Haptics.selectionAsync();
      await submitTipIntent({
        dramaId: drama.id,
        amountMinorUnits: cents,
        currency: 'usd',
        message: message.trim() || undefined,
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setDone(true);
    } catch (e: any) {
      setError(e?.message ?? 'Could not send tip. Try again.');
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable onPress={() => {}} style={styles.sheet}>
          {done ? (
            <View style={styles.success}>
              <Text variant="h3" style={{ marginBottom: spacing.sm }}>
                Tip reserved
              </Text>
              <Text variant="body" muted style={{ textAlign: 'center', marginBottom: spacing.lg }}>
                We'll charge {formatUsd(cents)}, and {formatUsd(creatorShare)} will reach the creator once your payment is confirmed.
              </Text>
              <Pressable onPress={close} style={[styles.confirm, { paddingHorizontal: spacing.xl }]}>
                <Text style={styles.confirmLabel}>Done</Text>
              </Pressable>
            </View>
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {drama && (
                <View style={styles.header}>
                  <Image
                    source={{ uri: drama.portraitUrl || drama.posterUrl }}
                    style={styles.poster}
                    contentFit="cover"
                    transition={120}
                  />
                  <View style={{ flex: 1 }}>
                    <Text variant="caption" muted>Tip the team behind</Text>
                    <Text variant="bodyBold" numberOfLines={2}>{drama.title}</Text>
                  </View>
                </View>
              )}

              <Text variant="small" muted style={styles.sectionLabel}>
                CHOOSE AN AMOUNT
              </Text>
              <View style={styles.amountRow}>
                {PRESETS.map((amt) => {
                  const active = selected === amt;
                  return (
                    <Pressable
                      key={amt}
                      onPress={() => { setSelected(amt); setCustomDollars(''); }}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>
                        {formatUsd(amt)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <TextInput
                value={selected === 'custom' ? customDollars : ''}
                onChangeText={(v) => {
                  const clean = v.replace(/[^0-9.,]/g, '');
                  setCustomDollars(clean);
                  setSelected('custom');
                }}
                onFocus={() => setSelected('custom')}
                placeholder="Custom amount (USD, min $1)"
                placeholderTextColor={colors.textDim}
                keyboardType="decimal-pad"
                style={styles.customInput}
                maxLength={6}
              />

              <Text variant="small" muted style={styles.sectionLabel}>
                MESSAGE (OPTIONAL)
              </Text>
              <TextInput
                value={message}
                onChangeText={setMessage}
                placeholder="Say something nice — up to 140 chars"
                placeholderTextColor={colors.textDim}
                style={styles.messageInput}
                multiline
                maxLength={140}
              />

              {cents >= 100 && (
                <View style={styles.splitRow}>
                  <Text variant="small" style={{ color: colors.text, fontWeight: '600', marginBottom: 2 }}>
                    Creator receives {formatUsd(creatorShare)}
                  </Text>
                  <Text variant="small" muted>
                    of your {formatUsd(cents)} tip — App Store takes {formatUsd(storeFee)}, Filmx keeps {formatUsd(platformShare)}
                  </Text>
                </View>
              )}

              <Pressable
                onPress={handleSubmit}
                disabled={!canSubmit}
                style={[styles.confirm, !canSubmit && styles.confirmDisabled]}
              >
                {submitting ? (
                  <ActivityIndicator color="#000" />
                ) : (
                  <Text style={styles.confirmLabel}>
                    {tooLow
                      ? 'Minimum tip is $1'
                      : cents < 100
                      ? 'Pick an amount'
                      : `Tip ${formatUsd(cents)}`}
                  </Text>
                )}
              </Pressable>

              {error && <Text variant="small" style={styles.error}>{error}</Text>}
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
