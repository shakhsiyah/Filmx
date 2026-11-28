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

export const listNotifications = async (userId: string, limit = 50): Promise<Notification[]> => {
  if (shouldUseMock()) return [...NOTIFICATIONS];
  const { data, error } = await supabase()
    .from('notifications')
    .select('id, kind, title, body, image_url, read_at, created_at, action_type, action_target')
    .eq('user_id', userId)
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

export const markAllNotificationsRead = async (userId: string): Promise<void> => {
  if (shouldUseMock()) return;
  const { error } = await supabase()
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('read_at', null);
  if (error) throw error;
};
