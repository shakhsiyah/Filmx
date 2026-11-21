// Supabase Edge Function: send-notification
//
// Server-triggered notification sender. Looks up a template from Payload by
// key, renders placeholders with the event payload, writes a row to
// public.notifications (for the in-app inbox), and pushes to Expo for every
// user_devices.expo_push_token the recipient has.
//
// Every send attempt is additionally logged to public.notification_deliveries
// so Payload admin can surface delivery stats + failed sends can be
// diagnosed per-recipient / per-device.
//
// Callers are server-side only:
//   - Triggered by a cron (new episodes, continue-watching reminders)
//   - Triggered by other Edge Functions (coin_received after validate-iap)
//   - Triggered by a Payload afterChange hook (drama_released on publish)
//   - Triggered by Payload admin "Trigger Test Push" button (with isTest=true)
//
// Request body:
//   {
//     recipients: string[]     // Supabase auth.users ids. [] = all users with push token.
//     templateKey: string      // notification-templates.key (e.g. 'new_episode')
//     data: Record<string, any> // placeholder values. Also stored on notifications.action_target.
//     isTest?: boolean         // marks delivery rows as test traffic (default false)
//     triggeredByAdmin?: string // admin email/id for audit trail (default null)
//     bypassPreferences?: boolean // for test sends, ignore notification_preferences (default false)
//     skipInbox?: boolean      // for test sends, don't write to the user's notifications inbox (default false)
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
  isTest?: boolean;
  triggeredByAdmin?: string;
  bypassPreferences?: boolean;
  skipInbox?: boolean;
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

  const isTest = Boolean(body.isTest);
  const triggeredByAdmin = body.triggeredByAdmin ?? null;

  // --- 1. Fetch the template from Payload ---
  const tplRes = await fetch(
    `${PAYLOAD_API_URL}/api/notification-templates?where[key][equals]=${encodeURIComponent(body.templateKey)}&limit=1`,
  );
  if (!tplRes.ok) return json({ error: 'template_fetch_failed' }, 502);
  const tplJson = await tplRes.json();
  const template = tplJson.docs?.[0];
  if (!template) return json({ error: 'template_not_found' }, 404);
  // Allow inactive templates for test sends — admins need to preview drafts.
  if (!template.active && !isTest) return json({ error: 'template_inactive' }, 404);

  const title = render(template.title, body.data);
  const bodyText = render(template.body, body.data);
  const action = template.deepLink?.action ?? 'none';
  const actionTarget = template.deepLink?.targetTemplate
    ? render(template.deepLink.targetTemplate, body.data)
    : null;

  // --- 2. Resolve recipients ---
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  let recipients = body.recipients ?? [];
  if (recipients.length === 0 && !isTest) {
    const { data: all } = await admin
      .from('user_devices')
      .select('user_id')
      .not('expo_push_token', 'is', null);
    recipients = Array.from(new Set((all ?? []).map((r: any) => r.user_id)));
  }
  if (recipients.length === 0) return json({ sent: 0, reason: 'no_recipients' });

  // --- 3. Respect per-user notification_preferences (skipped for test sends) ---
  if (!body.bypassPreferences) {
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
        case 'coin_received':
        case 'daily_reward':
        case 'check_in_reminder':
          return p.rewards !== false;
        case 'vip_expiring': return p.vip_updates !== false;
        case 'promo':
        case 'story_recommendation':
        case 'comeback':
        case 'cliffhanger':
          return p.promotions !== false;
        default: return true;
      }
    };
    recipients = recipients.filter(kindAllowed);
    if (recipients.length === 0) return json({ sent: 0, reason: 'preferences' });
  }

  // --- 4. Write in-app notifications rows (skipped for test sends) ---
  if (!body.skipInbox) {
    await admin.from('notifications').insert(
      recipients.map((userId) => ({
        user_id: userId,
        kind: template.kind,
        title,
        body: bodyText,
        action_type: action === 'none' ? null : action,
        action_target: actionTarget,
      })),
    );
  }

  // --- 5. Collect push tokens + send via Expo ---
  const { data: devices } = await admin
    .from('user_devices')
    .select('user_id, expo_push_token, platform')
    .in('user_id', recipients)
    .not('expo_push_token', 'is', null);

  const deviceRows = devices ?? [];
  if (deviceRows.length === 0) return json({ sent: 0, reason: 'no_devices' });

  // Per-template delivery behavior. `interruptionLevel` is an iOS concept;
  // Android gets the closest mapping (priority: high + a dedicated channel).
  // The mobile app must create a matching `time-sensitive` Android channel on
  // boot for the channelId to take effect — otherwise it silently falls back
  // to 'default'.
  const interruptionLevel: 'passive' | 'active' | 'time-sensitive' | 'critical' =
    template.interruptionLevel ?? 'active';
  const isUrgent = interruptionLevel === 'time-sensitive' || interruptionLevel === 'critical';

  const messages = deviceRows.map((d: any) => ({
    to: d.expo_push_token,
    title,
    body: bodyText,
    sound: 'default',
    data: { kind: action, target: actionTarget, isTest, ...(body.data ?? {}) },
    // iOS: lets Time Sensitive / Critical bypass Focus modes.
    interruptionLevel,
    // Android: map to the nearest FCM concepts.
    priority: isUrgent ? 'high' : 'default',
    channelId: interruptionLevel === 'time-sensitive' ? 'time-sensitive' : 'default',
  }));

  // Expo accepts up to 100 per request. We batch + log results per message.
  let sent = 0;
  let failed = 0;
  const logRows: any[] = [];

  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100);
    const batchDevices = deviceRows.slice(i, i + 100);

    let batchResults: Array<{ status: string; id?: string; message?: string; details?: any }> = [];
    try {
      const resp = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(batch),
      });
      if (resp.ok) {
        const j = await resp.json();
        batchResults = Array.isArray(j?.data) ? j.data : [];
      } else {
        // Whole-batch HTTP failure. Mark every device as failed with the HTTP error.
        batchResults = batch.map(() => ({
          status: 'error',
          message: `expo_http_${resp.status}`,
        }));
      }
    } catch (e: any) {
      // Network / fetch threw entirely. Still log so we can see outages.
      batchResults = batch.map(() => ({
        status: 'error',
        message: `expo_fetch_threw:${e?.message ?? 'unknown'}`,
      }));
    }

    for (let j = 0; j < batch.length; j++) {
      const dev = batchDevices[j];
      const result = batchResults[j] ?? { status: 'error', message: 'no_response' };
      const ok = result.status === 'ok';
      if (ok) sent++;
      else failed++;

      const token = String(batch[j].to ?? '');
      logRows.push({
        template_key: template.key,
        kind: template.kind,
        user_id: dev.user_id,
        token_last6: token.slice(-6),
        platform: dev.platform ?? 'unknown',
        title,
        body: bodyText,
        deep_link_action: action === 'none' ? null : action,
        deep_link_target: actionTarget,
        status: ok ? 'sent' : 'failed',
        expo_receipt_id: ok ? (result.id ?? null) : null,
        error_code: ok ? null : (result.details?.error ?? null),
        error_message: ok ? null : (result.message ?? null),
        is_test: isTest,
        triggered_by_admin: triggeredByAdmin,
      });
    }
  }

  // --- 6. Persist delivery log rows (fire + forget on error to avoid blocking the return) ---
  if (logRows.length) {
    const { error: logErr } = await admin.from('notification_deliveries').insert(logRows);
    if (logErr) {
      // Log to function stderr but don't fail the whole response.
      console.error('notification_deliveries_insert_failed', logErr);
    }
  }

  return json({
    sent,
    failed,
    recipients: recipients.length,
    devices: deviceRows.length,
    template: template.key,
    isTest,
  });
});

/**
 * Replace {foo} / {{foo}} tokens with values from data. Accepts both brace
 * styles and both case conventions (camelCase ↔ snake_case) to stay compatible
 * with the Payload-side placeholders library. Missing values collapse to '' so
 * the user never sees "undefined" in a notification.
 */
function render(template: string, data?: Record<string, any>): string {
  if (!data || !template) return template ?? '';
  const snake = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
  const lookup: Record<string, any> = {};
  for (const [k, v] of Object.entries(data)) lookup[snake(k)] = v;
  return template.replace(
    /\{\{?\s*([a-zA-Z_][a-zA-Z0-9_]{0,63})\s*\}?\}/g,
    (_, name: string) => {
      const v = lookup[snake(name)];
      if (v == null) return '';
      return String(v).replace(/[\x00-\x1F\x7F]/g, '').slice(0, 300);
    },
  );
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
