import { supabase } from '@/lib/supabase';
import { shouldUseMock } from '@/lib/env';

export type Profile = {
  id: string;
  user_id: string;
  name: string;
  avatar_key: string;
  avatar_url: string | null;
  is_kids: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

const MOCK_PROFILES: Profile[] = [
  {
    id: 'mock-profile-default',
    user_id: 'mock-user',
    name: 'You',
    avatar_key: 'default',
    avatar_url: null,
    is_kids: false,
    sort_order: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

export const listProfiles = async (userId: string): Promise<Profile[]> => {
  if (shouldUseMock()) return [...MOCK_PROFILES];
  const { data, error } = await supabase()
    .from('account_profiles')
    .select('*')
    .eq('user_id', userId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Profile[];
};

export const createProfile = async (args: {
  userId: string;
  name: string;
  avatarKey: string;
  avatarUrl?: string | null;
  isKids: boolean;
}): Promise<Profile> => {
  if (shouldUseMock()) {
    const row: Profile = {
      id: `mock-${Date.now()}`,
      user_id: args.userId,
      name: args.name,
      avatar_key: args.avatarKey,
      avatar_url: args.avatarUrl ?? null,
      is_kids: args.isKids,
      sort_order: MOCK_PROFILES.length,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    MOCK_PROFILES.push(row);
    return row;
  }
  const { data, error } = await supabase()
    .from('account_profiles')
    .insert({
      user_id: args.userId,
      name: args.name.trim(),
      avatar_key: args.avatarKey,
      avatar_url: args.avatarUrl ?? null,
      is_kids: args.isKids,
    })
    .select()
    .single();
  if (error) throw mapError(error);
  return data as Profile;
};

export const updateProfile = async (args: {
  id: string;
  name?: string;
  avatarKey?: string;
  avatarUrl?: string | null;
  isKids?: boolean;
}): Promise<Profile> => {
  if (shouldUseMock()) {
    const row = MOCK_PROFILES.find((p) => p.id === args.id);
    if (!row) throw new Error('profile_not_found');
    if (args.name !== undefined) row.name = args.name;
    if (args.avatarKey !== undefined) row.avatar_key = args.avatarKey;
    if (args.avatarUrl !== undefined) row.avatar_url = args.avatarUrl;
    if (args.isKids !== undefined) row.is_kids = args.isKids;
    row.updated_at = new Date().toISOString();
    return row;
  }
  const patch: Record<string, unknown> = {};
  if (args.name !== undefined) patch.name = args.name.trim();
  if (args.avatarKey !== undefined) patch.avatar_key = args.avatarKey;
  if (args.avatarUrl !== undefined) patch.avatar_url = args.avatarUrl;
  if (args.isKids !== undefined) patch.is_kids = args.isKids;
  const { data, error } = await supabase()
    .from('account_profiles')
    .update(patch)
    .eq('id', args.id)
    .select()
    .single();
  if (error) throw mapError(error);
  return data as Profile;
};

/** Read the server-stored last-used profile for THIS DEVICE. Null if never
 *  set on this device. Netflix-style per-device scoping — Mom's iPhone
 *  remembers Mom, Kid's iPad remembers Kid, independently. */
export const getLastUsedProfileId = async (
  userId: string,
  deviceId: string,
): Promise<string | null> => {
  if (shouldUseMock()) return null;
  const { data, error } = await supabase()
    .from('device_last_profile')
    .select('profile_id')
    .eq('user_id', userId)
    .eq('device_id', deviceId)
    .maybeSingle();
  if (error || !data) return null;
  return (data as { profile_id: string | null }).profile_id ?? null;
};

/** Fire-and-forget. Persists the active profile so cache wipes / reinstalls
 *  on THIS SPECIFIC DEVICE land the user back on their last-used viewing
 *  identity. Other devices on the same account are unaffected. */
export const setLastUsedProfileId = async (
  deviceId: string,
  profileId: string,
): Promise<void> => {
  if (shouldUseMock()) return;
  const { error } = await supabase().rpc('set_last_used_profile', {
    p_device_id: deviceId,
    p_profile_id: profileId,
  });
  if (error) throw error;
};

export const deleteProfile = async (id: string): Promise<void> => {
  if (shouldUseMock()) {
    const i = MOCK_PROFILES.findIndex((p) => p.id === id);
    if (i >= 0) MOCK_PROFILES.splice(i, 1);
    return;
  }
  const { error } = await supabase().from('account_profiles').delete().eq('id', id);
  if (error) throw mapError(error);
};

// Database errors come back with Postgres message strings. The trigger
// exceptions are stable identifiers we surface so the UI can show a
// human-friendly message.
const mapError = (error: { message?: string }): Error => {
  const msg = error.message ?? '';
  if (msg.includes('profile_limit_reached')) {
    const e = new Error('You can only have up to 5 profiles.');
    (e as any).code = 'profile_limit_reached';
    return e;
  }
  if (msg.includes('last_profile_cannot_delete')) {
    const e = new Error('You must have at least one profile.');
    (e as any).code = 'last_profile_cannot_delete';
    return e;
  }
  return new Error(msg || 'profile_operation_failed');
};
