// Supabase Edge Function: settle-earnings
//
// Flips creator_earnings rows from status='pending' to 'available' once they
// clear the settlement window (60 days). Safe to call repeatedly — the SQL
// filter means already-advanced rows are skipped.
//
// Deploy: supabase functions deploy settle-earnings
// Invoke: POST /functions/v1/settle-earnings
//         Authorization: Bearer <SERVICE_ROLE_KEY> OR x-internal-secret
//
// Schedule daily via Supabase scheduled triggers.

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const INTERNAL_SECRET = Deno.env.get('INTERNAL_FUNCTION_SECRET');

serve(async (req) => {
  if (req.method !== 'POST') return new Response('method_not_allowed', { status: 405 });

  const auth = req.headers.get('Authorization') ?? '';
  const internal = req.headers.get('x-internal-secret') ?? '';
  const isServiceRole = auth === `Bearer ${SERVICE_ROLE}`;
  const isInternal = INTERNAL_SECRET && internal === INTERNAL_SECRET;
  if (!isServiceRole && !isInternal) {
    return json({ error: 'unauthorized' }, 401);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const { data, error } = await admin.rpc('mark_earnings_available');
  if (error) return json({ error: 'settle_failed', detail: error.message }, 500);

  return json({ ok: true, rowsAdvanced: data ?? 0 });
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
