import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import { OTAUpdateState } from '@/hooks/useOTAUpdate';

type Props = {
  update: OTAUpdateState;
};

/**
 * Shows a slim gold banner at the top of the screen when an OTA update has
 * been downloaded and is ready to apply. Tapping "Restart" calls applyUpdate()
 * which reloads the JS bundle (~1 second, same as a cold start).
 * Hidden in all other states.
 */
export function UpdateBanner({ update }: Props) {
  const { colors } = useTheme();

  if (update.status !== 'ready') return null;

  return (
    <View style={[styles.bar, { backgroundColor: colors.gold ?? '#F5B63A' }]}>
      <Text variant="small" style={styles.text}>
        A new update is ready
      </Text>
      <Pressable
        onPress={update.applyUpdate}
        style={({ pressed }) => [styles.btn, pressed && { opacity: 0.75 }]}
      >
        <Text variant="small" style={styles.btnText}>
          Restart
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingVertical: 7,
    paddingHorizontal: spacing.lg,
  },
  text: {
    color: '#000',
    fontWeight: '600',
  },
  btn: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    backgroundColor: 'rgba(0,0,0,0.15)',
    borderRadius: 20,
  },
  btnText: {
    color: '#000',
    fontWeight: '700',
  },
});
