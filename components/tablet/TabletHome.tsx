import React, { useMemo } from 'react';
import { View, ScrollView, Pressable, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { GENRES } from '@/data';
import type { Genre } from '@/data/types';
import { useAppStore } from '@/store/useAppStore';
import { tablet } from './tokens';
import {
  useTabletFrame,
  useTabletDramas,
  useContinueItems,
  TabletHero,
  SectionTitle,
  PosterRow,
  TopTenRow,
  ContinueRow,
} from './TabletParts';


/**
 * Tablet Home. Landscape: hero beside a Continue Watching panel, 7 posters
 * per row. Portrait: full-width hero, Continue Watching as wide cards,
 * 5 posters per row.
 */
export function TabletHome() {
  const { colors } = useTheme();
  const { isLandscape, topInset, contentWidth } = useTabletFrame();
  const { dramas, loading, error, reload } = useTabletDramas();
  const continueItems = useContinueItems(dramas);
  const user = useAppStore((s) => s.user);

  const sections = useMemo(() => {
    // Hero + Trending show ONLY dramas explicitly marked Featured in the
    // admin — no fallback to arbitrary dramas, so staff always control what
    // appears here. Both sections are hidden entirely when the lists are empty.
    const featured = dramas.filter((d) => d.trending);
    const genreOf = (g: Genre) => dramas.filter((d) => d.genres.includes(g)).slice(0, 14);
    return {
      hero: featured,
      trending: featured,
      topTen: dramas.slice(0, Math.min(10, dramas.length)),
      newReleases: [...dramas].sort((a, b) => b.releasedAt.localeCompare(a.releasedAt)).slice(0, 14),
      popular: dramas.slice(0, 14),
      exclusives: dramas.filter((d) => d.isExclusive),
      romance: genreOf('Romance'),
      werewolf: genreOf('Werewolf'),
    };
  }, [dramas]);

  const columns = isLandscape ? tablet.homeColumns.landscape : tablet.homeColumns.portrait;

  if (loading && dramas.length === 0) {
    return <View style={{ flex: 1, backgroundColor: colors.bg }}><StatusBar style="light" /></View>;
  }
  if (dramas.length === 0) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: spacing.xl }}>
        <Text variant="h3" align="center">No dramas to show</Text>
        {error ? <Text variant="body" muted align="center" style={{ marginTop: spacing.md }}>{error}</Text> : null}
        <Button title="Retry" variant="outline" onPress={reload} style={{ marginTop: spacing.lg }} />
      </View>
    );
  }

  // Hero container is a strict 3:4 portrait box so the CMS cover artwork
  // (also 3:4) fills it without any cropping — the single `portraitUrl`
  // upload works for phone + tablet portrait + tablet landscape. Height is
  // capped so the hero doesn't monopolise the first viewport on iPad.
  // Sized ~35 % larger than the previous banner so the cover reads boldly.
  const heroHeight = Math.min(756, Math.round(contentWidth * 0.78));
  const heroWidth = Math.round(heroHeight * (3 / 4));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style="light" />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: topInset + spacing.xl, paddingHorizontal: tablet.pagePadding, paddingBottom: spacing.massive }}
      >
        {isLandscape ? (
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }} />
            <Pressable
              accessibilityLabel="Search"
              onPress={() => router.push('/search')}
              style={[styles.circleBtn, { backgroundColor: colors.surface }]}
            >
              <Ionicons name="search" size={20} color={colors.text} />
            </Pressable>
            <Pressable
              accessibilityLabel="Notifications"
              onPress={() => router.push('/notifications')}
              style={[styles.circleBtn, { backgroundColor: colors.surface }]}
            >
              <Ionicons name="notifications-outline" size={20} color={colors.text} />
            </Pressable>
            <Pressable
              accessibilityLabel="Profile"
              onPress={() => router.navigate('/(tabs)/profile' as any)}
              style={[styles.circleBtn, { backgroundColor: colors.surfaceHover, borderWidth: 2, borderColor: colors.brand }]}
            >
              <Text variant="bodyBold">{(user.name || 'U').slice(0, 1).toUpperCase()}</Text>
            </Pressable>
          </View>
        ) : null}

        {sections.hero.length > 0 ? (
          isLandscape ? (
            <View style={{ flexDirection: 'row', gap: spacing.xl, marginBottom: spacing.xl }}>
              <View style={{ width: heroWidth }}>
                <TabletHero dramas={sections.hero} height={heroHeight} />
              </View>
              <View style={[styles.continuePanel, { backgroundColor: colors.surface, height: heroHeight, flex: 1 }]}>
                <SectionTitle title="Continue" onSeeAll={() => router.navigate('/(tabs)/mylist' as any)} />
                {continueItems.length === 0 ? (
                  <Text variant="caption" muted>Episodes you start will show up here.</Text>
                ) : (
                  <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: spacing.md }}>
                    {continueItems.map((c) => <ContinueRow key={c.episodeId} item={c} />)}
                  </ScrollView>
                )}
              </View>
            </View>
          ) : (
            /* Portrait: 3:4 hero centred horizontally against the dark bg. */
            <View style={{ marginBottom: spacing.xl, alignItems: 'center' }}>
              <View style={{ width: heroWidth }}>
                <TabletHero dramas={sections.hero} height={heroHeight} />
              </View>
            </View>
          )
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -tablet.pagePadding, marginBottom: spacing.xl }}
          contentContainerStyle={{ paddingHorizontal: tablet.pagePadding }}
        >
          {['All', ...GENRES.slice(0, 8)].map((g, i) => (
            <Chip
              key={g}
              label={g}
              active={i === 0}
              onPress={() => (i === 0 ? null : router.push({ pathname: '/search', params: { q: g } }))}
            />
          ))}
        </ScrollView>

        {!isLandscape && continueItems.length > 0 ? (
          <View style={styles.section}>
            <SectionTitle title="Continue Watching" onSeeAll={() => router.navigate('/(tabs)/mylist' as any)} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg }}>
              {continueItems.slice(0, 4).map((c) => (
                <View key={c.episodeId} style={{ width: (contentWidth - spacing.lg) / 2 }}>
                  <ContinueRow item={c} />
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {sections.trending.length > 0 ? (
          <View style={styles.section}>
            <SectionTitle title="Trending Now" onSeeAll={() => router.navigate('/(tabs)/discover' as any)} />
            <PosterRow dramas={sections.trending} columns={columns} width={contentWidth} />
          </View>
        ) : null}

        <View style={styles.section}>
          <SectionTitle title="Top 10 Today" subtitle="Updated hourly" />
          <TopTenRow dramas={sections.topTen} columns={columns} width={contentWidth} />
        </View>

        <View style={styles.section}>
          <SectionTitle title="New Releases" />
          <PosterRow dramas={sections.newReleases} columns={columns} width={contentWidth} />
        </View>

        <View style={styles.section}>
          <SectionTitle title="Popular Short Dramas" />
          <PosterRow dramas={sections.popular} columns={columns} width={contentWidth} />
        </View>

        {sections.exclusives.length > 0 ? (
          <View style={styles.section}>
            <SectionTitle title="Origin Max Originals" subtitle="Exclusive only on Origin Max" />
            <PosterRow dramas={sections.exclusives} columns={columns - 1} width={contentWidth} />
          </View>
        ) : null}

        {sections.romance.length > 0 ? (
          <View style={styles.section}>
            <SectionTitle title="Romance" onSeeAll={() => router.push({ pathname: '/search', params: { q: 'Romance' } })} />
            <PosterRow dramas={sections.romance} columns={columns} width={contentWidth} />
          </View>
        ) : null}

        {sections.werewolf.length > 0 ? (
          <View style={styles.section}>
            <SectionTitle title="Werewolf" onSeeAll={() => router.push({ pathname: '/search', params: { q: 'Werewolf' } })} />
            <PosterRow dramas={sections.werewolf} columns={columns} width={contentWidth} />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.xl },
  circleBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  continuePanel: { flex: 1, borderRadius: radius.xl, padding: spacing.lg },
  section: { marginBottom: spacing.xxl },
});
