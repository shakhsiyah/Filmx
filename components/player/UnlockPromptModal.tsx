import React from 'react';
import { Modal, View, Pressable, Image, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';

/**
 * ReelShort-style "Watch this episode free?" modal. Primary CTA is always the
 * rewarded-ad unlock, with coins + VIP available as understated secondary
 * paths. Matches the pattern used by ReelShort, DramaBox, and TikTok Short
 * Drama — the "free" offer is the loudest to maximise non-payer ad revenue.
 */
type Props = {
  visible: boolean;
  episodeNumber: number;
  posterUrl: string;

  // Rewarded-ad path — the only option in this modal. Coin / VIP paths live
  // in the primary PaywallModal that opens first; this modal is the secondary
  // "last chance to keep the user watching" fallback.
  dailyRemaining: number;
  dailyLimit: number;
  episodesUnlockedPerAd: number;
  watchingAd: boolean;

  onWatchAd: () => void;
  onClose: () => void;
};

export function UnlockPromptModal({
  visible,
  episodeNumber,
  posterUrl,
  dailyRemaining,
  dailyLimit,
  episodesUnlockedPerAd,
  watchingAd,
  onWatchAd,
  onClose,
}: Props) {
  const { colors } = useTheme();
  const usedToday = Math.max(0, dailyLimit - dailyRemaining);
  const atLimit = dailyRemaining <= 0;
  const batchHint = episodesUnlockedPerAd > 1 ? ` · unlocks ${episodesUnlockedPerAd}` : '';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Pressable style={styles.close} onPress={onClose} hitSlop={12}>
            <Ionicons name="close" size={22} color={colors.textMuted} />
          </Pressable>

          <Text variant="h2" style={styles.title}>
            {atLimit ? `Unlock Ep ${episodeNumber}` : 'Watch this episode free?'}
          </Text>

          <View style={styles.posterStack}>
            <View style={[styles.posterShadow, styles.posterShadow2]} />
            <View style={[styles.posterShadow, styles.posterShadow1]} />
            {posterUrl ? (
              <Image source={{ uri: posterUrl }} style={styles.poster} />
            ) : (
              <View style={[styles.poster, styles.posterPlaceholder]} />
            )}
          </View>

          <Pressable
            style={[styles.primaryCta, (atLimit || watchingAd) && styles.ctaDisabled]}
            onPress={onWatchAd}
            disabled={atLimit || watchingAd}
          >
            {watchingAd ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Text variant="bodyBold" style={styles.primaryCtaText}>
                  {atLimit ? 'Come back tomorrow' : `Unlock for Free${batchHint}`}
                </Text>
                <Text variant="small" style={styles.primaryCtaSub}>
                  Watched today ({usedToday}/{dailyLimit})
                </Text>
              </>
            )}
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#1b1c20',
    borderRadius: 18,
    padding: spacing.xl,
    alignItems: 'center',
  },
  close: {
    position: 'absolute',
    top: spacing.md,
    right: spacing.md,
    padding: 4,
    zIndex: 2,
  },
  title: {
    textAlign: 'center',
    marginTop: spacing.sm,
    marginBottom: spacing.xl,
  },
  posterStack: {
    width: 190,
    height: 250,
    marginBottom: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  posterShadow: {
    position: 'absolute',
    width: 170,
    height: 230,
    backgroundColor: '#2a2b2f',
    borderRadius: radius.md,
    top: 10,
  },
  posterShadow1: {
    right: -4,
    transform: [{ rotate: '4deg' }],
    opacity: 0.6,
  },
  posterShadow2: {
    right: -14,
    transform: [{ rotate: '8deg' }],
    opacity: 0.35,
  },
  poster: {
    width: 190,
    height: 250,
    borderRadius: radius.md,
    backgroundColor: '#2a2b2f',
  },
  posterPlaceholder: {
    borderWidth: 1,
    borderColor: '#333',
  },
  primaryCta: {
    width: '100%',
    backgroundColor: '#ef3b63',
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: 'center',
    minHeight: 58,
    justifyContent: 'center',
  },
  ctaDisabled: {
    opacity: 0.55,
  },
  primaryCtaText: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '700',
  },
  primaryCtaSub: {
    color: 'rgba(255, 255, 255, 0.78)',
    marginTop: 2,
    fontSize: 12,
  },
  secondaryRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.xl,
    marginTop: spacing.lg,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
});
