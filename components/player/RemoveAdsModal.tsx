import React, { useMemo } from 'react';
import { Modal, View, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';

/**
 * Dedicated modal for the "Unlock no Ads" flow — spend coins to remove
 * the pre-roll / mid-roll / inter-episode ads for this one episode.
 *
 * Distinct from PaywallModal (content gating, deprecated for this app's
 * free-content model) and from UnlockPromptModal (rewarded-ad unlock,
 * which is a different user choice). Three CTAs:
 *
 *   • Unlock no Ads · N coins — spends coins, marks episode ad-free
 *   • Get VIP — permanent ad-free via subscription
 *   • Keep watching with ads — dismiss, user accepts the status quo
 */
type Props = {
  visible: boolean;
  episodeNumber: number;
  cost: number;
  coinBalance: number;
  onUnlockNoAds: () => void;
  onBuyCoins: () => void;
  onGoVip: () => void;
  onClose: () => void;
  busy?: boolean;
};

export function RemoveAdsModal({
  visible,
  episodeNumber,
  cost,
  coinBalance,
  onUnlockNoAds,
  onBuyCoins,
  onGoVip,
  onClose,
  busy,
}: Props) {
  const { colors } = useTheme();
  const canAfford = coinBalance >= cost;

  const styles = useMemo(() => StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.75)',
      justifyContent: 'flex-end',
    },
    card: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      padding: spacing.lg,
      paddingBottom: spacing.xxl,
      alignItems: 'stretch',
    },
    handle: {
      alignSelf: 'center',
      width: 48,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      marginBottom: spacing.lg,
    },
    hero: {
      alignItems: 'center',
      gap: spacing.sm,
      marginBottom: spacing.lg,
    },
    heroIconWrap: {
      width: 72,
      height: 72,
      borderRadius: 36,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.sm,
    },
    title: {
      textAlign: 'center',
    },
    sub: {
      textAlign: 'center',
      marginBottom: spacing.sm,
    },
    primary: {
      borderRadius: radius.lg,
      overflow: 'hidden',
      marginBottom: spacing.sm,
    },
    primaryInner: {
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    primaryText: {
      color: colors.textInverse,
    },
    primaryDisabled: {
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.lg,
      marginBottom: spacing.sm,
    },
    secondary: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.md,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: spacing.sm,
    },
    tertiary: {
      alignItems: 'center',
      paddingVertical: spacing.sm,
    },
    balance: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      marginTop: spacing.xs,
    },
  }), [colors]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.handle} />

          {/* Hero */}
          <View style={styles.hero}>
            <View style={[styles.heroIconWrap, { backgroundColor: colors.brand + '22' }]}>
              <Ionicons name="shield-checkmark" size={36} color={colors.brand} />
            </View>
            <Text variant="h3" style={styles.title}>
              Unlock no Ads
            </Text>
            <Text variant="caption" muted style={styles.sub}>
              Watch Ep {episodeNumber} without pre-roll or mid-roll interruptions.
            </Text>
          </View>

          {/* Primary CTA: coin spend */}
          {canAfford ? (
            <Pressable onPress={busy ? undefined : onUnlockNoAds} style={styles.primary} disabled={busy}>
              <LinearGradient
                colors={[colors.brand, colors.brandDark ?? colors.brand]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.primaryInner}
              >
                {busy ? (
                  <ActivityIndicator color={colors.textInverse} />
                ) : (
                  <>
                    <Ionicons name="shield-checkmark" size={18} color={colors.textInverse} />
                    <Text variant="bodyBold" style={styles.primaryText}>
                      Unlock no Ads · {cost} coins
                    </Text>
                  </>
                )}
              </LinearGradient>
            </Pressable>
          ) : (
            <Pressable onPress={onBuyCoins} style={styles.primaryDisabled}>
              <Text variant="bodyBold" muted>
                Need {cost - coinBalance} more coins
              </Text>
              <Text variant="caption" dim>Tap to buy more coins</Text>
            </Pressable>
          )}

          {/* Secondary: VIP */}
          <Pressable onPress={onGoVip} style={styles.secondary}>
            <Ionicons name="star" size={16} color={colors.gold} />
            <Text variant="bodyBold">Get VIP — no ads on every episode</Text>
          </Pressable>

          {/* Tertiary: dismiss */}
          <Pressable onPress={onClose} style={styles.tertiary} disabled={busy}>
            <Text variant="caption" muted>Keep watching with ads</Text>
          </Pressable>

          <View style={styles.balance}>
            <Ionicons name="logo-usd" size={12} color={colors.gold} />
            <Text variant="small" muted>You have {coinBalance} coins</Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}
