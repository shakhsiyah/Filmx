// Supabase Edge Function: send-notification
//
// Server-triggered notification sender. Looks up a template from Payload by
// key, renders placeholders with the event payload, writes a row to
// public.notifications (for the in-app inbox), and pushes to Expo for every
// user_devices.expo_push_token the recipient has.
//
// Callers are server-side only:
//   - Triggered by a cron (new episodes, continue-watching reminders)
//   - Triggered by other Edge Functions (coin_received after validate-iap)
//   - Triggered by a Payload afterChange hook (drama_released on publish)
//
// Request body:
//   {
//     recipients: string[]     // Supabase auth.users ids. [] = all users with push token.
//     templateKey: string      // notification-templates.key (e.g. 'new_episode')
//     data: Record<string, any> // placeholder values. Also stored on notifications.action_target.
//   }

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PAYLOAD_API_URL = Deno.env.get('PAYLOAD_API_URL')!;
const INTERNAL_SECRET = Deno.env.get('SEND_NOTIFICATION_SECRET');

type SendBody = {
  recipients: string[];
  templateKey: string;
  data?: Record<string, any>;
};

serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  // Internal-only: callers must present the shared secret. There's no user JWT
  // here because this function is invoked by other backend services, not by
  // mobile clients.
  if (!INTERNAL_SECRET || req.headers.get('x-internal-secret') !== INTERNAL_SECRET) {
    return json({ error: 'forbidden' }, 403);
  }

  let body: SendBody;
  try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400); }
  if (!body?.templateKey) return json({ error: 'templateKey required' }, 400);

  // --- 1. Fetch the template from Payload ---
  const tplRes = await fetch(
    `${PAYLOAD_API_URL}/api/notification-templates?where[key][equals]=${encodeURIComponent(body.templateKey)}&limit=1`,
  );
  if (!tplRes.ok) return json({ error: 'template_fetch_failed' }, 502);
  const tplJson = await tplRes.json();
  const template = tplJson.docs?.[0];
  if (!template || !template.active) return json({ error: 'template_not_found_or_inactive' }, 404);

  const title = render(template.title, body.data);
  const bodyText = render(template.body, body.data);
  const action = template.deepLink?.action ?? 'none';
  const actionTarget = template.deepLink?.targetTemplate
    ? render(template.deepLink.targetTemplate, body.data)
    : undefined;

  // --- 2. Resolve recipients ---
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  let recipients = body.recipients ?? [];
  if (recipients.length === 0) {
    const { data: all } = await admin
      .from('user_devices')
      .select('user_id')
      .not('expo_push_token', 'is', null);
    recipients = Array.from(new Set((all ?? []).map((r: any) => r.user_id)));
  }
  if (recipients.length === 0) return json({ sent: 0, reason: 'no_recipients' });

  // --- 3. Respect per-user notification_preferences ---
  const { data: prefs } = await admin
    .from('notification_preferences')
    .select('user_id, push_enabled, new_episodes, new_dramas, rewards, promotions, vip_updates')
    .in('user_id', recipients);
  const prefsByUser = new Map<string, any>();
  for (const p of prefs ?? []) prefsByUser.set(p.user_id, p);

  const kindAllowed = (userId: string): boolean => {
    const p = prefsByUser.get(userId);
    if (!p) return true; // no preference row = defaults are all-on
    if (!p.push_enabled) return false;
    switch (template.kind) {
      case 'new_episode': return p.new_episodes !== false;
      case 'drama_released': return p.new_dramas !== false;
      case 'reward_earned':
      case 'coin_received': return p.rewards !== false;
      case 'vip_expiring': return p.vip_updates !== false;
      case 'promo': return p.promotions !== false;
      default: return true;
    }
  };
  recipients = recipients.filter(kindAllowed);
  if (recipients.length === 0) return json({ sent: 0, reason: 'preferences' });

  // --- 4. Write in-app notifications rows (for the inbox screen) ---
  await admin.from('notifications').insert(
    recipients.map((userId) => ({
      user_id: userId,
      kind: template.kind,
      title,
      body: bodyText,
      action_type: action === 'none' ? null : action,
      action_target: actionTarget ?? null,
    })),
  );

  // --- 5. Collect push tokens + send via Expo ---
  const { data: devices } = await admin
    .from('user_devices')
    .select('user_id, expo_push_token')
    .in('user_id', recipients)
    .not('expo_push_token', 'is', null);

  const messages = (devices ?? []).map((d: any) => ({
    to: d.expo_push_token,
    title,
    body: bodyText,
    sound: 'default',
    data: { kind: action, target: actionTarget, ...(body.data ?? {}) },
  }));

  // Expo accepts up to 100 per request.
  let sent = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100);
    const resp = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(batch),
    });
    if (resp.ok) sent += batch.length;
  }

  return json({ sent, recipients: recipients.length, template: template.key });
});

/** Replace {{placeholder}} tokens with values from data. Missing values collapse to empty string. */
function render(template: string, data?: Record<string, any>): string {
  if (!data) return template;
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, path) => {
    const parts = String(path).split('.');
    let cur: any = data;
    for (const p of parts) {
      if (cur == null) return '';
      cur = cur[p];
    }
    return cur == null ? '' : String(cur);
  });
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
