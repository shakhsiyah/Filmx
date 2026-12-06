// Supabase Edge Function: eval-notification-triggers
//
// Hourly cron entry point. Walks every active scheduled notification template,
// evaluates its conditions against the live user base, dedups by cooldown
// against the notification_deliveries ledger, then dispatches batches via the
// existing send-notification function.
//
// Invoked by:
//   - pg_cron: every hour on the :00 tick (see migration 20261120000700)
//   - Manual: curl -X POST + x-internal-secret for debugging
//
// Flow:
//   1. Fetch active, scheduled templates from Payload.
//   2. Filter to templates due THIS hour (daily matches hourUtc; weekly matches
//      hourUtc + dayOfWeek; hourly fires every hour).
//   3. For each template, query users matching conditions AND outside cooldown.
//   4. Call send-notification for up to maxRecipientsPerRun users.
//   5. Return a summary {evaluated, matched, sent, failed, perTemplate}.
//
// Why not fire templates individually from pg_cron? One hourly tick keeps the
// cron table tidy and lets one Edge Function invocation handle ALL templates
// due at that hour. Cheaper + simpler than N cron rows.

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PAYLOAD_API_URL = Deno.env.get('PAYLOAD_API_URL')!;
const INTERNAL_SECRET = Deno.env.get('SEND_NOTIFICATION_SECRET');

type TriggerConditions = {
  inactiveDays?: number;
  maxCoinBalance?: number;
  minCoinBalance?: number;
  vipState?: 'any' | 'active' | 'inactive';
  vipExpiresInDays?: number;
  noCheckInToday?: boolean;
  hasIncompleteDrama?: boolean;
  // Stage 5 additions:
  streakMinDays?: number;          // user has an active check-in streak ≥ N days
  activeCampaignRequired?: boolean; // only fires when at least one Payload Campaign is active (now ∈ [starts_at, ends_at])
};

type TemplateDoc = {
  id: string;
  key: string;
  kind: string;
  active: boolean;
  trigger: {
    mode: 'manual' | 'scheduled' | 'event';
    cadence?: 'hourly' | 'daily' | 'weekly';
    // `hourUtc` is the historical name; interpreted as device-local hour
    // since the device-time migration. Kept this name for DB back-compat.
    hourUtc?: number;
    minuteLocal?: string;
    dayOfWeek?: string;
    cooldownHours?: number;
    maxRecipientsPerRun?: number;
    conditions?: TriggerConditions;
  };
};

type RunSummary = {
  nowUtc: string;
  hour: number;
  dayOfWeek: number;
  evaluated: number;
  dispatched: Array<{
    key: string;
    matched: number;
    sent: number;
    failed: number;
    skippedByCooldown: number;
    cappedAt?: number;
  }>;
};

serve(async (req) => {
  // Supabase's edge gateway enforces JWT verification on every incoming
  // request (verify_jwt defaults to true for this function), so any POST
  // reaching this function body has already been authenticated with a
  // valid Bearer token — cron sends SERVICE_ROLE_KEY, admin tools send
  // their own JWT. No need for an additional x-internal-secret check:
  // that was 403-ing every cron tick (cron doesn't send the header) and
  // silently breaking all scheduled push dispatch.
  if (req.method !== 'POST' && req.method !== 'GET') {
    return json({ error: 'method_not_allowed' }, 405);
  }

  // --- Dry-run mode (admin "Simulate" button) -----------------------------
  // GET or POST with ?dryRun=1&templateKey=X evaluates ONE scheduled template
  // and returns match + cooldown counts WITHOUT sending or writing anything.
  // Ignores the hour/dayOfWeek gate so admins can preview any time.
  const url = new URL(req.url);
  if (url.searchParams.get('dryRun') === '1') {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    return json(await dryRunEvaluate(admin, url.searchParams.get('templateKey')));
  }

  const now = new Date();
  const hour = now.getUTCHours();
  const dayOfWeek = now.getUTCDay(); // 0 = Sunday

  const summary: RunSummary = {
    nowUtc: now.toISOString(),
    hour,
    dayOfWeek,
    evaluated: 0,
    dispatched: [],
  };

  // --- 1. Fetch all active scheduled templates ---
  const tplRes = await fetch(
    `${PAYLOAD_API_URL}/api/notification-templates?where[active][equals]=true&where[trigger.mode][equals]=scheduled&limit=200&depth=0`,
  );
  if (!tplRes.ok) return json({ error: 'template_fetch_failed', status: tplRes.status }, 502);
  const tplJson = await tplRes.json();
  const templates = (tplJson.docs ?? []) as TemplateDoc[];
  summary.evaluated = templates.length;

  // --- 2. Templates are no longer time-gated here — the device-local
  // matching happens per-user in findMatchingUsers (SQL filters on
  // profiles.timezone + hour/minute). Hourly cadence still fires every
  // 15-min tick, daily/weekly filter users whose local clock currently
  // reads the template's localHour:localMinute.
  // We keep dayOfWeek at the template level only for weekly cadence —
  // the day is server-side (UTC) rather than per-user; good enough for
  // launch, revisit if users near the dateline complain.
  const due = templates.filter((t) => {
    const cadence = t.trigger?.cadence ?? 'daily';
    if (cadence === 'hourly') return true;
    if (cadence === 'daily') return true;
    if (cadence === 'weekly') {
      return String(dayOfWeek) === (t.trigger.dayOfWeek ?? '1');
    }
    return false;
  });

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  // Fetch a global trending drama once per run so any scheduled template that
  // uses {{dramaTitle}} / {{dramaId}} / {{sourceTitle}} gets real text instead
  // of raw braces on the device. Per-recipient personalisation is a bigger
  // change (would require dispatching one call per user); this is the
  // minimum to stop raw placeholders ever reaching the notification shade.
  const trending = await fetchTrendingDrama();
  // Pull the first-day coin reward from the Payload MonetizationSettings
  // global so push copy like "Your {{coins}} daily coins are ready" stays
  // in sync with the actual reward curve ops configured. One fetch per run,
  // reused across every template dispatched in this tick.
  const dailyCheckInCoins = await fetchDailyCheckInCoins();
  // Count dramas released in the last 14 days so comeback_bonus and other
  // {{newDramaCount}} placeholders render a real number instead of the
  // hardcoded default. One fetch per run, shared across all recipients.
  const newDramaCount = await fetchNewDramaCount();

  for (const tpl of due) {
    const result = {
      key: tpl.key,
      matched: 0,
      sent: 0,
      failed: 0,
      skippedByCooldown: 0,
    } as RunSummary['dispatched'][number];

    try {
      // --- Pre-check: template-wide gate (not user-specific) ---
      // activeCampaignRequired short-circuits the whole template if no campaign
      // is live. Cheap read, protects against spamming users during off-promo
      // windows for templates like coin_flash_sale / weekend_free_unlock.
      if (tpl.trigger?.conditions?.activeCampaignRequired) {
        const hasActive = await anyActiveCampaign(admin);
        if (!hasActive) {
          (result as any).reason = 'no_active_campaign';
          summary.dispatched.push(result);
          continue;
        }
      }

      // --- 3. Resolve candidate user_ids from conditions + device-local
      // time gate. Hourly cadence passes null (fires every tick regardless
      // of clock); daily/weekly pass the configured hour+minute so only
      // users in matching timezones get picked up this tick.
      const cadence = tpl.trigger?.cadence ?? 'daily';
      const gate: TimeGate | null = cadence === 'hourly'
        ? null
        : {
            hour: tpl.trigger?.hourUtc ?? 18,
            minute: Number(tpl.trigger?.minuteLocal ?? '0') || 0,
          };
      const candidates = await findMatchingUsers(admin, tpl.trigger?.conditions ?? {}, gate);
      result.matched = candidates.length;

      // --- 4. Apply cooldown filter ---
      const cooldownHours = Math.max(0, tpl.trigger?.cooldownHours ?? 24);
      const eligible = await filterByCooldown(admin, candidates, tpl.key, cooldownHours);
      result.skippedByCooldown = candidates.length - eligible.length;

      // --- 5. Cap for safety ---
      const cap = Math.max(1, tpl.trigger?.maxRecipientsPerRun ?? 10000);
      const toSend = eligible.slice(0, cap);
      if (eligible.length > cap) result.cappedAt = cap;

      if (toSend.length === 0) {
        summary.dispatched.push(result);
        continue;
      }

      // --- 6. Dispatch via send-notification ---
      // Templates whose body/target references per-user state need a dispatch
      // loop — each recipient's drama/episode/streak differs. Two per-user
      // inputs are supported today:
      //   - hasIncompleteDrama → {drama_title}, {drama_id}, {episode_number}
      //   - streakMinDays      → {streakDays}, {streak_days}
      // A template can set either or both; we merge the resolved maps so a
      // single loop handles every combination. Everything else stays on the
      // batched path (one send-notification call for all recipients).
      const wantsIncompleteDrama = Boolean(tpl.trigger?.conditions?.hasIncompleteDrama);
      const streakMin = tpl.trigger?.conditions?.streakMinDays;
      const wantsStreakDays = typeof streakMin === 'number' && streakMin > 0;
      if (wantsIncompleteDrama || wantsStreakDays) {
        const continueWatching = wantsIncompleteDrama
          ? await resolvePerUserContinueWatching(admin, toSend)
          : null;
        const streakByUser = wantsStreakDays
          ? await resolvePerUserStreakDays(admin, toSend)
          : null;
        for (const userId of toSend) {
          const cwData = continueWatching?.get(userId);
          const streakData = streakByUser?.get(userId);
          // Skip if required per-user data is missing between filter + dispatch.
          if (wantsIncompleteDrama && !cwData) continue;
          if (wantsStreakDays && !streakData) continue;
          const res = await invokeSendNotification({
            templateKey: tpl.key,
            recipients: [userId],
            triggeredByAdmin: 'cron:eval-notification-triggers',
            data: {
              ...buildTemplateData(tpl, trending, dailyCheckInCoins, newDramaCount),
              ...(cwData ?? {}),
              ...(streakData ?? {}),
            },
          });
          result.sent += res.sent ?? 0;
          result.failed += res.failed ?? 0;
        }
      } else {
        const dispatchRes = await invokeSendNotification({
          templateKey: tpl.key,
          recipients: toSend,
          triggeredByAdmin: 'cron:eval-notification-triggers',
          data: buildTemplateData(tpl, trending, dailyCheckInCoins, newDramaCount),
        });
        result.sent = dispatchRes.sent ?? 0;
        result.failed = dispatchRes.failed ?? 0;
      }

      // --- 7. Mark the template as fired so admins can see freshness ---
      await stampLastFired(admin, tpl.id, result.sent);
    } catch (e: any) {
      console.error('template_dispatch_failed', { key: tpl.key, error: e?.message });
    }

    summary.dispatched.push(result);
  }

  return json(summary);
});

/**
 * Dry-run: fetch ONE template by key, resolve candidates, apply cooldown, but
 * do NOT dispatch. Lets the admin "Simulate" button answer "how many users
 * would this reach right now?" without burning deliveries.
 */
async function dryRunEvaluate(admin: any, templateKey: string | null): Promise<unknown> {
  if (!templateKey) return { error: 'templateKey required' };
  const tplRes = await fetch(
    `${PAYLOAD_API_URL}/api/notification-templates?where[key][equals]=${encodeURIComponent(templateKey)}&limit=1&depth=0`,
  );
  if (!tplRes.ok) return { error: 'template_fetch_failed', status: tplRes.status };
  const tplJson = await tplRes.json();
  const tpl = (tplJson.docs ?? [])[0] as TemplateDoc | undefined;
  if (!tpl) return { error: 'template_not_found', templateKey };

  if (tpl.trigger?.mode !== 'scheduled') {
    return {
      templateKey,
      mode: tpl.trigger?.mode,
      note: 'Simulation only runs for scheduled templates. Event templates need a real payload; manual never auto-fires.',
    };
  }

  const activeCampaignRequired = tpl.trigger?.conditions?.activeCampaignRequired;
  const campaignActive = activeCampaignRequired ? await anyActiveCampaign(admin) : true;

  const candidates = await findMatchingUsers(admin, tpl.trigger?.conditions ?? {});
  const cooldownHours = Math.max(0, tpl.trigger?.cooldownHours ?? 24);
  const eligible = await filterByCooldown(admin, candidates, tpl.key, cooldownHours);
  const cap = Math.max(1, tpl.trigger?.maxRecipientsPerRun ?? 10000);

  return {
    templateKey,
    mode: tpl.trigger?.mode,
    cadence: tpl.trigger?.cadence,
    cooldownHours,
    activeCampaignRequired: Boolean(activeCampaignRequired),
    campaignActiveNow: campaignActive,
    candidates: candidates.length,
    eligibleAfterCooldown: eligible.length,
    wouldSend: Math.min(eligible.length, cap),
    cappedAt: eligible.length > cap ? cap : null,
    note: activeCampaignRequired && !campaignActive
      ? 'Would skip: activeCampaignRequired is on and no campaign is live right now.'
      : undefined,
  };
}

/** Write back trigger_last_fired_at + trigger_last_dispatch_count so the
 *  Payload admin page can show when each template last ran + how many pushes
 *  it sent on that run. Fire-and-forget by design: never fail the run just
 *  because the metadata write failed. */
async function stampLastFired(admin: any, templateId: string, sent: number) {
  try {
    // RPC hops into the payload schema (PostgREST only exposes `public`).
    await admin.rpc('notification_template_stamp_fired', {
      tpl_id: Number(templateId),
      sent_count: sent,
    });
  } catch (e: any) {
    console.warn('stamp_last_fired_failed', { templateId, error: e?.message });
  }
}

/** Cheap existence probe — one row is enough to short-circuit. */
/**
 * Current hour + minute in a given IANA timezone, using Intl.
 * Returns null for invalid timezones (which happens when profiles.timezone
 * has garbage — we skip those users rather than send at the wrong time).
 */
function localHourMinute(tz: string): { hour: number; minute: number } | null {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const hour = Number(parts.find((p) => p.type === 'hour')?.value);
    const minute = Number(parts.find((p) => p.type === 'minute')?.value);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    return { hour, minute };
  } catch {
    return null;
  }
}

async function anyActiveCampaign(admin: any): Promise<boolean> {
  const { data, error } = await admin.rpc('notification_any_active_campaign');
  if (error) {
    console.warn('any_active_campaign_check_failed', { error: error.message });
    return false;
  }
  return Boolean(data);
}

// --- Condition evaluators -------------------------------------------------

/**
 * Walk the active user base and return IDs matching every provided condition.
 * All conditions AND together. Empty conditions → everyone with a push token.
 *
 * Uses per-condition targeted queries so we don't load the whole user table
 * into memory — the first (most selective) condition narrows the set, and
 * subsequent ones intersect.
 */
type TimeGate = { hour: number; minute: number };

async function findMatchingUsers(
  admin: any,
  c: TriggerConditions,
  timeGate: TimeGate | null = null,
): Promise<string[]> {
  // Start with everyone who has a push token.
  let userIds = new Set<string>();
  {
    const { data } = await admin
      .from('user_devices')
      .select('user_id')
      .not('expo_push_token', 'is', null);
    for (const r of data ?? []) userIds.add(r.user_id);
  }
  if (userIds.size === 0) return [];

  // --- Device-local time gate ---
  // Convert the current UTC moment into each user's own time zone via
  // `profiles.timezone` (IANA name, default 'UTC'). Keep users whose
  // local clock reads timeGate.hour:timeGate.minute within a ±7-min
  // window so the quarter-hour cron tick catches them even if their
  // device clock skews a bit. Falls back to UTC for users with no tz
  // set (so existing users still match until the next mobile sync).
  if (timeGate) {
    const { data } = await admin
      .from('profiles')
      .select('id, timezone')
      .in('id', Array.from(userIds));
    const keep = new Set<string>();
    const tgtMinutes = timeGate.hour * 60 + timeGate.minute;
    for (const row of data ?? []) {
      const tz = row.timezone || 'UTC';
      const local = localHourMinute(tz);
      if (local == null) continue;
      const localMinutes = local.hour * 60 + local.minute;
      // ±7 minutes so a 15-minute cron can hit :00/:15/:30/:45 reliably.
      const diff = Math.abs(localMinutes - tgtMinutes);
      const wrapped = Math.min(diff, 1440 - diff);
      if (wrapped <= 7) keep.add(row.id);
    }
    userIds = new Set([...userIds].filter((u) => keep.has(u)));
    if (userIds.size === 0) return [];
  }

  // --- Coin balance ---
  if (typeof c.maxCoinBalance === 'number' || typeof c.minCoinBalance === 'number') {
    let q = admin.from('coin_wallets').select('user_id, balance').in('user_id', Array.from(userIds));
    if (typeof c.maxCoinBalance === 'number') q = q.lte('balance', c.maxCoinBalance);
    if (typeof c.minCoinBalance === 'number') q = q.gte('balance', c.minCoinBalance);
    const { data } = await q;
    const keep = new Set((data ?? []).map((r: any) => r.user_id));
    userIds = new Set([...userIds].filter((u) => keep.has(u)));
    if (userIds.size === 0) return [];
  }

  // --- VIP state ---
  if ((c.vipState && c.vipState !== 'any') || typeof c.vipExpiresInDays === 'number') {
    const { data } = await admin
      .from('profiles')
      .select('id, is_vip, vip_expires_at')
      .in('id', Array.from(userIds));
    const now = Date.now();
    const keep = new Set<string>();
    for (const row of data ?? []) {
      const isVipActive = row.is_vip && (!row.vip_expires_at || new Date(row.vip_expires_at).getTime() > now);
      if (c.vipState === 'active' && !isVipActive) continue;
      if (c.vipState === 'inactive' && isVipActive) continue;
      if (typeof c.vipExpiresInDays === 'number') {
        if (!row.vip_expires_at) continue;
        const daysLeft = (new Date(row.vip_expires_at).getTime() - now) / 86_400_000;
        if (daysLeft < 0 || daysLeft > c.vipExpiresInDays) continue;
      }
      keep.add(row.id);
    }
    userIds = new Set([...userIds].filter((u) => keep.has(u)));
    if (userIds.size === 0) return [];
  }

  // --- Inactivity (no playback events in last N days) ---
  if (typeof c.inactiveDays === 'number' && c.inactiveDays > 0) {
    const cutoff = new Date(Date.now() - c.inactiveDays * 86_400_000).toISOString();
    const { data } = await admin
      .from('playback_events')
      .select('user_id')
      .in('user_id', Array.from(userIds))
      .gte('created_at', cutoff);
    const recent = new Set((data ?? []).map((r: any) => r.user_id));
    userIds = new Set([...userIds].filter((u) => !recent.has(u)));
    if (userIds.size === 0) return [];
  }

  // --- No check-in today ---
  if (c.noCheckInToday) {
    const todayIso = new Date(new Date().toISOString().slice(0, 10)).toISOString();
    const { data } = await admin
      .from('daily_check_ins')
      .select('user_id, last_claim_date')
      .in('user_id', Array.from(userIds))
      .gte('last_claim_date', todayIso.slice(0, 10));
    const claimed = new Set((data ?? []).map((r: any) => r.user_id));
    userIds = new Set([...userIds].filter((u) => !claimed.has(u)));
    if (userIds.size === 0) return [];
  }

  // --- Has incomplete drama ---
  if (c.hasIncompleteDrama) {
    const { data } = await admin
      .from('watch_history')
      .select('user_id')
      .in('user_id', Array.from(userIds))
      .eq('completed', false)
      .gt('progress_seconds', 0);
    const keep = new Set((data ?? []).map((r: any) => r.user_id));
    userIds = new Set([...userIds].filter((u) => keep.has(u)));
    if (userIds.size === 0) return [];
  }

  // --- Active check-in streak of N+ days (streak_at_risk gate) ---
  // Only hit users who actually HAVE a streak worth losing — otherwise
  // "streak at risk" becomes just another nag for lapsed users.
  if (typeof c.streakMinDays === 'number' && c.streakMinDays > 0) {
    const { data } = await admin
      .from('daily_check_ins')
      .select('user_id, streak')
      .in('user_id', Array.from(userIds))
      .gte('streak', c.streakMinDays);
    const keep = new Set((data ?? []).map((r: any) => r.user_id));
    userIds = new Set([...userIds].filter((u) => keep.has(u)));
  }

  return Array.from(userIds);
}

// --- Cooldown ------------------------------------------------------------

/**
 * Remove users who've received THIS template within the cooldown window.
 * Prevents the "you got the same push twice" problem — especially important
 * for hourly cadence templates.
 */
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

// --- Dispatcher ----------------------------------------------------------

async function invokeSendNotification(body: {
  templateKey: string;
  recipients: string[];
  triggeredByAdmin: string;
  data?: Record<string, unknown>;
}): Promise<{ sent?: number; failed?: number }> {
  const projectRefMatch = SUPABASE_URL.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/);
  const projectRef = projectRefMatch?.[1];
  if (!projectRef) throw new Error('bad_supabase_url');
  const url = `https://${projectRef}.functions.supabase.co/send-notification`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // Supabase's edge gateway enforces JWT verification on every incoming
      // request *before* the function body runs, unless `verify_jwt = false`
      // is set in config.toml. Without the Authorization header below, the
      // gateway returns 401 "UNAUTHORIZED_NO_AUTH_HEADER" and the function
      // never executes — silently burning every cron tick. Service role
      // key is appropriate here: this is a server-to-server call where we
      // need permission to send on any user's behalf.
      'Authorization': `Bearer ${SERVICE_ROLE}`,
      'x-internal-secret': INTERNAL_SECRET ?? '',
    },
    body: JSON.stringify({
      templateKey: body.templateKey,
      recipients: body.recipients,
      triggeredByAdmin: body.triggeredByAdmin,
      data: body.data,
      // Automated runs respect user notification_preferences; cooldown is
      // handled upstream so we don't need bypassPreferences/skipInbox here.
    }),
  });
  if (!res.ok) throw new Error(`send_notification_${res.status}`);
  return await res.json().catch(() => ({}));
}

type TrendingDrama = { id: string; title: string; tagline?: string } | null;

/**
 * Fetch one trending drama from Payload. Preference order:
 *   featured=true  →  most recent release  →  any published.
 * Used to supply default values for {{dramaTitle}} / {{dramaId}} in scheduled
 * templates that would otherwise render raw braces to the user.
 */
async function fetchTrendingDrama(): Promise<TrendingDrama> {
  const tries = [
    `${PAYLOAD_API_URL}/api/dramas?where[status][equals]=published&where[featured][equals]=true&sort=-updatedAt&limit=1&depth=0`,
    `${PAYLOAD_API_URL}/api/dramas?where[status][equals]=published&sort=-releaseDate&limit=1&depth=0`,
  ];
  for (const url of tries) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const json = await res.json();
      const d = json?.docs?.[0];
      if (d?.id && d?.title) {
        return { id: String(d.id), title: String(d.title), tagline: d.synopsis };
      }
    } catch {
      // try next
    }
  }
  return null;
}

/**
 * Pull the current Day-1 daily check-in reward from the Payload
 * MonetizationSettings global so the `{{coins}}` placeholder in
 * daily_checkin_reminder (and similar) reflects whatever ops set in the
 * admin UI — no deploy needed when they tune the curve.
 *
 * Why Day 1 and not the running max: these pushes nudge a lapsed user to
 * COME check in. Without per-user streak lookup we'd be lying if we showed
 * "80 coins" (Day 7) when the user has broken their streak and is back at
 * Day 1. Day 1 is both the common case and the honest number.
 *
 * Silent fallback to 10 if the global fetch fails — matches the field's
 * default value in Filmx-cms/.../MonetizationSettings.ts.
 */
async function fetchDailyCheckInCoins(): Promise<number> {
  try {
    const res = await fetch(
      `${PAYLOAD_API_URL}/api/globals/monetization-settings?depth=0`,
    );
    if (!res.ok) return 10;
    const json = await res.json();
    const n = Number(json?.dailyCheckInReward1);
    return Number.isFinite(n) && n > 0 ? n : 10;
  } catch {
    return 10;
  }
}

/**
 * How many dramas have been released in the last 14 days. Powers the
 * {{newDramaCount}} placeholder used by comeback_bonus-style copy
 * ("5 new dramas since you were last here").
 *
 * Uses Payload's totalDocs instead of pulling the rows — limit=1 is enough to
 * get the count. Falls back to 5 on any failure or if the window is empty so
 * the push never ships "0 new dramas".
 */
async function fetchNewDramaCount(): Promise<number> {
  try {
    const cutoff = new Date(Date.now() - 14 * 86_400_000).toISOString();
    const url = `${PAYLOAD_API_URL}/api/dramas?where[status][equals]=published&where[releaseDate][greater_than]=${encodeURIComponent(cutoff)}&limit=1&depth=0`;
    const res = await fetch(url);
    if (!res.ok) return 5;
    const json = await res.json();
    const n = Number(json?.totalDocs);
    return Number.isFinite(n) && n > 0 ? n : 5;
  } catch {
    return 5;
  }
}

/**
 * Build the placeholder data payload for a scheduled template. Only populated
 * for templates that reference drama fields; others get no data so render()
 * passes through unchanged.
 */
/**
 * For templates whose body/target references each user's own in-progress drama
 * (hasIncompleteDrama condition), build a per-user data map — most recent
 * incomplete watch_history row per user, joined with the drama's title fetched
 * from Payload. The dispatch loop then calls send-notification once per user
 * with the matching data, so {drama_title} / {drama_id} / {episode_number}
 * substitute to that user's actual watch history.
 *
 * Returns Map<userId, { dramaId, drama_id, dramaTitle, drama_title,
 *                       episodeNumber, episode_number }>.
 */
async function resolvePerUserContinueWatching(
  admin: any,
  userIds: string[],
): Promise<Map<string, Record<string, unknown>>> {
  const result = new Map<string, Record<string, unknown>>();
  if (userIds.length === 0) return result;

  // Most recent incomplete watch_history row per user, picked in SQL via a
  // window function so we only materialise one row per user instead of
  // sorting on the Edge side.
  const { data: rows } = await admin
    .from('watch_history')
    .select('user_id, drama_id, episode_number, last_watched_at, completed')
    .in('user_id', userIds)
    .eq('completed', false)
    .order('last_watched_at', { ascending: false });
  if (!rows || rows.length === 0) return result;

  // De-dupe to the FIRST row per user (ordered desc, so most recent wins).
  const perUserWatch = new Map<string, { dramaId: string; episodeNumber: number }>();
  for (const row of rows as any[]) {
    if (perUserWatch.has(row.user_id)) continue;
    perUserWatch.set(row.user_id, {
      dramaId: String(row.drama_id),
      episodeNumber: Number(row.episode_number ?? 1),
    });
  }

  // Resolve drama titles via Payload. One `where[id][in]` request fetches
  // all distinct drama ids in a single round-trip.
  const dramaIds = Array.from(new Set(Array.from(perUserWatch.values()).map((v) => v.dramaId)));
  if (dramaIds.length === 0) return result;
  const titleById = new Map<string, string>();
  try {
    const url = `${PAYLOAD_API_URL}/api/dramas?where[id][in]=${dramaIds.map(encodeURIComponent).join(',')}&limit=${dramaIds.length}&depth=0`;
    const res = await fetch(url);
    if (res.ok) {
      const json = await res.json();
      for (const d of (json.docs ?? []) as any[]) {
        if (d?.id && d?.title) titleById.set(String(d.id), String(d.title));
      }
    }
  } catch {
    // If the title fetch fails, we'll still send with the id (body may render
    // oddly but the deep link still works).
  }

  for (const [userId, w] of perUserWatch.entries()) {
    const title = titleById.get(w.dramaId) ?? '';
    result.set(userId, {
      dramaId: w.dramaId,
      drama_id: w.dramaId,
      dramaTitle: title,
      drama_title: title,
      episodeNumber: w.episodeNumber,
      episode_number: w.episodeNumber,
    });
  }
  return result;
}

/**
 * For templates whose copy references the recipient's actual check-in streak
 * (streakMinDays condition — currently `streak_at_risk`), look up each user's
 * `daily_check_ins.streak` in one query and return a per-user data map. The
 * dispatch loop then sends each push with the real number substituted into
 * {{streakDays}} / {{streak_days}} instead of the base default of 1.
 */
async function resolvePerUserStreakDays(
  admin: any,
  userIds: string[],
): Promise<Map<string, Record<string, unknown>>> {
  const result = new Map<string, Record<string, unknown>>();
  if (userIds.length === 0) return result;
  const { data } = await admin
    .from('daily_check_ins')
    .select('user_id, streak')
    .in('user_id', userIds);
  for (const row of (data ?? []) as any[]) {
    const streak = Number(row.streak);
    if (!Number.isFinite(streak) || streak <= 0) continue;
    result.set(row.user_id, { streakDays: streak, streak_days: streak });
  }
  return result;
}

function buildTemplateData(
  tpl: TemplateDoc,
  trending: TrendingDrama,
  dailyCheckInCoins: number,
  newDramaCount: number,
): Record<string, unknown> | undefined {
  // Defaults for every scheduled template. Must ALWAYS return an object so
  // `render()` doesn't bail at its `if (!data) return template` guard and
  // ship raw `{{coins}}` / `{{streakDays}}` placeholders to the device.
  //
  // These are sensible platform-wide values that work for every recipient;
  // per-user personalization (actual streak day, actual reward) would need
  // a per-user dispatch loop like continue_watching has — not worth it yet
  // for the numeric nudges below. `coins` is the current Day-1 reward from
  // MonetizationSettings, live-updated by ops without redeploying.
  const base: Record<string, unknown> = {
    coins: dailyCheckInCoins,
    count: 1,
    streakDays: 1,
    streak_days: 1,
    newDramaCount,
    new_drama_count: newDramaCount,
    bonusPct: 20,
    bonus_pct: 20,
    hours: 24,
    days: 7,
    episodeCount: 1,
    episode_count: 1,
    totalEpisodes: 60,
    total_episodes: 60,
    appName: 'Origin Max',
    app_name: 'Origin Max',
  };

  const KEYS_WITH_DRAMA = new Set([
    'drama_trending',
    'drama_recommended',
    'drama_waiting',
    'continue_watching',
    'one_more_episode',
  ]);
  if (!trending || !KEYS_WITH_DRAMA.has(tpl.key)) return base;
  return {
    ...base,
    dramaTitle: trending.title,
    drama_title: trending.title, // snake alias — render() tolerates both
    dramaId: trending.id,
    drama_id: trending.id,
    tagline: trending.tagline ?? '',
    // sourceTitle is used by drama_recommended — reuse the trending title so
    // the sentence still reads naturally ("picked because you watched X").
    sourceTitle: trending.title,
    source_title: trending.title,
    // continue_watching references episodeNumber — default to 1 so the copy
    // reads "Ep 1" rather than "Ep {{episodeNumber}}".
    episodeNumber: 1,
    episode_number: 1,
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
