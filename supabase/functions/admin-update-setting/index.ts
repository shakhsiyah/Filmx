// Supabase Edge Function: admin-update-setting
//
// Called from Payload Global afterChange hooks to upsert a value into
// public.app_settings. Shared internal-secret auth (same pattern as
// admin-grant-coins / admin-create-profile). Payload admins have no
// Supabase session, so JWT auth doesn't apply.
//
// Request body:
//   {
//     key: string            // 'max_profiles_per_account', etc.
//     valueInt?: number      // one of valueInt / valueText / valueBool
//     valueText?: string
//     valueBool?: boolean
//   }

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const INTERNAL_SECRET = Deno.env.get('ADMIN_UPDATE_SETTING_SECRET');

type Body = {
  key?: string;
  valueInt?: number | null;
  valueText?: string | null;
  valueBool?: boolean | null;
};

serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!INTERNAL_SECRET) return json({ error: 'not_configured' }, 500);
  if (req.headers.get('x-internal-secret') !== INTERNAL_SECRET) {
    return json({ error: 'unauthorized' }, 401);
  }

  let body: Body;
  try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400); }

  const key = String(body.key ?? '').trim();
  if (!key) return json({ error: 'invalid_key' }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const { error } = await admin
    .from('app_settings')
    .upsert(
      {
        key,
        value_int: body.valueInt ?? null,
        value_text: body.valueText ?? null,
        value_bool: body.valueBool ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' },
    );

  if (error) return json({ error: 'upsert_failed', detail: error.message }, 500);
  return json({ ok: true }, 200);
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
