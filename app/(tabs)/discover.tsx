import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet, FlatList, Dimensions, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text } from '@/components/ui/Text';
import { DiscoverFeedItem } from '@/components/discover/DiscoverFeedItem';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/spacing';
import * as content from '@/services/content';
import { Drama } from '@/data/types';
import { shouldUseMockContent } from '@/lib/env';
import { useIsTablet } from '@/lib/useDeviceLayout';

const { height: INITIAL_SCREEN_HEIGHT, width: INITIAL_SCREEN_WIDTH } = Dimensions.get('window');
const CACHE_KEY = '@filmx/discover_feed_v1';

/**
 * Discover tab — DramaBox-style vertical trailer feed.
 *
 * Each page is a full-screen auto-playing trailer with overlay info and a
 * Watch Full Series CTA. Swipe up/down to switch dramas. Only dramas that
 * have a `trailerUrl` show up; others are filtered out silently so the feed
 * never contains an empty video slot.
 *
 * Virtualisation: FlatList's windowSize keeps mounted items small, and
 * each item gates its <Video> on isActive/isNeighbour so at most three
 * players are alive at once.
 */
function DiscoverScreen() {
  const { colors } = useTheme();
  const isTablet = useIsTablet();
  const [feed, setFeed] = useState<Drama[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(false);
  // Measured container size — on landscape tablet the FlatList sits in the
  // content column (window width minus sidebar), so we can't rely on
  // Dimensions.get('window') for the item height/width.
  const [dims, setDims] = useState({ w: INITIAL_SCREEN_WIDTH, h: INITIAL_SCREEN_HEIGHT });
  // Pauses playback when the screen loses focus (e.g. user tapped "Watch
  // Full Series" → player screen pushed on top, or switched tabs). Without
  // this the trailer keeps playing audio in the background.
  const [screenFocused, setScreenFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setScreenFocused(true);
      return () => setScreenFocused(false);
    }, []),
  );
  // Search icon position mirrors the app's existing patterns.
  const openSearch = () => router.push('/search');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Prefetch cache for instant render on reopen.
      if (!shouldUseMockContent()) {
        try {
          const raw = await AsyncStorage.getItem(CACHE_KEY);
          if (raw && !cancelled) {
            const cached: Drama[] = JSON.parse(raw);
            const withTrailer = cached.filter((d) => d.trailerUrl);
            if (withTrailer.length > 0) {
              setFeed(withTrailer);
              setLoading(false);
            }
          }
        } catch {}
      }

      try {
        const all = await content.listDramas({ limit: 50 });
        if (cancelled) return;
        const withTrailer = all.filter((d) => d.trailerUrl);
        setFeed(withTrailer);
        setLoading(false);
        if (!shouldUseMockContent()) {
          AsyncStorage.setItem(CACHE_KEY, JSON.stringify(all)).catch(() => {});
        }
      } catch {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Track which page is in view. 60% visibility threshold matches DramaBox
  // behaviour where videos start playing once they're mostly on-screen.
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 60 }).current;
  const onViewableItemsChanged = useRef(({ viewableItems }: any) => {
    if (viewableItems && viewableItems[0]) {
      setActiveIndex(viewableItems[0].index ?? 0);
    }
  }).current;

  const listRef = useRef<FlatList<Drama> | null>(null);
  // Guard so a trailer that fires onEnd twice in quick succession (rare but
  // happens with some HLS streams) only triggers one scroll.
  const advancingRef = useRef(false);

  const advanceToNext = useCallback(() => {
    if (advancingRef.current) return;
    const next = activeIndex + 1;
    if (next >= feed.length) return; // end of feed — stay on last
    advancingRef.current = true;
    listRef.current?.scrollToIndex({ index: next, animated: true });
    // Release the lock once the snap-settle animation would be finished.
    setTimeout(() => { advancingRef.current = false; }, 500);
  }, [activeIndex, feed.length]);

  const renderItem = useCallback(
    ({ item, index }: { item: Drama; index: number }) => (
      <DiscoverFeedItem
        drama={item}
        // Only active + screen-focused pages play; everything else pauses.
        isActive={index === activeIndex && screenFocused}
        isNeighbour={Math.abs(index - activeIndex) === 1}
        muted={muted}
        onToggleMute={() => setMuted((m) => !m)}
        onEnded={advanceToNext}
        width={dims.w}
        height={dims.h}
        isTablet={isTablet}
      />
    ),
    [activeIndex, muted, advanceToNext, screenFocused, dims.w, dims.h, isTablet],
  );

  const keyExtractor = useCallback((d: Drama) => d.id, []);
  const getItemLayout = useCallback(
    (_: any, index: number) => ({
      length: dims.h,
      offset: dims.h * index,
      index,
    }),
    [dims.h],
  );

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: '#000' },
    topBar: {
      position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10,
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingTop: spacing.xxl, paddingHorizontal: spacing.lg,
    },
    brand: { color: colors.brand, letterSpacing: 2, fontWeight: '800', fontSize: 18 },
    searchBtn: {
      width: 40, height: 40, borderRadius: 20,
      backgroundColor: 'rgba(0,0,0,0.35)',
      alignItems: 'center', justifyContent: 'center',
    },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    emptyText: { color: colors.onMediaMuted, marginTop: spacing.md, textAlign: 'center' },
  }), [colors]);

  // Search button floats top-right; brand mark removed — the active tab
  // highlight at the bottom already labels the screen.
  const topBar = (
    <SafeAreaView edges={['top']} style={styles.topBar}>
      <View />
      <Pressable onPress={openSearch} hitSlop={10} style={styles.searchBtn}>
        <Ionicons name="search" size={20} color={colors.onMedia} />
      </Pressable>
    </SafeAreaView>
  );

  if (loading) {
    return (
      <View style={styles.container}>
        <View style={styles.centered}>
          <ActivityIndicator color={colors.brand} />
        </View>
        {topBar}
      </View>
    );
  }

  if (feed.length === 0) {
    return (
      <View style={styles.container}>
        <View style={styles.centered}>
          <Ionicons name="videocam-off-outline" size={48} color={colors.onMediaMuted} />
          <Text style={styles.emptyText}>
            No trailers available yet. Upload a Trailer URL on any drama{'\n'}
            in Payload and it will appear here.
          </Text>
        </View>
        {topBar}
      </View>
    );
  }

  return (
    <View
      style={styles.container}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        if (w !== dims.w || h !== dims.h) setDims({ w, h });
      }}
    >
      <FlatList
        ref={listRef}
        data={feed}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        getItemLayout={getItemLayout}
        pagingEnabled
        snapToInterval={dims.h}
        snapToAlignment="start"
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        // Keep three pages alive at most — matches isActive/isNeighbour gating
        // inside DiscoverFeedItem so we never have more than 3 Video elements.
        windowSize={3}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        removeClippedSubviews
      />
      {topBar}
    </View>
  );
}

// Phones and tablets share the same vertical trailer feed — tablet gets it
// inside the right-hand content column (the sidebar shell wraps it). Search
// lives behind the dedicated search icon in the top bar / sidebar, not here.
export default function DiscoverScreenRoute() {
  return <DiscoverScreen />;
}
