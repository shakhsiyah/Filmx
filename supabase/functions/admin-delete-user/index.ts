// Supabase Edge Function: admin-delete-user
//
// Admin-initiated hard delete, called from Payload's AppUsers beforeDelete
// hook. Mirrors delete-account (the user-initiated App-Store-required flow)
// but authenticates via a shared internal secret because Payload admins
// have no end-user Supabase JWT.
//
// Cascade behaviour:
//   - admin.auth.deleteUser(...) removes the auth.users row.
//   - FK ON DELETE CASCADE wipes profiles, user_preferences, wallet,
//     watch_history, watchlist, likes, reviews, episode_unlocks,
//     coin_transactions, subscriptions, purchase_transactions, user_devices,
//     playback_events, etc.
//   - Best-effort: RevenueCat customer delete so entitlements don't linger.
//   - Writes an audit_logs row keyed by the Payload admin's identifier so
//     we have a record of WHO deleted the user.
//
// Payload's own app-users row is deleted by Payload itself after this
// function returns 200 (the beforeDelete hook returns and Payload proceeds).

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const INTERNAL_SECRET = Deno.env.get('ADMIN_DELETE_USER_SECRET');
const REVENUECAT_API_KEY = Deno.env.get('REVENUECAT_SECRET_KEY'); // optional

type DeleteBody = {
  userId?: string;
  deletedBy?: string;  // Payload admin id/email
  reason?: string;     // optional — goes into audit payload
};

serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  if (!INTERNAL_SECRET) return json({ error: 'not_configured' }, 500);
  if (req.headers.get('x-internal-secret') !== INTERNAL_SECRET) {
    return json({ error: 'unauthorized' }, 401);
  }

  let body: DeleteBody;
  try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400); }

  const userId = String(body.userId ?? '').trim();
  const deletedBy = String(body.deletedBy ?? '').trim();
  if (!userId) return json({ error: 'invalid_user_id' }, 400);
  if (!deletedBy) return json({ error: 'invalid_deleted_by' }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  // Snapshot the target user before deleting so the audit row has their email.
  const { data: userRes } = await admin.auth.admin.getUserById(userId);
  const email = userRes?.user?.email ?? null;

  // Audit row BEFORE the cascade — the row references the user_id but doesn't
  // FK to it, so it survives the delete.
  await admin.from('audit_logs').insert({
    actor_user_id: null,                 // no Supabase user — admin acted via Payload
    actor_role: 'admin',
    action: 'account.admin_delete',
    target_type: 'auth_user',
    target_id: userId,
    payload: {
      email,
      deleted_by: deletedBy,
      reason: body.reason ?? null,
      deleted_at: new Date().toISOString(),
    },
  });

  if (REVENUECAT_API_KEY) {
    try {
      await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${REVENUECAT_API_KEY}` },
      });
    } catch {
      // Non-blocking.
    }
  }

  const { error: delErr } = await admin.auth.admin.deleteUser(userId);
  if (delErr) {
    // Idempotent: user already gone → not an error for the caller.
    if (/not[_ ]?found/i.test(delErr.message) || (delErr as any)?.status === 404) {
      return json({ ok: true, alreadyGone: true });
    }
    return json({ error: 'delete_failed', detail: delErr.message }, 500);
  }

  return json({ ok: true });
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
