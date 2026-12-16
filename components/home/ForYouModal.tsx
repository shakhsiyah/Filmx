import React, { useMemo } from 'react';
import { Modal, View, StyleSheet, Pressable, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { GoldPlayButton } from '@/components/ui/GoldButtons';
import { useTheme } from '@/theme/ThemeContext';
import { spacing, radius } from '@/theme/spacing';
import type { Drama } from '@/data/types';

/**
 * "Your Next Favourite" interstitial — once-per-day home-screen modal that
 * surfaces a single personalised drama with a Start Watching CTA. Modelled
 * on ReelShort / DramaBox's daily recommendation popover.
 *
 * Pure UI: parent owns visibility + picker logic + the fire-once guard.
 * Dismissing (X or backdrop tap) and tapping Start Watching both call
 * `onClose` after their respective action so the parent can write the
 * "shown today" flag to AsyncStorage in one place.
 *
 * Layout: the Full Screen Poster (9:16) is the top half of the card, with
 * heading + subhead + CTA in a clean footer below. Keeping text off the
 * image means the poster artwork reads cleanly regardless of colour balance.
 */
export function ForYouModal({
  drama,
  visible,
  onClose,
  onStartWatching,
}: {
  drama: Drama | null;
  visible: boolean;
  onClose: () => void;
  onStartWatching: (drama: Drama) => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.75)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xl,
    },
    card: {
      // Matches the DramaBox reference — narrower than default modal width
      // so the poster reads as a focused spotlight, not a full-screen takeover.
      width: '70%',
      maxWidth: 280,
      borderRadius: radius.lg,
      overflow: 'hidden',
      backgroundColor: colors.surface,
    },
    poster: {
      width: '100%',
      aspectRatio: 9 / 16,
      backgroundColor: '#000',
    },
    close: {
      position: 'absolute',
      top: spacing.md,
      right: spacing.md,
      width: 32, height: 32, borderRadius: 16,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center', justifyContent: 'center',
      zIndex: 2,
    },
    footer: {
      padding: spacing.lg,
      gap: spacing.sm,
    },
    heading: { textAlign: 'center' },
    subhead: { textAlign: 'center', opacity: 0.85, marginBottom: spacing.sm },
  }), [colors]);

  if (!drama) return null;
  // `drama.posterUrl` on the mobile mapper resolves to CMS
  // `fullScreenPosterUrl` first — exactly the asset the user asked to show.
  // Falls back to the detail poster and then the backdrop if it isn't set.
  const poster = drama.posterUrl || drama.portraitUrl || drama.backdropUrl;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        {/* stopPropagation via inner Pressable so taps inside the card don't close */}
        <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
          <View>
            <Image source={{ uri: poster }} style={styles.poster} resizeMode="cover" />
            <Pressable onPress={onClose} hitSlop={10} style={styles.close}>
              <Ionicons name="close" size={18} color="#fff" />
            </Pressable>
          </View>
          <View style={styles.footer}>
            <Text variant="h3" style={styles.heading}>Your Next Favourite</Text>
            <Text variant="caption" style={styles.subhead}>
              Perfect picks based on your taste
            </Text>
            <GoldPlayButton label="Start Watching" onPress={() => onStartWatching(drama)} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
