import { supabase } from '@/lib/supabase';
import { shouldUseMock } from '@/lib/env';
import { getSession } from '@/services/auth';

/**
 * Record a search query that resolved to at least one result. Fire-and-forget
 * from the UI — logs the query against the current user + profile if authed,
 * otherwise anonymously (user_id null, profile_id null). Powers the dynamic
 * Trending / Popular (global aggregates) and Recent (per-profile) lists.
 */
export const logSearch = async (query: string, profileId: string | null): Promise<void> => {
  if (shouldUseMock()) return;
  const clean = query.trim();
  if (!clean) return;
  const session = await getSession();
  const { error } = await supabase()
    .from('search_events')
    .insert({
      query: clean,
      user_id: session?.userId ?? null,
      profile_id: session ? profileId : null,
    });
  if (error && error.code !== '23505') throw error;
};

/** Top queries from the last 7 days across all users. */
export const listTrendingSearches = async (limit = 3): Promise<string[]> => {
  if (shouldUseMock()) return [];
  const { data, error } = await supabase().rpc('get_trending_searches', { p_limit: limit });
  if (error) throw error;
  return ((data ?? []) as { query: string }[]).map((r) => r.query);
};

/** Top queries all-time across all users. */
export const listPopularSearches = async (limit = 6): Promise<string[]> => {
  if (shouldUseMock()) return [];
  const { data, error } = await supabase().rpc('get_popular_searches', { p_limit: limit });
  if (error) throw error;
  return ((data ?? []) as { query: string }[]).map((r) => r.query);
};

/** Most recent distinct search queries for the given profile. */
export const listRecentSearches = async (profileId: string | null, limit = 6): Promise<string[]> => {
  if (shouldUseMock()) return [];
  if (!profileId) return [];
  const { data, error } = await supabase()
    .from('search_events')
    .select('query, created_at')
    .eq('profile_id', profileId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  // Dedup (keep the most recent occurrence of each query, case-insensitive).
  const seen = new Set<string>();
  const out: string[] = [];
  for (const row of (data ?? []) as { query: string }[]) {
    const key = row.query.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row.query);
    if (out.length >= limit) break;
  }
  return out;
};

/** Clear recent-search history for the given profile only. */
export const clearRecentSearches = async (profileId: string | null): Promise<void> => {
  if (shouldUseMock()) return;
  if (!profileId) return;
  const { error } = await supabase()
    .from('search_events')
    .delete()
    .eq('profile_id', profileId);
  if (error) throw error;
};
