// Supabase Edge Function: expire-vip
//
// Scheduled cron. Flips is_vip=false on any profile whose vip_expires_at has
// passed, and marks the corresponding subscription row as 'expired'.
//
// Deploy:   supabase functions deploy expire-vip
// Schedule: use Supabase Cron to call it hourly, or GitHub Actions / external
//           cron runner. Example cron: 0 * * * *
// Invoke:   GET /functions/v1/expire-vip  (secure via a shared secret header)

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CRON_SECRET = Deno.env.get('CRON_SECRET');

serve(async (req) => {
  // Fail closed: if the secret isn't configured on this deployment, no one
  // gets through. Prevents anonymous DoS via forced VIP expiry.
  if (!CRON_SECRET || req.headers.get('x-cron-secret') !== CRON_SECRET) {
    return new Response('forbidden', { status: 403 });
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const nowIso = new Date().toISOString();

  // Expire profiles.
  const { data: expired, error: profileErr } = await admin
    .from('profiles')
    .update({ is_vip: false })
    .eq('is_vip', true)
    .lt('vip_expires_at', nowIso)
    .select('id');

  if (profileErr) return new Response(`profiles: ${profileErr.message}`, { status: 500 });

  // Mark their active subscriptions expired.
  if (expired?.length) {
    await admin
      .from('subscriptions')
      .update({ status: 'expired' })
      .in('user_id', expired.map((p: any) => p.id))
      .in('status', ['active', 'grace']);

    // Audit trail.
    await admin.from('audit_logs').insert(
      expired.map((p: any) => ({
        actor_role: 'system',
        action: 'vip.expired',
        target_type: 'profile',
        target_id: p.id,
      })),
    );

    // Fire subscription.expired for each user whose VIP just lapsed via this
    // cron (RevenueCat's own EXPIRATION webhook covers purchases it tracked;
    // this catches the promo-grant / manual-expiry path).
    for (const p of expired as Array<{ id: string }>) {
      dispatchNotificationEvent('subscription.expired', { userId: p.id }).catch(() => {});
    }
  }

  return Response.json({ expired: expired?.length ?? 0, ts: nowIso });
});

const INTERNAL_SECRET = Deno.env.get('SEND_NOTIFICATION_SECRET');
async function dispatchNotificationEvent(event: string, payload: Record<string, unknown>) {
  if (!INTERNAL_SECRET) return;
  const projectRef = SUPABASE_URL.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1];
  if (!projectRef) return;
  await fetch(`https://${projectRef}.functions.supabase.co/dispatch-event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-secret': INTERNAL_SECRET },
    body: JSON.stringify({ event, payload, triggeredBy: 'expire-vip' }),
  });
}
