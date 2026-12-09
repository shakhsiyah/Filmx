import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, Image } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SvgXml } from 'react-native-svg';
import { Text } from '@/components/ui/Text';
import { CoinPill } from './CoinPill';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import { useMonetizationSettings } from '@/services/monetizationSettings';
import { useBranding } from '@/services/branding';

type Props = {
  variant?: 'logo' | 'title';
  title?: string;
  showBack?: boolean;
  onBack?: () => void;
  right?: React.ReactNode;
};

// URL-encode the path portion (leaving scheme / host alone) so filenames with
// raw spaces — e.g. "Origin Max - Logo-1.svg" — fetch correctly. RN's native
// image loaders don't auto-encode spaces, and Hermes' `new URL()` throws on
// URIs with raw spaces, so we parse by regex instead of using the URL API.
function encodePath(uri: string): string {
  const m = uri.match(/^([a-z][a-z0-9+.-]*:\/\/[^/?#]+)(\/[^?#]*)?(\?[^#]*)?(#.*)?$/i);
  if (!m) return uri;
  const [, origin, pathname = '', search = '', hash = ''] = m;
  const encodedPath = pathname.split('/').map((seg) => encodeURIComponent(decodeURIComponent(seg))).join('/');
  return origin + encodedPath + search + hash;
}

export function TopBar({ variant = 'logo', title, showBack, onBack, right }: Props) {
  const { colors, resolvedMode } = useTheme();
  const coins = useAppStore((s) => s.user.coins);
  const monet = useMonetizationSettings();
  const branding = useBranding();
  // Pick the logo that matches the ACTIVE theme (so dark pixels on light BG,
  // light pixels on dark BG). Falls back to the other variant if only one is
  // uploaded — a single-upload setup still shows a logo in both themes.
  const rawLogoUri = resolvedMode === 'dark'
    ? branding.inAppLogoDarkUrl ?? branding.inAppLogoUrl
    : branding.inAppLogoUrl ?? branding.inAppLogoDarkUrl;
  const logoUri = useMemo(() => (rawLogoUri ? encodePath(rawLogoUri) : null), [rawLogoUri]);
  const isSvg = !!logoUri && /\.svg(\?|$)/i.test(logoUri);

  // For SVG we fetch the raw XML ourselves (parsing the viewBox for aspect)
  // and hand it to SvgXml — SvgUri's internal fetcher has flaky behaviour on
  // some remote hosts. For raster we only need Image.getSize for the aspect.
  const [aspect, setAspect] = useState<number | null>(null);
  const [svgXml, setSvgXml] = useState<string | null>(null);
  useEffect(() => {
    if (!logoUri) { setAspect(null); setSvgXml(null); return; }
    let cancelled = false;

    if (isSvg) {
      setSvgXml(null);
      fetch(logoUri)
        .then((r) => r.text())
        .then((txt) => {
          if (cancelled) return;
          setSvgXml(txt);
          const vb = txt.match(/viewBox=["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)/i);
          if (vb) { setAspect(parseFloat(vb[1]) / parseFloat(vb[2])); return; }
          const wm = txt.match(/\swidth=["']([\d.]+)/i);
          const hm = txt.match(/\sheight=["']([\d.]+)/i);
          if (wm && hm) setAspect(parseFloat(wm[1]) / parseFloat(hm[1]));
        })
        .catch(() => { if (!cancelled) setSvgXml(null); });
    } else {
      Image.getSize(
        logoUri,
        (w, h) => { if (!cancelled && h > 0) setAspect(w / h); },
        () => { if (!cancelled) setAspect(null); },
      );
    }
    return () => { cancelled = true; };
  }, [logoUri, isSvg]);

  const LOGO_H = 32;
  const LOGO_MAX_W = 160;
  // Default to a wordmark-friendly aspect (4:1) for SVG until the real viewBox
  // is probed, otherwise the SVG would render squashed into a 32×32 square.
  // For raster images we still use a square placeholder because Image.getSize
  // typically resolves within a frame or two.
  const fallbackAspect = isSvg ? 4 : 1;
  const effectiveAspect = aspect ?? fallbackAspect;
  const logoW = Math.min(LOGO_H * effectiveAspect, LOGO_MAX_W);

  return (
    <View style={styles.row}>
      <View style={styles.left}>
        {showBack ? (
          <Pressable hitSlop={10} onPress={onBack ?? (() => router.back())}>
            <Ionicons name="chevron-back" size={24} color={colors.text} />
          </Pressable>
        ) : null}
        {variant === 'logo' ? (
          logoUri ? (
            isSvg ? (
              svgXml ? (
                <SvgXml xml={svgXml} width={logoW} height={LOGO_H} />
              ) : (
                // placeholder while fetch is in flight — keeps layout stable
                <View style={{ width: logoW, height: LOGO_H }} />
              )
            ) : (
              <Image
                source={{ uri: logoUri }}
                style={{ width: logoW, height: LOGO_H }}
                resizeMode="contain"
              />
            )
          ) : (
            <Text variant="h3" style={{ color: colors.brand, letterSpacing: 2, fontWeight: '900' }}>
              {branding.appDisplayName}
            </Text>
          )
        ) : (
          <Text variant="h3">{title}</Text>
        )}
      </View>
      <View style={styles.right}>
        {right ?? (
          <>
            <CoinPill
              coins={coins}
              size="sm"
              lowThreshold={monet?.minEpisodeCost}
              onPress={() => router.push('/coin-store')}
            />
            <Pressable hitSlop={8} onPress={() => router.push('/notifications')}>
              <Ionicons name="notifications-outline" size={22} color={colors.text} />
            </Pressable>
            <Pressable hitSlop={8} onPress={() => router.push('/search')}>
              <Ionicons name="search" size={22} color={colors.text} />
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  right: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
});
