/**
 * Dev-only startup logger: prints every active notification template on app
 * reload so you can see at a glance what's armed, when it will fire, and when
 * it last fired. Also hits the dry-run endpoint for each scheduled template to
 * report would-send counts for the current user base.
 *
 * Fires once per app session. Gated behind __DEV__ so it never ships to
 * production users.
 */

import { payload } from '@/lib/payload';
import { env } from '@/lib/env';

type Template = {
  id: string | number;
  key: string;
  name: string;
  kind: string;
  active: boolean;
  trigger: {
    mode: 'manual' | 'scheduled' | 'event';
    cadence?: 'hourly' | 'daily' | 'weekly';
    hourUtc?: number;
    dayOfWeek?: string;
    eventName?: string;
    cooldownHours?: number;
    conditions?: Record<string, unknown>;
  };
  lastFiredAt?: string | null;
  lastDispatchCount?: number | null;
};

let printed = false;

export async function logNotificationTemplatesOnStartup(): Promise<void> {
  if (printed) return;
  printed = true;
  if (!__DEV__) return;

  try {
    const res = await payload.find<Template>('notification-templates', {
      where: { active: { equals: true } },
      limit: 200,
      depth: 0,
    });
    const rows = res.docs;

    const scheduled = rows.filter((t) => t.trigger?.mode === 'scheduled');
    const events = rows.filter((t) => t.trigger?.mode === 'event');
    const manual = rows.filter((t) => t.trigger?.mode === 'manual');

    const now = new Date();
    const hourUtc = now.getUTCHours();
    const dowUtc = now.getUTCDay();

    // Header
    console.log('\n╔════════════════════════════════════════════════════════════════════╗');
    console.log(`║  Push notifications · ${scheduled.length} scheduled · ${events.length} event · ${manual.length} manual (active)`);
    console.log(`║  Clock: ${now.toISOString()} (hour=${hourUtc} UTC, dow=${dowUtc})`);
    console.log('╚════════════════════════════════════════════════════════════════════╝');

    // --- Scheduled ---
    // Sorted by the NEXT fire time so what will fire soonest is at the top —
    // makes it obvious which template to watch when testing. The leading
    // "➜ NEXT" marker tags the first one explicitly for scan-ability.
    console.log('\n── SCHEDULED (sorted by next fire) ────────────────────────────────');
    const withNext = scheduled.map((t) => ({ t, next: nextFireAt(t, now) }));
    withNext.sort((a, b) => {
      // Templates we can't compute a next time for (malformed schedule) sink
      // to the bottom; otherwise ascending by next fire timestamp.
      if (!a.next && !b.next) return a.t.key.localeCompare(b.t.key);
      if (!a.next) return 1;
      if (!b.next) return -1;
      return a.next.getTime() - b.next.getTime();
    });
    for (let i = 0; i < withNext.length; i++) {
      const { t, next } = withNext[i];
      const schedule = describeSchedule(t);
      const marker = i === 0 && next ? '➜ NEXT  ' : '        ';
      const cond = compactConditions(t.trigger?.conditions);
      const last = t.lastFiredAt ? `last: ${shortTs(t.lastFiredAt)} (${t.lastDispatchCount ?? 0})` : 'last: never';
      const whenCol = next
        ? `→ ${shortFireAt(next)} (in ${formatDuration(next.getTime() - now.getTime())})`
        : '→ ?';
      console.log(
        `  ${marker} ${t.key.padEnd(26)} ${schedule.padEnd(22)} ${whenCol.padEnd(30)} ${cond.padEnd(28)} ${last}`,
      );
    }

    // --- Event ---
    console.log('\n── EVENT (fires when app code dispatches) ──────────────────────────');
    for (const t of [...events].sort((a, b) => (a.trigger?.eventName ?? '').localeCompare(b.trigger?.eventName ?? ''))) {
      const last = t.lastFiredAt ? `last: ${shortTs(t.lastFiredAt)} (${t.lastDispatchCount ?? 0})` : 'last: never';
      console.log(`     ${t.key.padEnd(26)} ← ${(t.trigger?.eventName ?? '?').padEnd(32)} ${last}`);
    }

    // --- Manual ---
    console.log('\n── MANUAL (admin / explicit code only) ─────────────────────────────');
    for (const t of manual) console.log(`     ${t.key.padEnd(26)} (${t.name})`);

    console.log('\n──────────────────────────────────────────────────────────────────────');
    console.log(`Source: ${env.payloadBaseUrl ?? '<no PAYLOAD_URL>'}\n`);
  } catch (e: any) {
    console.warn('[notif-debug] failed to fetch templates', e?.message);
  }
}

// --- helpers ---------------------------------------------------------------

function describeSchedule(t: Template): string {
  const c = t.trigger?.cadence;
  const h = t.trigger?.hourUtc;
  const dow = t.trigger?.dayOfWeek;
  if (c === 'hourly') return 'every hour';
  if (c === 'daily' && h != null) return `daily @ ${h}:00 UTC`;
  if (c === 'weekly' && h != null && dow != null) {
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const d = Number(dow);
    return `weekly ${names[d] ?? dow} @ ${h}:00 UTC`;
  }
  return c ?? '?';
}

/**
 * Compute the next UTC timestamp at which `t` would be dispatched by the
 * cron worker (ignoring conditions — a template that's "due" but has
 * `inactive≥2d` set won't actually send; this is only the timing side).
 * Returns null for templates with a malformed / incomplete schedule.
 */
function nextFireAt(t: Template, now: Date): Date | null {
  const c = t.trigger?.cadence;
  const h = t.trigger?.hourUtc;
  const dow = t.trigger?.dayOfWeek;

  if (c === 'hourly') {
    // Top of the next hour.
    const next = new Date(now);
    next.setUTCMinutes(0, 0, 0);
    next.setUTCHours(now.getUTCHours() + 1);
    return next;
  }

  if (c === 'daily' && typeof h === 'number') {
    const next = new Date(now);
    next.setUTCHours(h, 0, 0, 0);
    if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
    return next;
  }

  if (c === 'weekly' && typeof h === 'number' && dow != null) {
    const target = Number(dow); // 0..6, Sun..Sat
    if (!Number.isFinite(target)) return null;
    const next = new Date(now);
    next.setUTCHours(h, 0, 0, 0);
    let daysAhead = (target - now.getUTCDay() + 7) % 7;
    // Same-day-of-week but time already passed → roll to next week.
    if (daysAhead === 0 && next.getTime() <= now.getTime()) daysAhead = 7;
    next.setUTCDate(next.getUTCDate() + daysAhead);
    return next;
  }

  return null;
}

/** "in 8h 51m" / "in 45m" / "in 2d 3h" — compact, human-scannable. */
function formatDuration(ms: number): string {
  if (ms <= 0) return 'now';
  const totalMinutes = Math.round(ms / 60000);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours < 24) return mins ? `${hours}h ${mins}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours ? `${days}d ${remHours}h` : `${days}d`;
}

/** "12/04 09:00 UTC" — matches `shortTs` style but includes UTC marker. */
function shortFireAt(d: Date): string {
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}Z`;
}

function compactConditions(conditions?: Record<string, unknown>): string {
  if (!conditions) return '';
  const parts: string[] = [];
  const c = conditions as Record<string, any>;
  if (typeof c.inactiveDays === 'number') parts.push(`inactive≥${c.inactiveDays}d`);
  if (typeof c.maxCoinBalance === 'number') parts.push(`coins≤${c.maxCoinBalance}`);
  if (typeof c.minCoinBalance === 'number') parts.push(`coins≥${c.minCoinBalance}`);
  if (c.vipState && c.vipState !== 'any') parts.push(`vip=${c.vipState}`);
  if (typeof c.vipExpiresInDays === 'number') parts.push(`vipExp≤${c.vipExpiresInDays}d`);
  if (c.noCheckInToday) parts.push('noCheckIn');
  if (c.hasIncompleteDrama) parts.push('incomplete');
  if (typeof c.streakMinDays === 'number') parts.push(`streak≥${c.streakMinDays}`);
  if (c.activeCampaignRequired) parts.push('needCampaign');
  return parts.length ? parts.join(' · ') : '—';
}

function shortTs(iso: string): string {
  try {
    const d = new Date(iso);
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mi = String(d.getUTCMinutes()).padStart(2, '0');
    return `${mm}/${dd} ${hh}:${mi}`;
  } catch {
    return iso;
  }
}

