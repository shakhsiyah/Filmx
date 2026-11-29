import React from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Text } from '@/components/ui/Text';

type Props = {
  /** 0..1. Values outside this range are clamped. */
  ratio: number;
  size?: number;
  stroke?: number;
  color: string;
  trackColor: string;
};

/**
 * Small circular progress ring used in the episode list while a download
 * is in flight. Replaces the generic ActivityIndicator so users see
 * concrete progress instead of a spinner that could mean anything.
 */
export function DownloadProgressRing({ ratio, size = 22, stroke = 2.5, color, trackColor }: Props) {
  const safe = Math.max(0, Math.min(1, ratio || 0));
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const offset = circumference * (1 - safe);
  const pct = Math.round(safe * 100);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={trackColor}
          strokeWidth={stroke}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <Text style={{ fontSize: 8, fontWeight: '700', color }}>{pct}</Text>
    </View>
  );
}
