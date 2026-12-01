// Supabase Edge Function: admin-create-profile
//
// Called from Payload's AppUsers "Add profile" admin action. Authenticates
// via the shared internal secret (same pattern as admin-grant-coins), not
// an end-user JWT — Payload admins have no Supabase session.
//
// Inserts a row into public.account_profiles under service role. The
// existing trigger `account_profiles_enforce_cap` rejects at 5 profiles
// and the Supabase → Payload sync fires immediately after insert, so the
// new profile appears in Payload on the next admin page reload.
//
// Request body:
//   {
//     userId: string         // Supabase auth.users.id
//     name: string           // 1–40 chars, trimmed
//     avatarKey?: string     // preset key (default 'default')
//     isKids?: boolean       // default false
//     createdBy?: string     // Payload admin id/email (unused server-side,
//                            // reserved for an audit column later)
//   }

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Shared with the Payload hook. Rotate both sides together.
const INTERNAL_SECRET = Deno.env.get('ADMIN_CREATE_PROFILE_SECRET');

type Body = {
  userId?: string;
  name?: string;
  avatarKey?: string;
  isKids?: boolean;
  createdBy?: string;
};

serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  if (!INTERNAL_SECRET) return json({ error: 'not_configured' }, 500);
  if (req.headers.get('x-internal-secret') !== INTERNAL_SECRET) {
    return json({ error: 'unauthorized' }, 401);
  }

  let body: Body;
  try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400); }

  const userId = String(body.userId ?? '').trim();
  const name = String(body.name ?? '').trim();
  const avatarKey = String(body.avatarKey ?? 'default').trim() || 'default';
  const isKids = Boolean(body.isKids);

  if (!userId) return json({ error: 'invalid_user_id' }, 400);
  if (!name || name.length > 40) return json({ error: 'invalid_name' }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  const { data, error } = await admin
    .from('account_profiles')
    .insert({
      user_id: userId,
      name,
      avatar_key: avatarKey,
      avatar_url: null,
      is_kids: isKids,
    })
    .select()
    .single();

  if (error) {
    const msg = error.message ?? '';
    if (msg.includes('profile_limit_reached')) {
      return json({ error: 'profile_limit_reached' }, 400);
    }
    if (error.code === '23503') {
      // foreign-key violation — user doesn't exist
      return json({ error: 'user_not_found' }, 404);
    }
    return json({ error: 'insert_failed', detail: msg }, 500);
  }

  return json({ ok: true, profile: data }, 200);
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
