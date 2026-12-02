// Supabase Edge Function: dispatch-event
//
// Central event router. Any server-side source (Payload afterChange hooks,
// other Edge Functions, DB triggers) POSTs an event here with its payload;
// this function fans out to every active `trigger.mode='event'` template that
// matches the event name, resolves per-template recipients from the event
// payload + Supabase state, dedups by cooldown, then invokes send-notification.
//
// Why one router rather than N direct send-notification calls? Templates
// belonging to the same event (e.g. episode.published has THREE templates
// serving different audiences) get consistent fan-out logic in one place.
// Adding a new event-mode template in Payload automatically picks up — no
// dispatcher redeploy required, only recipient-resolution code if it needs
// a new audience shape.
//
// Request body:
//   { event: 'episode.published', payload: { ... }, triggeredBy?: string }
//
// Response: per-template summary.

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PAYLOAD_API_URL = Deno.env.get('PAYLOAD_API_URL')!;
const INTERNAL_SECRET = Deno.env.get('SEND_NOTIFICATION_SECRET');

type TemplateDoc = {
  id: string;
  key: string;
  active: boolean;
  trigger: {
    mode: 'manual' | 'scheduled' | 'event';
    eventName?: string;
    cooldownHours?: number;
    maxRecipientsPerRun?: number;
  };
};

type EventBody = {
  event: string;
  payload?: Record<string, any>;
  triggeredBy?: string;
};

serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!INTERNAL_SECRET || req.headers.get('x-internal-secret') !== INTERNAL_SECRET) {
    return json({ error: 'forbidden' }, 403);
  }

  let body: EventBody;
  try { body = await req.json(); } catch { return json({ error: 'invalid_body' }, 400); }
  if (!body?.event) return json({ error: 'event required' }, 400);

  const event = body.event;
  const payload = body.payload ?? {};
  const triggeredBy = body.triggeredBy ?? `dispatch-event:${event}`;

  // --- 1. Fetch matching templates ---
  const tplRes = await fetch(
    `${PAYLOAD_API_URL}/api/notification-templates?where[active][equals]=true&where[trigger.mode][equals]=event&where[trigger.eventName][equals]=${encodeURIComponent(event)}&limit=50&depth=0`,
  );
  if (!tplRes.ok) return json({ error: 'template_fetch_failed', status: tplRes.status }, 502);
  const tplJson = await tplRes.json();
  const templates = (tplJson.docs ?? []) as TemplateDoc[];

  if (templates.length === 0) {
    return json({ event, templatesMatched: 0, dispatched: [] });
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const dispatched: Array<{
    key: string;
    recipients: number;
    sent: number;
    failed: number;
    skippedByCooldown: number;
    reason?: string;
  }> = [];

  // --- 2. For each matching template, resolve recipients + send ---
  for (const tpl of templates) {
    const result = { key: tpl.key, recipients: 0, sent: 0, failed: 0, skippedByCooldown: 0 } as (typeof dispatched)[number];

    try {
      // Templates with the same eventName get different audiences by key.
      const recipients = await resolveRecipients(admin, tpl.key, event, payload);
      result.recipients = recipients.length;

      if (recipients.length === 0) {
        result.reason = 'no_recipients';
        dispatched.push(result);
        continue;
      }

      // Cooldown — same logic as scheduled path.
      const cooldownHours = Math.max(0, tpl.trigger?.cooldownHours ?? 24);
      const eligible = await filterByCooldown(admin, recipients, tpl.key, cooldownHours);
      result.skippedByCooldown = recipients.length - eligible.length;
      if (eligible.length === 0) {
        result.reason = 'all_in_cooldown';
        dispatched.push(result);
        continue;
      }

      const cap = Math.max(1, tpl.trigger?.maxRecipientsPerRun ?? 10000);
      const toSend = eligible.slice(0, cap);

      // For profile-scoped templates, build a user_id → [profile_ids] map so
      // send-notification can fan out one in-app row per watcher PROFILE
      // (not just per user). Push is still one per device/user. Account-wide
      // templates (promos, billing) skip this entirely — profile_id stays
      // null on their notifications and every profile sees them.
      const profileScoping = await buildProfileScoping(admin, tpl.key, payload, toSend);

      const sendRes = await invokeSendNotification({
        templateKey: tpl.key,
        recipients: toSend,
        data: payload,
        triggeredByAdmin: triggeredBy,
        profileScoping,
      });
      result.sent = sendRes.sent ?? 0;
      result.failed = sendRes.failed ?? 0;

      // Mark template as fired so admin page can show freshness alongside the
      // scheduled templates. Fire-and-forget — never block the response.
      stampLastFired(admin, tpl.id, result.sent).catch(() => {});
    } catch (e: any) {
      result.reason = `error:${e?.message ?? 'unknown'}`;
      console.error('event_dispatch_failed', { event, key: tpl.key, error: e?.message });
    }

    dispatched.push(result);
  }

  return json({ event, templatesMatched: templates.length, dispatched });
});

// ---------------------------------------------------------------------------
// Per-template recipient resolution.
//
// Templates sharing an event name differ in WHO should receive them. This
// function routes by template key so each one gets its intended audience.
// ---------------------------------------------------------------------------
async function resolveRecipients(
  admin: any,
  templateKey: string,
  event: string,
  p: Record<string, any>,
): Promise<string[]> {
  switch (templateKey) {
    // --- Single-user events: recipient is in the payload ---
    case 'new_device_signed_in':
    case 'coins_credited':
    case 'referral_bonus':
    case 'payment_failed':
    case 'vip_expired':
    case 'rewarded_ad_available':
    case 'one_more_episode': {
      const uid = p.userId ?? p.user_id;
      return uid ? [String(uid)] : [];
    }

    // --- Content publication: fan out to the full audience ---
    case 'drama_released': {
      // Everyone with a push token.
      return await allUsersWithPushToken(admin);
    }

    case 'drama_vip_exclusive': {
      // Active VIPs only.
      return await intersectWithActiveVips(admin, await allUsersWithPushToken(admin));
    }

    // --- Episode published: three templates, different audiences ---
    case 'new_episode': {
      // Users who watched a PRIOR episode of this drama. Excludes users
      // who have never opened the show (that's what drama_released is for).
      const dramaId = p.dramaId ?? p.drama_id;
      if (!dramaId) return [];
      return await usersWithPriorWatch(admin, String(dramaId), p.episodeId);
    }

    case 'watchlist_new_episodes': {
      // Users whose profile saved the drama to its watchlist. Returns the
      // deduped user_id list for push delivery; per-profile fan-out of the
      // in-app row happens in send-notification via the profileScoping map
      // we'll build separately below.
      const dramaId = p.dramaId ?? p.drama_id;
      if (!dramaId) return [];
      const { data } = await admin
        .from('watchlist')
        .select('user_id')
        .eq('drama_id', String(dramaId));
      return Array.from(new Set((data ?? []).map((r: any) => r.user_id)));
    }

    case 'new_episodes': {
      // Batch blast — everyone with a push token. Preferences + cooldown
      // thin the herd downstream. This is the "promo" reach channel.
      return await allUsersWithPushToken(admin);
    }

    // --- Cliffhanger — 3 variants, each picks a third of the watcher pool ---
    case 'episode_cliffhanger':
    case 'shocking_twist':
    case 'guess_what_happens': {
      const dramaId = p.dramaId ?? p.drama_id;
      const episodeId = p.episodeId ?? p.episode_id;
      if (!dramaId || !episodeId) return [];
      const watchers = await usersWithPriorWatch(admin, String(dramaId), String(episodeId));
      const bucket = CLIFFHANGER_BUCKET[templateKey];
      return watchers.filter((u) => assignBucket(u, String(episodeId)) === bucket);
    }

    default: {
      console.warn('no_recipient_resolver', { templateKey, event });
      return [];
    }
  }
}

// Deterministic 3-way split so (user, episode) always maps to the same variant.
const CLIFFHANGER_BUCKET: Record<string, 0 | 1 | 2> = {
  episode_cliffhanger: 0,
  shocking_twist: 1,
  guess_what_happens: 2,
};

// Hash a user+episode pair into 0/1/2. Djb2 variant — cheap + stable without
// pulling in a crypto dep.
function assignBucket(userId: string, episodeId: string): 0 | 1 | 2 {
  let h = 5381;
  const s = `${userId}|${episodeId}`;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (Math.abs(h) % 3) as 0 | 1 | 2;
}

// ---------------------------------------------------------------------------
// Recipient-set helpers
// ---------------------------------------------------------------------------

async function allUsersWithPushToken(admin: any): Promise<string[]> {
  const { data } = await admin
    .from('user_devices')
    .select('user_id')
    .not('expo_push_token', 'is', null);
  return Array.from(new Set((data ?? []).map((r: any) => r.user_id)));
}

async function intersectWithActiveVips(admin: any, userIds: string[]): Promise<string[]> {
  if (userIds.length === 0) return [];
  const { data } = await admin
    .from('profiles')
    .select('id, is_vip, vip_expires_at')
    .in('id', userIds);
  const now = Date.now();
  const keep = new Set<string>();
  for (const row of data ?? []) {
    if (!row.is_vip) continue;
    if (row.vip_expires_at && new Date(row.vip_expires_at).getTime() <= now) continue;
    keep.add(row.id);
  }
  return userIds.filter((u) => keep.has(u));
}

/**
 * Users who have any watch_history row for this drama OTHER than the newly
 * published episode. "They've been watching this show" audience.
 */
async function usersWithPriorWatch(
  admin: any,
  dramaId: string,
  excludeEpisodeId?: string,
): Promise<string[]> {
  let q = admin.from('watch_history').select('user_id').eq('drama_id', dramaId);
  if (excludeEpisodeId) q = q.neq('episode_id', excludeEpisodeId);
  const { data } = await q;
  return Array.from(new Set((data ?? []).map((r: any) => r.user_id)));
}

// ---------------------------------------------------------------------------
// Operational tracking + cooldown + dispatch (mirrors eval-notification-triggers)
// ---------------------------------------------------------------------------

async function stampLastFired(admin: any, templateId: string, sent: number) {
  // RPC bridges to the payload schema (PostgREST only exposes `public`).
  await admin.rpc('notification_template_stamp_fired', {
    tpl_id: Number(templateId),
    sent_count: sent,
  });
}

async function filterByCooldown(
  admin: any,
  userIds: string[],
  templateKey: string,
  cooldownHours: number,
): Promise<string[]> {
  if (cooldownHours <= 0 || userIds.length === 0) return userIds;
  const cutoff = new Date(Date.now() - cooldownHours * 3600_000).toISOString();
  const { data } = await admin
    .from('notification_deliveries')
    .select('user_id')
    .eq('template_key', templateKey)
    .eq('is_test', false)
    .gte('created_at', cutoff)
    .in('user_id', userIds);
  const skip = new Set((data ?? []).map((r: any) => r.user_id));
  return userIds.filter((u) => !skip.has(u));
}

/**
 * Build a user_id → [profile_ids] map for per-profile scoping. Only certain
 * templates are profile-scoped (watchlist drops, personalised rewards);
 * everything else returns null and the in-app notification stays account-
 * wide (profile_id NULL → visible to every profile).
 *
 * For watchlist_new_episodes: query the watchlist to find which profile(s)
 * of each recipient saved the drama, so the in-app row only shows for
 * those profiles — not for siblings who don't care about the show.
 */
async function buildProfileScoping(
  admin: any,
  templateKey: string,
  payload: Record<string, any>,
  recipients: string[],
): Promise<Record<string, string[]> | undefined> {
  if (recipients.length === 0) return undefined;
  switch (templateKey) {
    case 'watchlist_new_episodes': {
      const dramaId = payload.dramaId ?? payload.drama_id;
      if (!dramaId) return undefined;
      const { data } = await admin
        .from('watchlist')
        .select('user_id, profile_id')
        .eq('drama_id', String(dramaId))
        .in('user_id', recipients);
      const map: Record<string, string[]> = {};
      for (const row of (data ?? []) as Array<{ user_id: string; profile_id: string | null }>) {
        if (!row.profile_id) continue; // legacy row — stays account-wide
        (map[row.user_id] ??= []).push(row.profile_id);
      }
      return Object.keys(map).length > 0 ? map : undefined;
    }
    default:
      return undefined;
  }
}

async function invokeSendNotification(body: {
  templateKey: string;
  recipients: string[];
  data?: Record<string, any>;
  triggeredByAdmin: string;
  profileScoping?: Record<string, string[]>;
}): Promise<{ sent?: number; failed?: number }> {
  const projectRefMatch = SUPABASE_URL.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/);
  const projectRef = projectRefMatch?.[1];
  if (!projectRef) throw new Error('bad_supabase_url');
  const url = `https://${projectRef}.functions.supabase.co/send-notification`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-internal-secret': INTERNAL_SECRET ?? '',
    },
    body: JSON.stringify({
      templateKey: body.templateKey,
      recipients: body.recipients,
      data: body.data,
      triggeredByAdmin: body.triggeredByAdmin,
      profileScoping: body.profileScoping,
    }),
  });
  if (!res.ok) throw new Error(`send_notification_${res.status}`);
  return await res.json().catch(() => ({}));
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
