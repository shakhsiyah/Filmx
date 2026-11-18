import React, { useEffect, useState } from 'react';
import { View, ScrollView, StyleSheet, ActivityIndicator, Pressable } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { TopBar } from '@/components/drama/TopBar';
import { HeroBanner } from '@/components/drama/HeroBanner';
import { CarouselSection } from '@/components/drama/CarouselSection';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Top10Card } from '@/components/drama/Top10Card';
import { Carousel } from '@/components/drama/Carousel';
import { ContinueWatchingCard } from '@/components/drama/ContinueWatchingCard';
import { Chip } from '@/components/ui/Chip';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { colors } from '@/theme/colors';
import { spacing } from '@/theme/spacing';
import { GENRES, getContinueWatching } from '@/data';
import type { Drama, Genre } from '@/data/types';
import * as content from '@/services/content';
import { shouldUseMockContent, env } from '@/lib/env';

export default function HomeScreen() {
  console.log('[home] render start');
  const insets = useSafeAreaInsets();
  const [dramas, setDramas] = useState<Drama[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    console.log('[home] effect: fetching dramas');
    let cancelled = false;
    (async () => {
      try {
        const all = await content.listDramas({ limit: 100 });
        console.log('[home] listDramas resolved, count=', all?.length ?? 0);
        if (!cancelled) setDramas(all);
      } catch (e) {
        console.error('[home] listDramas failed', e);
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e));
          setDramas([]);
        }
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Loading: haven't fetched yet.
  if (dramas === null) {
    return (
      <View style={[styles.container, styles.center]}>
        <StatusBar style="light" />
        <ActivityIndicator color={colors.brand} size="large" />
      </View>
    );
  }

  // Error / empty: show a helpful state so the user knows what to configure.
  if (dramas.length === 0) {
    return (
      <View style={[styles.container, styles.center, { padding: spacing.xl }]}>
        <StatusBar style="light" />
        <Text variant="h3" align="center">No dramas to show</Text>
        <Text variant="body" muted align="center" style={{ marginTop: spacing.md }}>
          {shouldUseMockContent()
            ? `Content mock mode is on — set EXPO_PUBLIC_PAYLOAD_URL in .env and set EXPO_PUBLIC_USE_MOCK_DATA=false.`
            : error
              ? `Couldn't reach Payload at ${env.payloadBaseUrl ?? '<unset>'}.\n\n${error}`
              : `Payload at ${env.payloadBaseUrl ?? '<unset>'} returned 0 published dramas. Run \`pnpm seed\` in Filmx-cms, or check the admin panel that at least one drama has status=published.`}
        </Text>
        <Button
          title="Retry"
          variant="outline"
          onPress={() => { setDramas(null); setError(null); }}
          style={{ marginTop: spacing.lg }}
        />
      </View>
    );
  }

  // Derive carousels from the fetched list. Once the CMS has lots of dramas
  // this becomes wasteful and we switch to per-section queries driven by
  // homepage-sections. For now this keeps the layout stable.
  const featured = dramas[0];
  const trending = dramas.filter((d) => d.trending).length > 0 ? dramas.filter((d) => d.trending) : dramas.slice(0, 8);
  const topTen = dramas.slice(0, Math.min(10, dramas.length));
  const continueWatching = getContinueWatching(); // still mock — user data not wired yet
  const newReleases = [...dramas].sort((a, b) => b.releasedAt.localeCompare(a.releasedAt)).slice(0, 12);
  const popular = dramas.slice(0, 12);
  const exclusives = dramas.filter((d) => d.isExclusive);
  const genreOf = (g: Genre) => dramas.filter((d) => d.genres.includes(g)).slice(0, 10);
  const genreRomance = genreOf('Romance');
  const genreWerewolf = genreOf('Werewolf');

  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>
        <HeroBanner drama={featured} />

        <View style={styles.chipsRow}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
            {['All', ...GENRES.slice(0, 6)].map((g, i) => (
              <Chip
                key={g}
                label={g}
                active={i === 0}
                onPress={() => (i === 0 ? null : router.push({ pathname: '/search', params: { q: g } }))}
              />
            ))}
          </ScrollView>
        </View>

        {continueWatching.length > 0 && (
          <View style={{ marginBottom: spacing.xxl }}>
            <SectionHeader title="Continue Watching" />
            <Carousel
              data={continueWatching}
              keyExtractor={(c) => `${c.dramaId}-${c.episodeId}`}
              renderItem={(c) => (
                <ContinueWatchingCard drama={c.drama} episode={c.episode} progress={c.progress} />
              )}
            />
          </View>
        )}

        <CarouselSection title="Trending Now" dramas={trending} variant="poster" />

        <View style={{ marginBottom: spacing.xxl }}>
          <SectionHeader title="Top 10 Today" subtitle="Updated hourly" />
          <Carousel
            data={topTen}
            keyExtractor={(d) => d.id}
            renderItem={(d, i) => <Top10Card drama={d} rank={i + 1} />}
            horizontalPadding={24}
          />
        </View>

        <CarouselSection title="New Releases" dramas={newReleases} variant="poster" />
        <CarouselSection title="Popular Short Dramas" dramas={popular} variant="poster" />
        {exclusives.length > 0 && (
          <CarouselSection title="Filmx Originals" subtitle="Exclusive only on Filmx" dramas={exclusives} variant="posterLarge" />
        )}
        {genreRomance.length > 0 && (
          <CarouselSection title="Romance" dramas={genreRomance} variant="poster" onSeeAll={() => router.push({ pathname: '/search', params: { q: 'Romance' } })} />
        )}
        {genreWerewolf.length > 0 && (
          <CarouselSection title="Werewolf" dramas={genreWerewolf} variant="poster" onSeeAll={() => router.push({ pathname: '/search', params: { q: 'Werewolf' } })} />
        )}
      </ScrollView>

      <View style={[styles.absoluteTopBar, { paddingTop: insets.top }]} pointerEvents="box-none">
        <TopBar />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  absoluteTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  chipsRow: {
    paddingVertical: spacing.md,
    marginTop: -spacing.md,
    marginBottom: spacing.md,
  },
});
