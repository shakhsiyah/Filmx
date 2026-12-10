import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  Easing,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { ClipPath, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { BLADES, EMBLEM_BOX, GRADIENTS, LETTERS, LOGO_VIEWBOX, RING_PATH, WORD_BOX } from './logoData';

/**
 * Animated Origin Max logo for the splash screen.
 *
 * Timeline (ms):
 *   0–900     ring spins in (-140° → 0°, 72% → 100%), its 8 blades fading in one by one
 *   750–1350  wordmark rises; letters fade in left to right
 *   900–1300  glint on the ring
 *   1300–2100 light sweep across the ring, then the wordmark
 *
 * Everything runs off one clock (`t`, 0 → SPLASH_LOGO_DURATION) on the UI
 * thread. With Reduce Motion on, the logo simply fades in.
 */
export const SPLASH_LOGO_DURATION = 2100;
export const SPLASH_LOGO_DURATION_REDUCED = 500;

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedRect = Animated.createAnimatedComponent(Rect);
const AnimatedEllipse = Animated.createAnimatedComponent(Ellipse);

function fadeAt(t: number, start: number, duration: number) {
  'worklet';
  return interpolate(t, [start, start + duration], [0, 1], Extrapolation.CLAMP);
}

function easeOutQuart(p: number) {
  'worklet';
  return 1 - Math.pow(1 - p, 4);
}

function gradientDefs() {
  return Object.entries(GRADIENTS).map(([id, g]) => (
    <LinearGradient key={id} id={id} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} gradientUnits="userSpaceOnUse">
      {g.stops.map(([offset, color], i) => (
        <Stop key={i} offset={offset} stopColor={color} />
      ))}
    </LinearGradient>
  ));
}

function ShineGradient({ id }: { id: string }) {
  return (
    <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
      <Stop offset={0} stopColor="#fff" stopOpacity={0} />
      <Stop offset={0.5} stopColor="#fff" stopOpacity={0.7} />
      <Stop offset={1} stopColor="#fff" stopOpacity={0} />
    </LinearGradient>
  );
}

function FadingPath({ t, start, duration, d, fill }: { t: SharedValue<number>; start: number; duration: number; d: string; fill: string }) {
  const props = useAnimatedProps(() => ({ opacity: fadeAt(t.value, start, duration) }));
  return <AnimatedPath animatedProps={props} d={d} fill={fill} />;
}

type Props = {
  /** Width of the whole logo in px. */
  width: number;
  reducedMotion?: boolean;
};

export function AnimatedSplashLogo({ width, reducedMotion = false }: Props) {
  const t = useSharedValue(0);
  const fadeIn = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) {
      t.value = SPLASH_LOGO_DURATION; // final frame
      fadeIn.value = withTiming(1, { duration: SPLASH_LOGO_DURATION_REDUCED });
    } else {
      fadeIn.value = 1;
      t.value = withTiming(SPLASH_LOGO_DURATION, { duration: SPLASH_LOGO_DURATION, easing: Easing.linear });
    }
  }, [reducedMotion, t, fadeIn]);

  const scale = width / LOGO_VIEWBOX.width;
  const height = LOGO_VIEWBOX.height * scale;
  const emblemSize = EMBLEM_BOX.size * scale;

  const rootStyle = useAnimatedStyle(() => ({ opacity: fadeIn.value }));

  const emblemStyle = useAnimatedStyle(() => {
    const p = easeOutQuart(interpolate(t.value, [0, 900], [0, 1], Extrapolation.CLAMP));
    return {
      opacity: fadeAt(t.value, 0, 200),
      transform: [{ rotate: `${-140 * (1 - p)}deg` }, { scale: 0.72 + 0.28 * p }],
    };
  });

  const wordStyle = useAnimatedStyle(() => {
    const p = easeOutQuart(interpolate(t.value, [750, 1350], [0, 1], Extrapolation.CLAMP));
    return { transform: [{ translateY: 14 * (1 - p) }] };
  });

  const glintProps = useAnimatedProps(() => ({ opacity: fadeAt(t.value, 900, 400) }));
  // Sweeps run left to right across the ring (logo x ≈ 136–316) and the
  // wordmark (x ≈ 0–452); hidden before and after.
  const emblemShineProps = useAnimatedProps(() => ({
    x: interpolate(t.value, [1300, 2000], [60, 400], Extrapolation.CLAMP),
    opacity: t.value > 1300 && t.value < 2000 ? 1 : 0,
  }));
  const wordShineProps = useAnimatedProps(() => ({
    x: interpolate(t.value, [1400, 2100], [-70, 470], Extrapolation.CLAMP),
    opacity: t.value > 1400 && t.value < 2100 ? 1 : 0,
  }));

  return (
    <Animated.View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Origin Max"
      style={[{ width, height }, rootStyle]}
    >
      {/* Ring */}
      <Animated.View
        style={[
          { position: 'absolute', left: EMBLEM_BOX.x * scale, top: EMBLEM_BOX.y * scale, width: emblemSize, height: emblemSize },
          emblemStyle,
        ]}
      >
        <Svg
          width={emblemSize}
          height={emblemSize}
          viewBox={`${EMBLEM_BOX.x} ${EMBLEM_BOX.y} ${EMBLEM_BOX.size} ${EMBLEM_BOX.size}`}
        >
          <Defs>
            {gradientDefs()}
            <ClipPath id="ringClip">
              <Path d={RING_PATH} />
            </ClipPath>
            <RadialGradient id="glint" cx={262} cy={40} r={70} gradientUnits="userSpaceOnUse">
              <Stop offset={0} stopColor="#fff" stopOpacity={0.55} />
              <Stop offset={1} stopColor="#fff" stopOpacity={0} />
            </RadialGradient>
            <ShineGradient id="shineE" />
          </Defs>
          <G clipPath="url(#ringClip)">
            {BLADES.map(([grad, d], i) => (
              <FadingPath key={i} t={t} start={80 + i * 70} duration={320} d={d} fill={`url(#${grad})`} />
            ))}
            <AnimatedEllipse animatedProps={glintProps} cx={262} cy={40} rx={80} ry={60} fill="url(#glint)" />
            <AnimatedRect animatedProps={emblemShineProps} y={-20} width={70} height={230} fill="url(#shineE)" transform="skewX(-18)" />
          </G>
        </Svg>
      </Animated.View>

      {/* Wordmark */}
      <Animated.View
        style={[
          { position: 'absolute', left: 0, top: WORD_BOX.y * scale, width, height: WORD_BOX.height * scale },
          wordStyle,
        ]}
      >
        <Svg width={width} height={WORD_BOX.height * scale} viewBox={`0 ${WORD_BOX.y} ${LOGO_VIEWBOX.width} ${WORD_BOX.height}`}>
          <Defs>
            {gradientDefs()}
            <ClipPath id="wordClip">
              {LETTERS.map(([, d], i) => (
                <Path key={i} d={d} />
              ))}
            </ClipPath>
            <ShineGradient id="shineW" />
          </Defs>
          {LETTERS.map(([grad, d], i) => (
            <FadingPath key={i} t={t} start={750 + i * 45} duration={300} d={d} fill={`url(#${grad})`} />
          ))}
          <G clipPath="url(#wordClip)">
            <AnimatedRect animatedProps={wordShineProps} y={WORD_BOX.y} width={60} height={WORD_BOX.height} fill="url(#shineW)" />
          </G>
        </Svg>
      </Animated.View>
    </Animated.View>
  );
}

/** Soft charcoal glow behind the logo, matching the native splash's black. */
export function SplashBackdrop() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="splashBg" cx="50%" cy="45%" rx="70%" ry="55%">
            <Stop offset={0} stopColor="#232327" />
            <Stop offset={0.55} stopColor="#0B0B0D" />
            <Stop offset={1} stopColor="#000000" />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill="url(#splashBg)" />
      </Svg>
    </View>
  );
}
