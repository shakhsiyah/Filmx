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
  // Per-profile fan-out map: user_id → profile_ids. When set for a user,
  // one in-app notification row is written per profile_id (so a single
  // user with 3 profiles that all watchlisted a drama gets 3 rows, each
  // scoped to the correct profile). When absent for a user, a single
  // account-wide row is written (profile_id NULL). Push notifications
  // are unaffected — still one per device/user.
  profileScoping?: Record<string, string[]>;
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
  // depth=1 resolves the richImage upload relation to the full Media doc so we
  // can read its URL without a second round-trip.
  const tplRes = await fetch(
    `${PAYLOAD_API_URL}/api/notification-templates?where[key][equals]=${encodeURIComponent(body.templateKey)}&limit=1&depth=1`,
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

  // --- 3. Central eligibility gate (skipped for test sends) ------------------
  // One RPC per user wraps: push toggle + per-kind preference + quiet hours in
  // user TZ + cross-template frequency caps (promo bucket, continue-watching).
  // Reason strings get logged below so admins can grep the ledger for skips.
  const skipReasons = new Map<string, string>();
  if (!body.bypassPreferences && recipients.length > 0) {
    const caps = await loadNotificationCaps();
    const results = await Promise.all(
      recipients.map(async (userId) => {
        const { data, error } = await admin.rpc('notification_eligibility_check', {
          p_user_id: userId,
          p_template_kind: template.kind,
          p_max_promos_per_day: caps.maxPromosPerDay,
          p_max_continue_watching_per_day: caps.maxContinueWatchingPerDay,
        });
        if (error) {
          // Fail OPEN on RPC errors — better to let a push through than to
          // silently drop everything because of a transient RPC glitch.
          console.warn('eligibility_rpc_failed', { userId, error: error.message });
          return { userId, reason: null as string | null };
        }
        return { userId, reason: (data as string | null) ?? null };
      }),
    );
    const eligibleIds: string[] = [];
    for (const r of results) {
      if (r.reason) skipReasons.set(r.userId, r.reason);
      else eligibleIds.push(r.userId);
    }
    recipients = eligibleIds;
    if (recipients.length === 0) {
      await persistSkipRows(admin, template, Array.from(skipReasons.entries()), title, bodyText, isTest, triggeredByAdmin);
      return json({
        sent: 0,
        reason: 'all_skipped',
        skipped: Array.from(skipReasons.values()),
      });
    }
  }

  // --- 4. Write in-app notifications rows (skipped for test sends) ---
  // If profileScoping is provided (per-profile templates like
  // watchlist_new_episodes), fan out one row per (user, profile) pair so
  // only the matching profile sees the notification in-app. Users without
  // an entry in the map get the account-wide row (profile_id NULL) —
  // keeps backward compat for templates that don't opt in.
  if (!body.skipInbox) {
    const profileScoping = body.profileScoping ?? {};
    const rows: Array<Record<string, unknown>> = [];
    for (const userId of recipients) {
      const profileIds = profileScoping[userId];
      if (profileIds && profileIds.length > 0) {
        for (const profileId of profileIds) {
          rows.push({
            user_id: userId,
            profile_id: profileId,
            kind: template.kind,
            title,
            body: bodyText,
            action_type: action === 'none' ? null : action,
            action_target: actionTarget,
          });
        }
      } else {
        rows.push({
          user_id: userId,
          profile_id: null,
          kind: template.kind,
          title,
          body: bodyText,
          action_type: action === 'none' ? null : action,
          action_target: actionTarget,
        });
      }
    }
    if (rows.length > 0) await admin.from('notifications').insert(rows);
  }

  // --- 5. Collect push tokens + send via Expo ---
  const { data: devices } = await admin
    .from('user_devices')
    .select('user_id, expo_push_token, platform')
    .in('user_id', recipients)
    .not('expo_push_token', 'is', null);

  // Dedupe by expo_push_token so the same physical device never receives the
  // same push twice. Historically multiple rows could share a token (one per
  // logged-in account on that device) and the fan-out would ship the same
  // notification N times. The mobile client now upserts on expo_push_token
  // and the DB has a unique index — belt-and-braces dedupe here for any rows
  // that predate those guards.
  const seenTokens = new Set<string>();
  const deviceRows: Array<{ user_id: string; expo_push_token: string; platform?: string }> = [];
  for (const d of (devices ?? []) as any[]) {
    const token = d?.expo_push_token;
    if (!token || seenTokens.has(token)) continue;
    seenTokens.add(token);
    deviceRows.push(d);
  }
  if (deviceRows.length === 0) return json({ sent: 0, reason: 'no_devices' });

  // Per-template delivery behavior. `interruptionLevel` is an iOS concept;
  // Android gets the closest mapping (priority: high + a dedicated channel).
  // The mobile app must create a matching `time-sensitive` Android channel on
  // boot for the channelId to take effect — otherwise it silently falls back
  // to 'default'.
  const interruptionLevel: 'passive' | 'active' | 'time-sensitive' | 'critical' =
    template.interruptionLevel ?? 'active';
  const isUrgent = interruptionLevel === 'time-sensitive' || interruptionLevel === 'critical';

  // Resolve richImage → absolute URL. depth=1 above expanded the upload
  // relation to the full Media doc; we pull its `.url` and guard against
  // relative URLs (shouldn't happen with S3 storage but cheap insurance).
  const richImageUrl = resolveMediaUrl(template.richImage);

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
    // Rich notification body. Android (SDK 52+) renders `richContent.image`
    // as the FCM `bigPicture`. iOS renders it only when the app ships a
    // Notification Service Extension — otherwise the banner stays plain text.
    ...(richImageUrl ? { richContent: { image: richImageUrl } } : {}),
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

  // --- 6b. Persist SKIP rows for users eligibility blocked (partial skip case) ---
  // These are the users who were in the original recipient list but got
  // filtered out by the eligibility gate. Writing them with status='skipped' +
  // the reason lets admins audit "why didn't user X get this push?".
  if (skipReasons.size > 0) {
    await persistSkipRows(admin, template, Array.from(skipReasons.entries()), title, bodyText, isTest, triggeredByAdmin);
  }

  return json({
    sent,
    failed,
    skipped: skipReasons.size,
    recipients: recipients.length,
    devices: deviceRows.length,
    template: template.key,
    isTest,
  });
});

// ---------------------------------------------------------------------------
// Stage 6: eligibility caps + skip logging
// ---------------------------------------------------------------------------

type NotificationCaps = {
  maxPromosPerDay: number;
  maxContinueWatchingPerDay: number;
};

let capsCache: { ts: number; value: NotificationCaps } | null = null;
const CAPS_CACHE_MS = 60_000; // refresh at most once per minute

/** Pull caps from the Payload global, with a 60s in-process cache so we don't
 *  hammer the CMS. Falls back to safe defaults if the global or CMS is down. */
async function loadNotificationCaps(): Promise<NotificationCaps> {
  const now = Date.now();
  if (capsCache && now - capsCache.ts < CAPS_CACHE_MS) return capsCache.value;

  const fallback: NotificationCaps = { maxPromosPerDay: 3, maxContinueWatchingPerDay: 1 };
  try {
    const res = await fetch(`${PAYLOAD_API_URL}/api/globals/notification-settings?depth=0`);
    if (!res.ok) throw new Error(`http_${res.status}`);
    const data = await res.json();
    const value: NotificationCaps = {
      maxPromosPerDay: Math.max(0, Number(data?.caps?.maxPromosPerDay ?? fallback.maxPromosPerDay)),
      maxContinueWatchingPerDay: Math.max(
        0,
        Number(data?.caps?.maxContinueWatchingPerDay ?? fallback.maxContinueWatchingPerDay),
      ),
    };
    capsCache = { ts: now, value };
    return value;
  } catch (e: any) {
    // Cache the fallback too so a dead CMS doesn't thrash the fetch.
    capsCache = { ts: now, value: fallback };
    console.warn('notification_caps_fetch_failed', { error: e?.message });
    return fallback;
  }
}

/** Write status='skipped' delivery rows so admins can grep "why didn't X get Y". */
async function persistSkipRows(
  admin: any,
  template: any,
  entries: Array<[userId: string, reason: string]>,
  title: string,
  bodyText: string,
  isTest: boolean,
  triggeredByAdmin: string | null,
): Promise<void> {
  if (entries.length === 0) return;
  const rows = entries.map(([userId, reason]) => ({
    template_key: template.key,
    kind: template.kind,
    user_id: userId,
    token_last6: '',
    platform: 'skipped',
    title,
    body: bodyText,
    status: 'skipped',
    error_code: reason,
    error_message: `eligibility: ${reason}`,
    is_test: isTest,
    triggered_by_admin: triggeredByAdmin,
  }));
  const { error } = await admin.from('notification_deliveries').insert(rows);
  if (error) console.error('skip_log_insert_failed', error);
}

/** Extract a usable https URL from a Payload upload field (depth=1 populated).
 *  Payload stores media URLs as site-relative paths (e.g.
 *  `/api/media/file/foo.jpg`); we prepend the CMS base so push payloads
 *  carry absolute URLs — Expo rejects relative ones silently. */
function resolveMediaUrl(media: any): string | null {
  if (!media || typeof media !== 'object') return null;
  const raw = media.url;
  if (typeof raw !== 'string' || raw.length === 0) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  const base =
    Deno.env.get('MEDIA_PUBLIC_URL')?.replace(/\/$/, '') ??
    PAYLOAD_API_URL?.replace(/\/$/, '');
  if (base && raw.startsWith('/')) return `${base}${raw}`;
  return null;
}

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
