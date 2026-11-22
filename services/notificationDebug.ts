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
    console.log('\n── SCHEDULED ──────────────────────────────────────────────────────');
    const sorted = [...scheduled].sort(scheduleCompare);
    for (const t of sorted) {
      const schedule = describeSchedule(t);
      const due = isDueNow(t, hourUtc, dowUtc);
      const marker = due ? '⚡ DUE NOW' : '  ';
      const cond = compactConditions(t.trigger?.conditions);
      const last = t.lastFiredAt ? `last: ${shortTs(t.lastFiredAt)} (${t.lastDispatchCount ?? 0})` : 'last: never';
      console.log(`  ${marker} ${t.key.padEnd(26)} ${schedule.padEnd(22)} ${cond.padEnd(28)} ${last}`);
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

function isDueNow(t: Template, hourUtc: number, dowUtc: number): boolean {
  const c = t.trigger?.cadence;
  const h = t.trigger?.hourUtc;
  const dow = t.trigger?.dayOfWeek;
  if (c === 'hourly') return true;
  if (c === 'daily') return h === hourUtc;
  if (c === 'weekly') return h === hourUtc && String(dow) === String(dowUtc);
  return false;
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

// Sort scheduled templates in the order they actually fire through the day.
function scheduleCompare(a: Template, b: Template): number {
  const rank = (t: Template) => {
    const c = t.trigger?.cadence;
    if (c === 'hourly') return [0, 0, 0] as const;
    if (c === 'daily') return [1, t.trigger?.hourUtc ?? 0, 0] as const;
    if (c === 'weekly') return [2, Number(t.trigger?.dayOfWeek ?? 0), t.trigger?.hourUtc ?? 0] as const;
    return [3, 0, 0] as const;
  };
  const ra = rank(a);
  const rb = rank(b);
  for (let i = 0; i < 3; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
  return a.key.localeCompare(b.key);
}
