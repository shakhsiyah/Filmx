// Supabase Edge Function: password-reset-request
//
// Step 1 of the self-service password reset (OTP flow). Provider-agnostic:
// the only Supabase-specific call is listUsers() to look up by email. Swap
// that one call when migrating auth.
//
// Flow:
//   1. Caller sends { email }
//   2. Always respond { ok: true } (no enumeration)
//   3. If the email matches a user, generate a 6-digit code, SHA-256 it,
//      write the hash to public.password_reset_tokens with a 10-min expiry,
//      and email the plaintext code to the user via Resend.

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { renderEmailTemplate } from '../_shared/emailTemplate.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')!;
const FROM_ADDRESS = Deno.env.get('PASSWORD_RESET_FROM') ?? 'no-reply@originmax.ai';
const APP_NAME = Deno.env.get('APP_NAME') ?? 'Origin Max';

// Short TTL — OTP codes are hand-copied from an email, so they're expected
// to be used within minutes. 10 minutes is the industry norm (Google,
// Apple, Stripe all use 5–15).
const CODE_TTL_MIN = 10;
const MAX_REQUESTS_PER_HOUR = 5;

serve(async (req) => {
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);

  let body: { email?: string };
  try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400, cors); }
  const email = String(body.email ?? '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    return json({ error: 'invalid_email' }, 400, cors);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const user = await findUserByEmail(admin, email);
  if (!user) return json({ ok: true }, 200, cors);

  const { count } = await admin
    .from('password_reset_tokens')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .gte('created_at', new Date(Date.now() - 3_600_000).toISOString());
  if ((count ?? 0) >= MAX_REQUESTS_PER_HOUR) {
    console.warn(`[password-reset-request] rate-limited user=${user.id}`);
    return json({ ok: true }, 200, cors);
  }

  const code = generateOtpCode();
  const codeHash = await sha256Hex(code);
  const expiresAt = new Date(Date.now() + CODE_TTL_MIN * 60_000).toISOString();

  // Invalidate any older unused codes for this user so only the newest one
  // works. Prevents two emails landing side-by-side and the user guessing
  // which code is current.
  await admin.from('password_reset_tokens').delete()
    .eq('user_id', user.id)
    .is('used_at', null);

  const { error: insertErr } = await admin.from('password_reset_tokens').insert({
    user_id: user.id,
    token_hash: codeHash,
    expires_at: expiresAt,
    requested_ip: extractIp(req),
  });
  if (insertErr) {
    console.error('[password-reset-request] insert failed', insertErr);
    return json({ ok: true }, 200, cors);
  }

  try {
    await sendResetEmail({ to: email, code });
  } catch (err) {
    console.error('[password-reset-request] email send failed', err);
  }

  return json({ ok: true }, 200, cors);
});

// ----- helpers -----

async function findUserByEmail(admin: ReturnType<typeof createClient>, email: string) {
  try {
    const { data } = await (admin.auth.admin as any).listUsers({ filter: `email.eq.${email}` });
    const user = data?.users?.[0];
    if (user) return user as { id: string; email: string };
  } catch { /* fall through to paging */ }

  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  return (data?.users ?? []).find((u: any) => (u.email ?? '').toLowerCase() === email) as any;
}

function generateOtpCode(): string {
  // 6 digits, 100000–999999. Rejection-sample from the top of the random
  // range so the distribution is uniform (vs. plain modulo bias).
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    const n = buf[0];
    // 900000 * 4772 = 4_294_800_000 — the largest multiple of 900000 below
    // 2^32. Discard values above it to avoid modulo bias.
    if (n < 4_294_800_000) {
      return String(100000 + (n % 900000));
    }
  }
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function extractIp(req: Request): string | null {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('cf-connecting-ip');
}

async function sendResetEmail(opts: { to: string; code: string }) {
  const rendered = await renderEmailTemplate('password-reset-request', {
    appName: APP_NAME,
    email: opts.to,
    code: opts.code,
    expiresIn: `${CODE_TTL_MIN} minutes`,
  });

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${RESEND_API_KEY}`,
    },
    body: JSON.stringify({
      from: rendered.from,
      to: opts.to,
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
