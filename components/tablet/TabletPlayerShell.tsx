import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, Switch, Share } from 'react-native';
import { isTVDevice } from '@/utils/isTV';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { ForceDarkTheme, useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/spacing';
import { useAppStore } from '@/store/useAppStore';
import { useDeviceLayout } from '@/lib/useDeviceLayout';
import {
  PlayerBridgeContext,
  PlayerViewportContext,
  type PlayerBridge,
  type PlayerSessionState,
} from './playerBridge';
import { gridItemWidth } from './tokens';
import { SupportCreatorPrompt } from '@/components/drama/SupportCreatorPrompt';

const RANGE = 30;
const SIDE_LEFT = 330;
const OUTER = 24;

/**
 * Tablet player. The existing vertical player (with its swipe paging, lock
 * screen, ads and unlock flow) runs inside a 9:16 column in the middle.
 * Landscape: episode info on the left, the episode grid and "up next" on the
 * right. Portrait: the column sits on top, with title and episodes below.
 */
export function TabletPlayerShell({ player }: { player: React.ReactElement }) {
  return (
    <ForceDarkTheme>
      <ShellInner player={player} />
    </ForceDarkTheme>
  );
}

function ShellInner({ player }: { player: React.ReactElement }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height, isLandscape } = useDeviceLayout();

  // Keep the same element instance so side-panel updates never re-render the player.
  const playerEl = useRef(player).current;

  const [session, setSession] = useState<PlayerSessionState | null>(null);
  const jumpRef = useRef<((i: number) => void) | null>(null);
  const bridge = useMemo<PlayerBridge>(() => ({
    report: (s) => setSession(s),
    registerJump: (fn) => {
      jumpRef.current = fn;
      return () => { if (jumpRef.current === fn) jumpRef.current = null; };
    },
  }), []);
  const jumpTo = useCallback((i: number) => jumpRef.current?.(i), []);

  // 9:16 video column.
  const bottomPanel = isLandscape ? 0 : 230;
  const videoH = Math.round(height - insets.top - insets.bottom - OUTER * 2 - bottomPanel);
  const videoW = Math.round((videoH * 9) / 16);
  const viewport = useMemo(() => ({ width: videoW, height: videoH }), [videoW, videoH]);

  const video = (
    <View style={{ width: videoW, height: videoH, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: '#000' }}>
      <PlayerViewportContext.Provider value={viewport}>
        <PlayerBridgeContext.Provider value={bridge}>{playerEl}</PlayerBridgeContext.Provider>
      </PlayerViewportContext.Provider>
    </View>
  );

  if (isLandscape) {
    const rightW = width - insets.left - insets.right - SIDE_LEFT - videoW - OUTER * 2;
    // TV viewers don't need the right-rail episode grid: the TV player's
    // own D-pad overlay (previous/next episode buttons + auto-advance)
    // handles episode navigation. Hiding the rail also gives the 9:16
    // video more breathing room on-screen.
    const showRightRail = !isTVDevice();
    return (
      <View style={[styles.root, { paddingTop: insets.top + OUTER, paddingBottom: insets.bottom + OUTER, paddingLeft: insets.left, paddingRight: insets.right }]}>
        <View style={{ width: SIDE_LEFT, paddingHorizontal: spacing.xxl }}>
          <InfoPanel session={session} />
        </View>
        {video}
        {showRightRail ? (
          <View style={{ width: rightW, paddingHorizontal: spacing.xxl }}>
            <EpisodesPanel session={session} jumpTo={jumpTo} columns={6} panelWidth={rightW - spacing.xxl * 2} />
          </View>
        ) : (
          <View style={{ flex: 1 }} />
        )}
      </View>
    );
  }

  return (
    <View style={[styles.root, { flexDirection: 'column', alignItems: 'center', paddingTop: insets.top + OUTER, paddingBottom: insets.bottom }]}>
      <View style={{ flexDirection: 'row', alignSelf: 'stretch', alignItems: 'flex-start', paddingHorizontal: spacing.xxl, gap: spacing.xl }}>
        <CloseButton />
        <View style={{ flex: 1 }} />
        {video}
        <View style={{ flex: 1 }} />
        <View style={{ width: 44 }} />
      </View>
      <View style={{ alignSelf: 'stretch', height: bottomPanel, paddingHorizontal: spacing.xxl, paddingTop: spacing.lg }}>
        <Text variant="title" numberOfLines={1} style={{ color: colors.text }}>
          {session ? `${session.drama.title} · Episode ${session.episodes[session.activeIndex]?.number ?? ''}` : ''}
        </Text>
        <EpisodeStrip session={session} jumpTo={jumpTo} />
      </View>
    </View>
  );
}

function CloseButton() {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityLabel="Close player" onPress={() => router.back()} style={[styles.close, { backgroundColor: colors.surfaceAlt }]}>
      <Ionicons name="close" size={22} color={colors.text} />
    </Pressable>
  );
}

function InfoPanel({ session }: { session: PlayerSessionState | null }) {
  const { colors } = useTheme();
  const likedEpisodes = useAppStore((s) => s.likedEpisodes);
  const savedEpisodes = useAppStore((s) => s.savedEpisodes);
  const toggleLikeEpisode = useAppStore((s) => s.toggleLikeEpisode);
  const toggleSaveEpisode = useAppStore((s) => s.toggleSaveEpisode);
  const autoplayNext = useAppStore((s) => s.autoplayNext);
  const setAutoplayNext = useAppStore((s) => s.setAutoplayNext);

  const ep = session ? session.episodes[session.activeIndex] : undefined;
  const liked = ep ? likedEpisodes.includes(ep.id) : false;
  const saved = ep ? savedEpisodes.includes(ep.id) : false;

  return (
    <View style={{ flex: 1 }}>
      <CloseButton />
      {session && ep ? (
        <>
          <Text variant="overline" style={{ color: colors.brand, marginTop: spacing.xxl }}>Now playing</Text>
          <Text variant="h2" numberOfLines={3} style={{ marginTop: spacing.xs }}>{session.drama.title}</Text>
          <Text variant="caption" muted style={{ marginTop: spacing.xs }}>{`Episode ${ep.number} of ${session.episodes.length}`}</Text>
          {ep.synopsis || ep.title ? (
            <Text variant="body" muted numberOfLines={5} style={{ marginTop: spacing.lg }}>{ep.synopsis || ep.title}</Text>
          ) : null}
          <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xl }}>
            <PanelAction icon={liked ? 'heart' : 'heart-outline'} label="Like" active={liked} onPress={() => toggleLikeEpisode(ep.id)} />
            <PanelAction icon={saved ? 'bookmark' : 'bookmark-outline'} label="Save" active={saved} onPress={() => toggleSaveEpisode(ep.id, session.drama.id)} />
            <PanelAction
              icon="share-social-outline"
              label="Share"
              onPress={() => Share.share({ title: session.drama.title, message: `Watching "${session.drama.title}" on Origin Max.` })}
            />
            <PanelAction
              icon="information-circle-outline"
              label="Details"
              onPress={() => router.push({ pathname: '/drama/[id]', params: { id: session.drama.id } })}
            />
          </View>
        </>
      ) : null}
      <View style={{ flex: 1 }} />
      <View style={[styles.settingsCard, { backgroundColor: colors.surface }]}>
        <Text variant="body" muted style={{ flex: 1 }}>Autoplay next episode</Text>
        <Switch value={autoplayNext} onValueChange={(v) => { void setAutoplayNext(v); }} trackColor={{ true: colors.brand }} />
      </View>
    </View>
  );
}

function PanelAction({ icon, label, onPress, active }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; active?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.action, { backgroundColor: colors.surface }]}>
      <Ionicons name={icon} size={20} color={active ? colors.brand : colors.text} />
      <Text variant="small" style={{ marginTop: 4, color: active ? colors.brand : colors.text }}>{label}</Text>
    </Pressable>
  );
}

function EpisodesPanel({ session, jumpTo, columns, panelWidth }: { session: PlayerSessionState | null; jumpTo: (i: number) => void; columns: number; panelWidth: number }) {
  const { colors } = useTheme();
  const [range, setRange] = useState<number | null>(null);
  if (!session) return null;
  const total = session.episodes.length;
  const ranges = Math.max(1, Math.ceil(total / RANGE));
  const current = range ?? Math.floor(session.activeIndex / RANGE);
  const start = current * RANGE;
  const nextIndex = session.activeIndex + 1;
  const next = session.episodes[nextIndex];
  const nextLocked = next ? !session.unlocked[nextIndex] : false;

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.lg }}>
        <Text variant="h3">Episodes</Text>
        {ranges > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, maxWidth: 220 }} contentContainerStyle={{ gap: 6 }}>
            {Array.from({ length: ranges }).map((_, i) => {
              const on = i === current;
              return (
                <Pressable
                  key={i}
                  onPress={() => setRange(i)}
                  style={[styles.rangeChip, { backgroundColor: on ? colors.brand : colors.surface, borderColor: on ? colors.brand : colors.borderStrong }]}
                >
                  <Text variant="small" style={{ fontWeight: '700', color: on ? colors.textInverse : colors.text }}>
                    {`${i * RANGE + 1}–${Math.min(total, (i + 1) * RANGE)}`}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>
      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {session.episodes.slice(start, start + RANGE).map((ep, k) => {
            const i = start + k;
            const active = i === session.activeIndex;
            const watched = i < session.activeIndex;
            const locked = !session.unlocked[i];
            return (
              <Pressable
                key={ep.id}
                accessibilityLabel={`Episode ${ep.number}${locked ? ', locked' : ''}`}
                onPress={() => jumpTo(i)}
                style={[
                  styles.epCell,
                  {
                    width: gridItemWidth(panelWidth, columns, 8),
                    backgroundColor: active ? colors.brand : watched ? colors.bgElevated : colors.surface,
                    borderColor: locked && ep.access === 'vip' ? 'rgba(245,197,66,0.45)' : colors.border,
                  },
                ]}
              >
                <Text variant="bodyBold" style={{ color: active ? colors.textInverse : watched ? colors.textMuted : colors.text }}>{ep.number}</Text>
                {locked ? (
                  <Ionicons
                    name={ep.access === 'vip' ? 'star' : 'lock-closed'}
                    size={10}
                    color={ep.access === 'vip' ? colors.gold : colors.textMuted}
                    style={{ position: 'absolute', top: 4, right: 4 }}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      {next ? (
        <Pressable
          onPress={() => jumpTo(nextIndex)}
          style={[styles.upNext, { backgroundColor: colors.surface, borderColor: nextLocked ? 'rgba(255,184,0,0.35)' : colors.border }]}
        >
          <Text variant="overline" style={{ color: nextLocked ? colors.coin : colors.brand }}>{nextLocked ? 'Up next · Locked' : 'Up next'}</Text>
          <Text variant="title" numberOfLines={1} style={{ marginTop: 6 }}>{formatEpisodeLabel(next.number, next.title)}</Text>
          <Text variant="caption" muted style={{ marginTop: 4 }}>
            {nextLocked ? (next.access === 'vip' ? 'VIP episode. Tap to unlock or go VIP.' : 'Tap to unlock with coins or watch an ad.') : 'Plays automatically when this one ends.'}
          </Text>
        </Pressable>
      ) : (
        /* No next episode = this IS the last one. Take the "Up next" slot
           and surface the tip prompt instead — same emotional moment the
           player's end-of-playback overlay catches, available even if the
           user is still mid-episode or scrubbing. */
        <SupportCreatorPrompt drama={session.drama} variant="inline" />
      )}
    </View>
  );
}

function EpisodeStrip({ session, jumpTo }: { session: PlayerSessionState | null; jumpTo: (i: number) => void }) {
  const { colors } = useTheme();
  if (!session) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: spacing.md }} contentContainerStyle={{ gap: 8 }}>
      {session.episodes.map((ep, i) => {
        const active = i === session.activeIndex;
        const locked = !session.unlocked[i];
        return (
          <Pressable
            key={ep.id}
            accessibilityLabel={`Episode ${ep.number}${locked ? ', locked' : ''}`}
            onPress={() => jumpTo(i)}
            style={[styles.epCell, { width: 56, backgroundColor: active ? colors.brand : colors.surface, borderColor: colors.border }]}
          >
            <Text variant="bodyBold" style={{ color: active ? colors.textInverse : colors.text }}>{ep.number}</Text>
            {locked ? (
              <Ionicons name={ep.access === 'vip' ? 'star' : 'lock-closed'} size={10} color={ep.access === 'vip' ? colors.gold : colors.textMuted} style={{ position: 'absolute', top: 4, right: 4 }} />
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

// "Episode 2" for a CMS title like "Episode 2" or empty, otherwise
// "Episode 2 · Real Title". Prevents "Episode 2 · Episode 2" when CMS
// titles default to the generic form.
function formatEpisodeLabel(number: number, title?: string): string {
  const base = `Episode ${number}`;
  const t = title?.trim();
  if (!t) return base;
  if (/^(episode|ep\.?)\s*\d+$/i.test(t)) return base;
  return `${base} · ${t}`;
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: '#000' },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  action: { flex: 1, height: 64, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  settingsCard: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, height: 56, borderRadius: radius.lg },
  rangeChip: { height: 30, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  epCell: { height: 46, borderRadius: radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  upNext: { marginTop: spacing.lg, padding: spacing.lg, borderRadius: radius.xl, borderWidth: 1 },
});
