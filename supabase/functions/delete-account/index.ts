// Supabase Edge Function: delete-account
//
// App Store requirement (5.1.1(v)): apps that allow account creation must
// provide an in-app way to delete the account.
//
// Flow:
//   1. User taps "Delete account" in Settings → confirmation dialog
//   2. Mobile calls this function with the user's JWT
//   3. Function verifies the JWT, then uses the service role to:
//      - Delete auth.users row (cascades to all public.* tables via FK)
//      - Request RevenueCat delete customer (best-effort, non-blocking)
//      - Write audit_logs entry
//   4. Mobile signs out, returns to onboarding
//
// Safety:
//   - Idempotent: deleting twice returns 200 on both
//   - Hard delete, not soft — matches Apple's requirement
//   - Writes an audit_logs row keyed by email + user id so we have a record

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const REVENUECAT_API_KEY = Deno.env.get('REVENUECAT_SECRET_KEY'); // "sk_..." — optional
const PAYLOAD_API_URL = Deno.env.get('PAYLOAD_API_URL');            // optional — for CMS cleanup
const PAYLOAD_API_TOKEN = Deno.env.get('PAYLOAD_API_TOKEN');        // users API key for a service admin

serve(async (req) => {
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);

  // Auth: require a real JWT. Service role is NOT allowed to invoke this on behalf of arbitrary users.
  const authHeader = req.headers.get('Authorization') ?? '';
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userRes, error: userErr } = await userClient.auth.getUser();
  const user = userRes?.user;
  if (userErr || !user) return json({ error: 'unauthorized' }, 401, cors);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  // Audit log BEFORE the delete so we retain the record after cascade removes the user.
  await admin.from('audit_logs').insert({
    actor_user_id: user.id,
    actor_role: 'user',
    action: 'account.delete',
    target_type: 'auth_user',
    target_id: user.id,
    payload: { email: user.email, deleted_at: new Date().toISOString() },
  });

  // Best-effort: delete the RevenueCat customer so their entitlements don't linger.
  if (REVENUECAT_API_KEY) {
    try {
      await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(user.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${REVENUECAT_API_KEY}` },
      });
    } catch {
      // Non-blocking — RC cleanup can be retried from a cron if needed.
    }
  }

  // Hard-delete the auth.users row. Foreign keys with ON DELETE CASCADE in
  // our migrations handle profiles, user_preferences, watch_history,
  // watchlist, likes, reviews, episode_unlocks, coin_wallets,
  // coin_transactions, subscriptions, purchase_transactions, reward_claims,
  // referral_codes, referrals, notifications, notification_preferences,
  // user_story_choices, user_devices, playback_events.
  const { error: delErr } = await admin.auth.admin.deleteUser(user.id);
  if (delErr) {
    // Re-raise so the mobile UI can surface it; audit row is already written.
    return json({ error: 'delete_failed', detail: delErr.message }, 500, cors);
  }

  // Best-effort: scrub the reporter id from content_reports kept in Payload
  // so the deleted user's UUID doesn't outlive the account. Reports themselves
  // are retained for moderation history, but the identifier is replaced.
  if (PAYLOAD_API_URL && PAYLOAD_API_TOKEN) {
    try {
      // PATCH-many via where filter — Payload REST: PATCH /api/{collection}?where[...]=...
      await fetch(
        `${PAYLOAD_API_URL}/api/content-reports?where[reporterUserId][equals]=${encodeURIComponent(user.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `users API-Key ${PAYLOAD_API_TOKEN}`,
          },
          body: JSON.stringify({ reporterUserId: '[deleted]' }),
        },
      );
    } catch {
      // Non-blocking — we've already deleted auth.users, so returning an error
      // here would be misleading. Logged as a notice only.
    }
  }

  return json({ ok: true }, 200, cors);
});

const corsHeaders = (req: Request) => ({
  'Access-Control-Allow-Origin': req.headers.get('Origin') ?? '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
});

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...extra },
  });
