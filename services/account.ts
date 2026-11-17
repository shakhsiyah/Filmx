import { supabase, getSupabase } from '@/lib/supabase';
import { shouldUseMockUser } from '@/lib/env';

/**
 * Deletes the signed-in user's account. Calls the delete-account Edge Function
 * which does the hard delete under the service role. The caller should sign
 * out + navigate away on success.
 */
export const deleteAccount = async (): Promise<void> => {
  if (shouldUseMockUser()) {
    // Dev no-op — signout alone clears the local session.
    return;
  }
  const client = getSupabase();
  if (!client) throw new Error('Supabase not configured');

  const { data, error } = await client.functions.invoke<{ ok?: boolean; error?: string; detail?: string }>(
    'delete-account',
    { body: {} },
  );
  if (error) throw error;
  if (!data?.ok) throw new Error(data?.detail ?? data?.error ?? 'Account deletion failed');

  // Make absolutely sure the local session is gone — the auth row is already
  // deleted server-side, but clearing locally avoids a stale JWT lingering.
  await supabase().auth.signOut();
};
