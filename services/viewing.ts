import { supabase } from '@/lib/supabase';
import { shouldUseMock } from '@/lib/env';
import { getSession } from '@/services/auth';
import { CONTINUE_WATCHING, MY_WATCHLIST, MY_LIST_FAVORITES, WATCH_HISTORY } from '@/data/mock/user';

export type WatchHistoryRow = {
  user_id: string;
  drama_id: string;
  episode_id: string;
  episode_number: number;
  progress_seconds: number;
  duration_seconds: number;
  completed: boolean;
  last_watched_at: string;
};

export type WatchlistRow = {
  user_id: string;
  drama_id: string;
  added_at: string;
};

export type LikeRow = {
  user_id: string;
  target_type: 'drama' | 'episode';
  target_id: string;
  created_at: string;
};

// --- Watch history --------------------------------------------------------

export const listWatchHistory = async (profileId: string, limit = 30): Promise<WatchHistoryRow[]> => {
  if (shouldUseMock()) {
    return WATCH_HISTORY.slice(0, limit).map((h) => ({
      user_id: profileId,
      drama_id: h.dramaId,
      episode_id: h.episodeId,
      episode_number: 1,
      progress_seconds: 0,
      duration_seconds: 0,
      completed: h.completed,
      last_watched_at: h.watchedAt,
    }));
  }
  const { data, error } = await supabase()
    .from('watch_history')
    .select('*')
    .eq('profile_id', profileId)
    .order('last_watched_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data as WatchHistoryRow[];
};

export const listContinueWatching = async (profileId: string, limit = 10): Promise<WatchHistoryRow[]> => {
  if (shouldUseMock()) {
    return CONTINUE_WATCHING.slice(0, limit).map((c) => ({
      user_id: profileId,
      drama_id: c.dramaId,
      episode_id: c.episodeId,
      episode_number: 1,
      progress_seconds: Math.round(c.progress * 600),
      duration_seconds: 600,
      completed: false,
      last_watched_at: c.updatedAt,
    }));
  }
  const { data, error } = await supabase()
    .from('watch_history')
    .select('*')
    .eq('profile_id', profileId)
    .eq('completed', false)
    .order('last_watched_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data as WatchHistoryRow[];
};

export const recordWatchProgress = async (args: {
  profileId: string;
  dramaId: string;
  episodeId: string;
  episodeNumber: number;
  progressSeconds: number;
  durationSeconds: number;
}): Promise<void> => {
  if (shouldUseMock()) return;
  const { error } = await supabase().rpc('record_watch_progress', {
    p_profile_id: args.profileId,
    p_drama_id: args.dramaId,
    p_episode_id: args.episodeId,
    p_episode_number: args.episodeNumber,
    p_progress_seconds: args.progressSeconds,
    p_duration_seconds: args.durationSeconds,
  });
  if (error) throw error;
};

// --- Watchlist ------------------------------------------------------------

export const listWatchlist = async (profileId: string): Promise<string[]> => {
  if (shouldUseMock()) return [...MY_WATCHLIST];
  const { data, error } = await supabase()
    .from('watchlist')
    .select('drama_id')
    .eq('profile_id', profileId)
    .order('added_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => r.drama_id as string);
};

export const addToWatchlist = async (dramaId: string, profileId: string): Promise<void> => {
  if (shouldUseMock()) return;
  const session = await getSession();
  if (!session) throw new Error('not_authenticated');
  const { error } = await supabase()
    .from('watchlist')
    .insert({ drama_id: dramaId, user_id: session.userId, profile_id: profileId });
  if (error && error.code !== '23505') throw error;
};

export const removeFromWatchlist = async (dramaId: string, profileId: string): Promise<void> => {
  if (shouldUseMock()) return;
  const { error } = await supabase()
    .from('watchlist')
    .delete()
    .eq('profile_id', profileId)
    .eq('drama_id', dramaId);
  if (error) throw error;
};

// --- Likes / favorites ----------------------------------------------------

export const listFavorites = async (profileId: string): Promise<string[]> => {
  if (shouldUseMock()) return [...MY_LIST_FAVORITES];
  const { data, error } = await supabase()
    .from('likes')
    .select('target_id')
    .eq('profile_id', profileId)
    .eq('target_type', 'drama');
  if (error) throw error;
  return (data ?? []).map((r) => r.target_id as string);
};

export const likeDrama = async (dramaId: string, profileId: string): Promise<void> => {
  if (shouldUseMock()) return;
  const session = await getSession();
  if (!session) throw new Error('not_authenticated');
  const { error } = await supabase()
    .from('likes')
    .insert({ target_type: 'drama', target_id: dramaId, user_id: session.userId, profile_id: profileId });
  if (error && error.code !== '23505') throw error;
};

export const unlikeDrama = async (dramaId: string, profileId: string): Promise<void> => {
  if (shouldUseMock()) return;
  const { error } = await supabase()
    .from('likes')
    .delete()
    .eq('profile_id', profileId)
    .eq('target_type', 'drama')
    .eq('target_id', dramaId);
  if (error) throw error;
};

// --- Episode-level bookmarks (TikTok-style per-video save) --------------

export type SavedEpisodeRow = {
  episode_id: string;
  drama_id: string;
  created_at: string;
};

export const listSavedEpisodes = async (profileId: string): Promise<SavedEpisodeRow[]> => {
  if (shouldUseMock()) return [];
  const { data, error } = await supabase()
    .from('episode_bookmarks')
    .select('episode_id, drama_id, created_at')
    .eq('profile_id', profileId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SavedEpisodeRow[];
};

export const saveEpisode = async (episodeId: string, dramaId: string, profileId: string): Promise<void> => {
  if (shouldUseMock()) return;
  const session = await getSession();
  if (!session) throw new Error('not_authenticated');
  const { error } = await supabase()
    .from('episode_bookmarks')
    .insert({ episode_id: episodeId, drama_id: dramaId, user_id: session.userId, profile_id: profileId });
  if (error && error.code !== '23505') throw error;
};

export const unsaveEpisode = async (episodeId: string, profileId: string): Promise<void> => {
  if (shouldUseMock()) return;
  const { error } = await supabase()
    .from('episode_bookmarks')
    .delete()
    .eq('profile_id', profileId)
    .eq('episode_id', episodeId);
  if (error) throw error;
};

// --- Episode-level likes (TikTok-style per-video heart) -----------------

export const listLikedEpisodes = async (profileId: string): Promise<string[]> => {
  if (shouldUseMock()) return [];
  const { data, error } = await supabase()
    .from('likes')
    .select('target_id')
    .eq('profile_id', profileId)
    .eq('target_type', 'episode');
  if (error) throw error;
  return (data ?? []).map((r) => r.target_id as string);
};

export const likeEpisode = async (episodeId: string, profileId: string): Promise<void> => {
  if (shouldUseMock()) return;
  const session = await getSession();
  if (!session) throw new Error('not_authenticated');
  const { error } = await supabase()
    .from('likes')
    .insert({ target_type: 'episode', target_id: episodeId, user_id: session.userId, profile_id: profileId });
  if (error && error.code !== '23505') throw error;
};

export const unlikeEpisode = async (episodeId: string, profileId: string): Promise<void> => {
  if (shouldUseMock()) return;
  const { error } = await supabase()
    .from('likes')
    .delete()
    .eq('profile_id', profileId)
    .eq('target_type', 'episode')
    .eq('target_id', episodeId);
  if (error) throw error;
};

// --- View counts ----------------------------------------------------------

export const getViewCount = async (episodeId: string): Promise<number> => {
  if (shouldUseMock()) return 0;
  const { data } = await supabase()
    .from('episode_view_counts')
    .select('count')
    .eq('episode_id', episodeId)
    .maybeSingle();
  return (data?.count as number) ?? 0;
};

export const incrementViewCount = async (episodeId: string, dramaId?: string): Promise<number> => {
  if (shouldUseMock()) return 0;
  const { data } = await supabase().rpc('increment_episode_view', {
    p_episode_id: episodeId,
    p_drama_id: dramaId ?? null,
  });
  return (data as number) ?? 0;
};

export const getDramaViewCounts = async (dramaIds: string[]): Promise<Record<string, number>> => {
  if (shouldUseMock() || dramaIds.length === 0) return {};
  const { data, error } = await supabase()
    .from('drama_view_counts')
    .select('drama_id, total_views')
    .in('drama_id', dramaIds);
  if (__DEV__) {
    console.log(
      '[viewing] getDramaViewCounts ids=', dramaIds,
      'rows=', data?.length ?? 0,
      'error=', error?.message ?? 'none',
      'sample=', data?.slice(0, 3),
    );
  }
  const map: Record<string, number> = {};
  for (const row of data ?? []) map[String(row.drama_id)] = Number(row.total_views) ?? 0;
  return map;
};
