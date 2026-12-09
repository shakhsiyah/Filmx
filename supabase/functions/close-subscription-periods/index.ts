// Supabase Edge Function: close-subscription-periods
//
// Finds every subscription_billing_periods row whose window has ended but
// status is still 'open', runs the per-period attribution RPC for each, and
// marks them closed. Writes creator_earnings rows (source='subscription')
// along the way.
//
// Deploy: supabase functions deploy close-subscription-periods
// Invoke: POST /functions/v1/close-subscription-periods
//         Authorization: Bearer <SERVICE_ROLE_KEY or a staff JWT>
//
// Run on a schedule (e.g. hourly) via Supabase scheduled triggers. Safe to
// run repeatedly — the SQL closes each period at most once.

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const INTERNAL_SECRET = Deno.env.get('INTERNAL_FUNCTION_SECRET');

serve(async (req) => {
  if (req.method !== 'POST') return new Response('method_not_allowed', { status: 405 });

  // Caller must present either the service role key as a bearer, OR the
  // shared internal secret via x-internal-secret. Nothing user-facing here —
  // we never want an authenticated viewer to run accounting jobs.
  const auth = req.headers.get('Authorization') ?? '';
  const internal = req.headers.get('x-internal-secret') ?? '';
  const isServiceRole = auth === `Bearer ${SERVICE_ROLE}`;
  const isInternal = INTERNAL_SECRET && internal === INTERNAL_SECRET;
  if (!isServiceRole && !isInternal) {
    return json({ error: 'unauthorized' }, 401);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const { data, error } = await admin.rpc('close_due_subscription_periods');
  if (error) return json({ error: 'close_failed', detail: error.message }, 500);

  return json({ ok: true, periodsClosed: data ?? 0 });
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
