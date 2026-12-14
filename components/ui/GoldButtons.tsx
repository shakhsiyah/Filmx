import React from 'react';
import { View, Pressable, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';

// Premium brushed champagne gold palette. Border tones go light-to-dark along
// the stroke so the edge reads as polished metal catching light — not a flat
// line. No external glows — every gradient / shine is clipped inside the
// button body so the surrounding black stays pure.
export const GOLD = {
  // Metallic border stops (refined, lower brightness than neon)
  highlight: '#FFF1D0',
  champagne: '#E8C78A',
  mid: '#C9A05C',
  dark: '#967039',
  // Play Now fill gradient
  playTop: '#F2D49B',
  playMid: '#E8BE76',
  playBottom: '#D9A34D',
  // Chrome
  darkBg: '#0D0D0F',     // near-black interior for circle + chip buttons
  whiteIcon: '#F5F5F5',
  blackText: '#080808',
} as const;

// Four-stop border gradient — brightness varies along the stroke.
const BORDER_STOPS = [GOLD.highlight, GOLD.champagne, GOLD.mid, GOLD.dark] as const;
const BORDER_WIDTH = 1;

// ─────────────────────────────────────────────────────────────────────────────
// GoldPlayButton — primary CTA pill.
// Fill: top → mid → bottom gold gradient. 1px metallic border. Subtle top
// specular highlight capped at 20% opacity. Black text + icon.
// ─────────────────────────────────────────────────────────────────────────────
type GoldPlayButtonProps = {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  height?: number;
  style?: StyleProp<ViewStyle>;
};

export function GoldPlayButton({
  label,
  icon = 'play',
  onPress,
  height = 54,
  style,
}: GoldPlayButtonProps) {
  const radius = height / 2;
  const innerRadius = radius - BORDER_WIDTH;
  return (
    <LinearGradient
      colors={BORDER_STOPS}
      start={{ x: 0.5, y: 0 }}
      end={{ x: 0.5, y: 1 }}
      style={[{ borderRadius: radius, padding: BORDER_WIDTH }, style]}
    >
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [{ borderRadius: innerRadius, opacity: pressed ? 0.92 : 1 }]}
      >
        <LinearGradient
          colors={[GOLD.playTop, GOLD.playMid, GOLD.playBottom]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={{
            height: height - BORDER_WIDTH * 2,
            borderRadius: innerRadius,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            paddingHorizontal: 32,
            overflow: 'hidden',
          }}
        >
          {/* Top specular highlight — capped at 20% opacity, fades to
              transparent by mid-height so the lower half stays saturated. */}
          <LinearGradient
            colors={['rgba(255,241,208,0.20)', 'transparent']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 0.55 }}
            style={StyleSheet.absoluteFillObject}
            pointerEvents="none"
          />
          <Ionicons name={icon} size={20} color={GOLD.blackText} />
          <Text style={{ color: GOLD.blackText, fontWeight: '800', fontSize: 16 }}>{label}</Text>
        </LinearGradient>
      </Pressable>
    </LinearGradient>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// GoldCircleButton — round outline button.
// Interior: solid near-black. 1px metallic border. Faint bottom specular
// inside the ring (≤20% opacity). No outer glow.
// ─────────────────────────────────────────────────────────────────────────────
type GoldCircleButtonProps = {
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  size?: number;
  iconSize?: number;
  iconColor?: string;
  accessibilityLabel?: string;
};

export function GoldCircleButton({
  icon,
  onPress,
  size = 50,
  iconSize = 22,
  iconColor = GOLD.whiteIcon,
  accessibilityLabel,
}: GoldCircleButtonProps) {
  const inner = size - BORDER_WIDTH * 2;
  const innerRadius = inner / 2;
  return (
    <LinearGradient
      colors={BORDER_STOPS}
      start={{ x: 0.3, y: 0 }}
      end={{ x: 0.7, y: 1 }}
      style={{ width: size, height: size, borderRadius: size / 2, padding: BORDER_WIDTH }}
    >
      <Pressable
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [
          {
            width: inner,
            height: inner,
            borderRadius: innerRadius,
            backgroundColor: GOLD.darkBg,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.85 : 1,
            overflow: 'hidden',
          },
        ]}
      >
        <LinearGradient
          colors={['transparent', 'rgba(255,241,208,0.10)']}
          start={{ x: 0.5, y: 0.5 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFillObject}
          pointerEvents="none"
        />
        <Ionicons name={icon} size={iconSize} color={iconColor} />
      </Pressable>
    </LinearGradient>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// GoldTabs — horizontal tab bar with a thin metallic underline on the active
// tab (dark → mid → highlight → mid → dark). No text shadow, no outer glow.
// ─────────────────────────────────────────────────────────────────────────────
type GoldTabsProps<T extends string> = {
  tabs: { key: T; label: string }[];
  activeKey: T;
  onChange: (key: T) => void;
  fontSize?: number;
};

export function GoldTabs<T extends string>({
  tabs,
  activeKey,
  onChange,
  fontSize = 13,
}: GoldTabsProps<T>) {
  return (
    <View
      style={{
        flexDirection: 'row',
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(255,255,255,0.08)',
      }}
    >
      {tabs.map((t) => {
        const isActive = activeKey === t.key;
        return (
          <Pressable
            key={t.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            onPress={() => onChange(t.key)}
            style={{ flex: 1, paddingVertical: 14, alignItems: 'center' }}
          >
            <View style={{ alignItems: 'center' }}>
              <Text
                style={{
                  color: isActive ? GOLD.champagne : 'rgba(255,255,255,0.45)',
                  fontWeight: isActive ? '800' : '500',
                  fontSize,
                }}
              >
                {t.label}
              </Text>
              {isActive ? (
                <LinearGradient
                  colors={[GOLD.dark, GOLD.mid, GOLD.highlight, GOLD.mid, GOLD.dark]}
                  start={{ x: 0, y: 0.5 }}
                  end={{ x: 1, y: 0.5 }}
                  style={{ marginTop: 8, alignSelf: 'stretch', height: 2, borderRadius: 1 }}
                />
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// GoldChip — pill with metallic border, near-black fill, champagne icon +
// white label. One faint bottom shine clipped inside. No outer glow.
// ─────────────────────────────────────────────────────────────────────────────
type GoldChipProps = {
  label: string;
  renderIcon?: (color: string, size: number) => React.ReactNode;
  onPress?: () => void;
  height?: number;
};

export function GoldChip({ label, renderIcon, onPress, height = 38 }: GoldChipProps) {
  const radius = height / 2;
  const innerRadius = radius - BORDER_WIDTH;
  const innerStyle = {
    height: height - BORDER_WIDTH * 2,
    borderRadius: innerRadius,
    backgroundColor: GOLD.darkBg,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    paddingHorizontal: 16,
    gap: 7,
    overflow: 'hidden' as const,
  };
  const content = (
    <>
      <LinearGradient
        colors={['rgba(0,0,0,0)', 'rgba(255,241,208,0.10)']}
        start={{ x: 0.5, y: 0.5 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />
      {renderIcon ? renderIcon(GOLD.champagne, 15) : null}
      <Text style={{ color: GOLD.whiteIcon, fontWeight: '600', fontSize: 13 }}>{label}</Text>
    </>
  );
  return (
    <LinearGradient
      colors={BORDER_STOPS}
      start={{ x: 0.2, y: 0 }}
      end={{ x: 0.8, y: 1 }}
      style={{ borderRadius: radius, padding: BORDER_WIDTH }}
    >
      {onPress ? (
        <Pressable onPress={onPress} style={innerStyle}>{content}</Pressable>
      ) : (
        <View style={innerStyle}>{content}</View>
      )}
    </LinearGradient>
  );
}
