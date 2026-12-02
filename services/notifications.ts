import { supabase } from '@/lib/supabase';
import { shouldUseMock } from '@/lib/env';
import { NOTIFICATIONS } from '@/data/mock/user';
import { Notification } from '@/data/types';

type Row = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  image_url: string | null;
  read_at: string | null;
  created_at: string;
  action_type: string | null;
  action_target: string | null;
};

const rowToNotification = (r: Row): Notification => ({
  id: r.id,
  title: r.title,
  body: r.body ?? '',
  timestamp: r.created_at,
  read: !!r.read_at,
  type: (r.kind as Notification['type']) ?? 'system',
  posterUrl: r.image_url ?? undefined,
  actionType: r.action_type ?? undefined,
  actionTarget: r.action_target ?? undefined,
});

export const listNotifications = async (
  userId: string,
  profileId: string | null,
  limit = 50,
): Promise<Notification[]> => {
  if (shouldUseMock()) return [...NOTIFICATIONS];
  // Hybrid scope: always include account-wide rows (profile_id IS NULL —
  // billing, promos, admin broadcasts) PLUS rows targeted at the current
  // profile (watchlist drops, personalised rewards). When no profile is
  // active yet, only account-wide rows are shown so the screen still works.
  //
  // We always include the IS NULL branch — even when a profile is active —
  // so a missing / malformed activeProfileId never hides account-wide rows
  // the user is entitled to see.
  const orFilter = profileId
    ? `profile_id.is.null,profile_id.eq.${profileId}`
    : 'profile_id.is.null';
  const { data, error } = await supabase()
    .from('notifications')
    .select('id, kind, title, body, image_url, read_at, created_at, action_type, action_target')
    .eq('user_id', userId)
    .or(orFilter)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).map(rowToNotification);
};

export const markNotificationRead = async (notificationId: string): Promise<void> => {
  if (shouldUseMock()) return;
  const { error } = await supabase()
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', notificationId)
    .is('read_at', null);
  if (error) throw error;
};

export const markAllNotificationsRead = async (
  userId: string,
  profileId: string | null,
): Promise<void> => {
  if (shouldUseMock()) return;
  // Scope the "mark all read" to what the user is actually looking at —
  // don't mark rows for other profiles as read. Same OR logic as the list
  // query so what gets marked matches what's displayed.
  const orFilter = profileId
    ? `profile_id.is.null,profile_id.eq.${profileId}`
    : 'profile_id.is.null';
  const { error } = await supabase()
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('read_at', null)
    .or(orFilter);
  if (error) throw error;
};
