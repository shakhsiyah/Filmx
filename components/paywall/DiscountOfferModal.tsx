import React, { useEffect, useMemo, useState } from 'react';
import { Modal, View, StyleSheet, Pressable } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { GOLD } from '@/components/ui/GoldButtons';
import { useTheme } from '@/theme/ThemeContext';
import { spacing, radius } from '@/theme/spacing';

/**
 * Limited-time discount paywall — a Filmx-brand take on the DramaBox /
 * ReelShort "congratulations, here's a coupon" modal. The visual language is
 * intentionally the same (gold ticket, big strikethrough, ticking countdown,
 * one dominant CTA) because that pattern converts; the specifics are our own:
 *
 *   - Brushed champagne palette (GOLD.* from GoldButtons) rather than the
 *     saturated yellow DramaBox uses, so it feels native inside Filmx.
 *   - Horizontal ticket with notched edges (via borderDashed accents) instead
 *     of DramaBox's radial sunburst, which is loud and competes with the
 *     Origin Max cinematic aesthetic.
 *   - Countdown drives urgency but the modal still dismisses cleanly without
 *     a dark-pattern "are you sure?" step.
 *
 * Trigger today is manual (Profile → tap → setVisible(true)); RevenueCat
 * integration will later gate this on an actual eligible SKU + server-signed
 * discount token so the price lines are real, not cosmetic.
 */

type Props = {
  visible: boolean;
  onClose: () => void;
  onSubscribe: () => void;
  /** Minutes the discount is "valid" for — drives the countdown. Default 60. */
  countdownMinutes?: number;
  /** Full price shown with a strikethrough. Already formatted with currency symbol. */
  fullPrice?: string;
  /** Discounted price, prominent. Already formatted with currency symbol. */
  discountedPrice?: string;
  /** Discount amount shown on the ticket, e.g. "£3.00 OFF". */
  discountLabel?: string;
  /** Line above the discount, e.g. "Weekly · first week". */
  caption?: string;
  /** Disables the CTA while a purchase is in progress. */
  busy?: boolean;
};

export function DiscountOfferModal({
  visible,
  onClose,
  onSubscribe,
  countdownMinutes = 60,
  fullPrice = '£12.99',
  discountedPrice = '£9.99',
  discountLabel = '£3.00 OFF',
  caption = 'Weekly · first 3 weeks',
  busy = false,
}: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // Local countdown. Resets to full duration every time the modal opens so a
  // user who dismisses and reopens doesn't see a stale timer. Non-persistent
  // by design — RevenueCat will later own the authoritative expiry.
  const totalSec = Math.max(1, Math.floor(countdownMinutes * 60));
  const [secondsLeft, setSecondsLeft] = useState(totalSec);
  useEffect(() => {
    if (!visible) return;
    setSecondsLeft(totalSec);
    const id = setInterval(() => {
      setSecondsLeft((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [visible, totalSec]);

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
          {/* Decorative "limited offer" sparkle header */}
          <View style={styles.headerRow}>
            <Ionicons name="sparkles" size={14} color={GOLD.champagne} />
            <Text variant="caption" style={styles.eyebrow}>LIMITED TIME</Text>
            <Ionicons name="sparkles" size={14} color={GOLD.champagne} />
          </View>
          <Text variant="h2" style={styles.heading}>A Reward For You</Text>

          {/* Ticket */}
          <View style={styles.ticketWrap}>
            <LinearGradient
              colors={[GOLD.highlight, GOLD.playTop, GOLD.playMid, GOLD.dark]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.ticket}
            >
              {/* numberOfLines={1} + adjustsFontSizeToFit keeps the caption
                  on a single line on narrow cards without manual breakpoints. */}
              <Text
                variant="caption"
                numberOfLines={1}
                adjustsFontSizeToFit
                style={styles.ticketCaption}
              >
                {caption}
              </Text>
              {/* Explicit lineHeight — heavy weight + large size renders
                  glyphs taller than RN's default line box, which was
                  clipping the top of "£3.00 OFF" on some devices. */}
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={styles.discount}
              >
                {discountLabel}
              </Text>
              {/* Perforation line */}
              <View style={styles.perforation} />
              <View style={styles.priceRow}>
                <Text style={styles.priceNew}>{discountedPrice}</Text>
                <Text style={styles.priceOld}>{fullPrice}</Text>
              </View>
              {/* Notches to cheat a coupon shape — tiny circles pinned to the
                  ticket's vertical midpoint. */}
              <View style={[styles.notch, { left: -8 }]} />
              <View style={[styles.notch, { right: -8 }]} />
            </LinearGradient>
          </View>

          {/* Countdown */}
          <View style={styles.countdownRow}>
            <Text variant="caption" style={styles.countdownLabel}>Expires in</Text>
            <View style={styles.timePill}><Text style={styles.timeDigit}>{mm}</Text></View>
            <Text style={styles.timeColon}>:</Text>
            <View style={styles.timePill}><Text style={styles.timeDigit}>{ss}</Text></View>
          </View>

          {/* Primary CTA */}
          <Pressable
            onPress={busy ? undefined : onSubscribe}
            disabled={busy}
            style={({ pressed }) => [styles.cta, (pressed || busy) && { opacity: 0.7 }]}
          >
            <LinearGradient
              colors={[GOLD.playTop, GOLD.playMid, GOLD.playBottom]}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={styles.ctaFill}
            >
              <Text style={styles.ctaText}>Claim Offer</Text>
            </LinearGradient>
          </Pressable>
          <Text variant="small" style={styles.fine}>Auto-renew · Cancel anytime</Text>

          {/* Close */}
          <Pressable onPress={onClose} hitSlop={10} style={styles.close}>
            <Ionicons name="close" size={18} color="rgba(255,255,255,0.8)" />
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.8)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xl,
    },
    card: {
      width: '85%',
      maxWidth: 360,
      backgroundColor: '#13131A',
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: 'rgba(232,199,138,0.25)',
      padding: spacing.xl,
      alignItems: 'center',
    },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    eyebrow: {
      color: GOLD.champagne,
      letterSpacing: 2,
      fontWeight: '700',
    },
    heading: {
      color: colors.text,
      marginTop: spacing.xs,
      marginBottom: spacing.lg,
      textAlign: 'center',
    },
    ticketWrap: {
      width: '100%',
      marginBottom: spacing.lg,
    },
    ticket: {
      borderRadius: radius.md,
      paddingVertical: spacing.lg,
      paddingHorizontal: spacing.xl,
      alignItems: 'center',
      position: 'relative',
      overflow: 'visible',
    },
    ticketCaption: {
      color: 'rgba(8,8,8,0.7)',
      fontWeight: '600',
      textAlign: 'center',
    },
    discount: {
      color: GOLD.blackText,
      // Dropped from 34 → 30 so the "£3.00 OFF" always fits on one line
      // inside the ticket width without adjustsFontSizeToFit shrinking it.
      fontSize: 30,
      // Explicit line height — RN's default line box for weight 900 can be
      // smaller than the rendered glyph bounds, which was causing the top
      // of the text to clip against the ticket's top padding.
      lineHeight: 38,
      fontWeight: '900',
      letterSpacing: 0.5,
      marginTop: spacing.xs,
      marginBottom: spacing.md,
      textAlign: 'center',
      includeFontPadding: false,
    },
    perforation: {
      width: '100%',
      borderStyle: 'dashed',
      borderBottomWidth: 1,
      borderColor: 'rgba(8,8,8,0.35)',
      marginBottom: spacing.md,
    },
    priceRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: spacing.sm,
    },
    priceNew: {
      color: GOLD.blackText,
      fontSize: 20,
      fontWeight: '800',
    },
    priceOld: {
      color: 'rgba(8,8,8,0.55)',
      fontSize: 14,
      textDecorationLine: 'line-through',
    },
    notch: {
      position: 'absolute',
      top: '50%',
      marginTop: -8,
      width: 16, height: 16,
      borderRadius: 8,
      backgroundColor: '#13131A',
    },
    countdownRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: spacing.lg,
    },
    countdownLabel: { color: colors.textMuted, marginRight: 4 },
    timePill: {
      backgroundColor: 'rgba(232,199,138,0.15)',
      borderWidth: 1,
      borderColor: 'rgba(232,199,138,0.4)',
      borderRadius: 6,
      paddingVertical: 4,
      paddingHorizontal: 8,
      minWidth: 36,
      alignItems: 'center',
    },
    timeDigit: {
      color: GOLD.highlight,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    timeColon: { color: GOLD.highlight, fontWeight: '700' },
    cta: { width: '100%', borderRadius: 999, overflow: 'hidden' },
    ctaFill: {
      paddingVertical: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ctaText: {
      color: GOLD.blackText,
      fontSize: 16,
      fontWeight: '800',
      letterSpacing: 0.3,
    },
    fine: {
      color: colors.textMuted,
      marginTop: spacing.sm,
    },
    close: {
      position: 'absolute',
      top: spacing.md,
      right: spacing.md,
      width: 28, height: 28, borderRadius: 14,
      backgroundColor: 'rgba(255,255,255,0.12)',
      alignItems: 'center', justifyContent: 'center',
    },
  });
