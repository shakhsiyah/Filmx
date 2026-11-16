import React from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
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
import { colors } from '@/theme/colors';
import { spacing } from '@/theme/spacing';
import {
  getAllDramas,
  getBecauseYouWatched,
  getContinueWatching,
  getExclusives,
  getMostWatched,
  getNewReleases,
  getPopular,
  getRecentlyAdded,
  getRecommendedForYou,
  getTopTen,
  getTrending,
  GENRES,
  getByGenre,
} from '@/data';

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const dramas = getAllDramas();
  const featured = dramas[0];
  const trending = getTrending();
  const topTen = getTopTen();
  const continueWatching = getContinueWatching();
  const newReleases = getNewReleases();
  const popular = getPopular();
  const recommended = getRecommendedForYou();
  const exclusives = getExclusives();
  const because = getBecauseYouWatched();
  const recent = getRecentlyAdded();
  const mostWatched = getMostWatched();
  const genreRomance = getByGenre('Romance').slice(0, 10);
  const genreWerewolf = getByGenre('Werewolf').slice(0, 10);

  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>
        <HeroBanner drama={featured} />

        {/* Genre quick chips just under the hero */}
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

        {/* Top 10 — custom layout with giant numbers */}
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
        <CarouselSection title="Recommended For You" dramas={recommended} variant="posterLarge" />
        <CarouselSection title="Filmx Originals" subtitle="Exclusive only on Filmx" dramas={exclusives} variant="posterLarge" />
        <CarouselSection
          title={`Because you watched "${because.seed.title}"`}
          dramas={because.items}
          variant="poster"
        />
        <CarouselSection title="Recently Added" dramas={recent} variant="poster" />
        <CarouselSection title="Most Watched" dramas={mostWatched} variant="poster" />
        <CarouselSection title="Romance" dramas={genreRomance} variant="poster" onSeeAll={() => router.push({ pathname: '/search', params: { q: 'Romance' } })} />
        <CarouselSection title="Werewolf" dramas={genreWerewolf} variant="poster" onSeeAll={() => router.push({ pathname: '/search', params: { q: 'Werewolf' } })} />
      </ScrollView>

      <View style={[styles.absoluteTopBar, { paddingTop: insets.top }]} pointerEvents="box-none">
        <TopBar />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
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
