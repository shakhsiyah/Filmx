import React, { useMemo } from 'react';
import { Modal, View, Pressable, Image, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';

/**
 * Primary paywall — opens first when a locked episode is tapped. ReelShort /
 * DramaBox style: push the monetised paths (coins + VIP) hard here, let the
 * user dismiss, then the player follows up with the softer "Watch ad free"
 * secondary modal. Together the two form the standard conversion funnel.
 */
type Props = {
  visible: boolean;
  episodeNumber: number;
  posterUrl: string;
  cost: number;
  coinBalance: number;
  onUseCoins: () => void;
  onBuyCoins: () => void;
  onGoVip: () => void;
  onClose: () => void;
};

export function PaywallModal({
  visible,
  episodeNumber,
  posterUrl,
  cost,
  coinBalance,
  onUseCoins,
  onBuyCoins,
  onGoVip,
  onClose,
}: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.72)',
      // Push the card to the bottom edge; the slide animation then reads as a
      // bottom sheet rising to meet the finger.
      justifyContent: 'flex-end',
    },
    card: {
      width: '100%',
      backgroundColor: '#1b1c20',
      // Rounded top only — bottom is flush with the screen edge.
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      padding: spacing.xl,
      // Extra bottom padding so the VIP button isn't hugging the safe-area line.
      paddingBottom: spacing.xxl + spacing.md,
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
    },
    subtitle: {
      textAlign: 'center',
      marginTop: 6,
      marginBottom: spacing.xl,
      paddingHorizontal: spacing.md,
    },
    poster: {
      width: 170,
      height: 230,
      borderRadius: radius.md,
      marginBottom: spacing.xl,
      backgroundColor: '#2a2b2f',
    },
    posterPlaceholder: {
      borderWidth: 1,
      borderColor: '#333',
    },
    primaryCta: {
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.brand,
      paddingVertical: 14,
      borderRadius: radius.md,
      marginBottom: spacing.sm,
    },
    primaryCtaText: {
      color: '#fff',
      fontSize: 17,
      fontWeight: '700',
    },
    vipCta: {
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 14,
      borderRadius: radius.md,
      overflow: 'hidden',
    },
    vipCtaText: {
      color: '#000',
      fontSize: 16,
      fontWeight: '700',
    },
    hint: {
      textAlign: 'center',
      marginTop: spacing.md,
    },
  }), [colors]);
  const hasEnoughCoins = coinBalance >= cost;
  const shortfall = Math.max(0, cost - coinBalance);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {/* Pressable backdrop — tapping the dimmed area closes the sheet. */}
      <Pressable style={styles.backdrop} onPress={onClose}>
        {/* Inner Pressable blocks the backdrop tap from firing when the user
            taps inside the sheet itself. */}
        <Pressable style={styles.card} onPress={() => { /* swallow */ }}>
          <Pressable style={styles.close} onPress={onClose} hitSlop={12}>
            <Ionicons name="close" size={22} color={colors.textMuted} />
          </Pressable>

          <Text variant="h2" style={styles.title}>Unlock Episode {episodeNumber}</Text>
          <Text variant="caption" muted style={styles.subtitle}>
            {hasEnoughCoins
              ? 'Spend coins or unlock every episode with VIP.'
              : `${shortfall} more coins needed · or unlock everything with VIP.`}
          </Text>

          {posterUrl ? (
            <Image source={{ uri: posterUrl }} style={styles.poster} />
          ) : (
            <View style={[styles.poster, styles.posterPlaceholder]} />
          )}

          {/* Primary action — spend coins directly if the user has them,
              otherwise route them to the coin store. */}
          <Pressable
            style={styles.primaryCta}
            onPress={hasEnoughCoins ? onUseCoins : onBuyCoins}
          >
            <Ionicons name="logo-usd" size={18} color="#fff" style={{ marginRight: 6 }} />
            <Text variant="bodyBold" style={styles.primaryCtaText}>
              {hasEnoughCoins ? `Use ${cost} coins` : `Get ${shortfall}+ coins`}
            </Text>
          </Pressable>

          {/* VIP upsell — always present, gold-styled to signal premium. */}
          <Pressable style={styles.vipCta} onPress={onGoVip}>
            <LinearGradient
              colors={['#f5c542', '#d79b17']}
              style={StyleSheet.absoluteFill}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
            />
            <Ionicons name="star" size={16} color="#000" style={{ marginRight: 6 }} />
            <Text variant="bodyBold" style={styles.vipCtaText}>
              Join VIP · Unlock everything
            </Text>
          </Pressable>

          <Text variant="small" muted style={styles.hint}>
            Or close this to watch an ad for free.
          </Text>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

