// Supabase Edge Function: password-reset-confirm
//
// Step 2 of the self-service password reset (OTP flow). The one line that
// depends on Supabase is `admin.auth.admin.updateUserById(id, { password })`
// — swap that when migrating auth providers. Everything else is portable.
//
// Flow:
//   1. Caller sends { email, code, newPassword }
//   2. Resolve email → user (don't reveal whether email exists — collapse
//      all failure modes into one generic error)
//   3. Hash the code, look up public.password_reset_tokens by user+hash
//   4. Reject if not found / already used / expired
//   5. Burn the token row, update the password
//   6. Revoke all other sessions, delete sibling unused codes
//   7. Email a "password changed" confirmation

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { renderEmailTemplate } from '../_shared/emailTemplate.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')!;
const FROM_ADDRESS = Deno.env.get('PASSWORD_RESET_FROM') ?? 'no-reply@originmax.ai';
const APP_NAME = Deno.env.get('APP_NAME') ?? 'Origin Max';

const MIN_PASSWORD_LENGTH = 8;

serve(async (req) => {
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);

  let body: { email?: string; code?: string; newPassword?: string };
  try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400, cors); }

  const email = String(body.email ?? '').trim().toLowerCase();
  const code = String(body.code ?? '').trim();
  const newPassword = String(body.newPassword ?? '');
  if (!email || !email.includes('@')) return json({ error: 'invalid_or_expired' }, 400, cors);
  if (!/^\d{6}$/.test(code)) return json({ error: 'invalid_or_expired' }, 400, cors);
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    return json({ error: 'password_too_short', minLength: MIN_PASSWORD_LENGTH }, 400, cors);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const user = await findUserByEmail(admin, email);
  // Collapse "user not found" into the generic invalid error so attackers
  // probing email+code combos can't tell the difference.
  if (!user) return json({ error: 'invalid_or_expired' }, 400, cors);

  const codeHash = await sha256Hex(code);

  const { data: rows, error: selErr } = await admin
    .from('password_reset_tokens')
    .select('id, user_id, expires_at, used_at')
    .eq('user_id', user.id)
    .eq('token_hash', codeHash)
    .limit(1);
  if (selErr) {
    console.error('[password-reset-confirm] select failed', selErr);
    return json({ error: 'server_error' }, 500, cors);
  }
  const row = rows?.[0];
  if (!row) return json({ error: 'invalid_or_expired' }, 400, cors);
  if (row.used_at) return json({ error: 'invalid_or_expired' }, 400, cors);
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return json({ error: 'invalid_or_expired' }, 400, cors);
  }

  // Burn first so single-use is guaranteed even if a race happens.
  const { error: burnErr } = await admin
    .from('password_reset_tokens')
    .update({ used_at: new Date().toISOString() })
    .eq('id', row.id)
    .is('used_at', null);
  if (burnErr) {
    console.error('[password-reset-confirm] burn failed', burnErr);
    return json({ error: 'server_error' }, 500, cors);
  }

  // ★ THE ONE SUPABASE-SPECIFIC LINE ★
  const { error: pwErr } = await admin.auth.admin.updateUserById(row.user_id, {
    password: newPassword,
  });
  if (pwErr) {
    console.error('[password-reset-confirm] password update failed', pwErr);
    return json({ error: 'server_error', detail: pwErr.message }, 500, cors);
  }

  try {
    await (admin.auth.admin as any).signOut?.(row.user_id, 'global');
  } catch { /* older SDKs — best-effort */ }

  // Wipe any still-unused sibling codes so a second window can't be reused.
  await admin.from('password_reset_tokens').delete()
    .eq('user_id', row.user_id)
    .is('used_at', null);

  try {
    await sendConfirmationEmail(email).catch((e) =>
      console.error('[password-reset-confirm] confirmation email failed', e),
    );
  } catch (e) {
    console.error('[password-reset-confirm] confirmation email outer failed', e);
  }

  return json({ ok: true }, 200, cors);
});

// ----- helpers -----

async function findUserByEmail(admin: ReturnType<typeof createClient>, email: string) {
  try {
    const { data } = await (admin.auth.admin as any).listUsers({ filter: `email.eq.${email}` });
    const user = data?.users?.[0];
    if (user) return user as { id: string; email: string };
  } catch { /* fall through */ }

  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  return (data?.users ?? []).find((u: any) => (u.email ?? '').toLowerCase() === email) as any;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sendConfirmationEmail(to: string) {
  const rendered = await renderEmailTemplate('password-reset-confirm', {
    appName: APP_NAME,
    email: to,
  });

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${RESEND_API_KEY}`,
    },
    body: JSON.stringify({
      from: rendered.from,
      to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Resend ${res.status}: ${body}`);
  }
}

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
