// Mobile → CMS pipe for the long-press "Reason for disliking" sheet.
// Posts into the Payload `content-reports` collection so support can see
// signal next to moderation reports in /admin/collections/content-reports.

import { payload, PayloadError } from '@/lib/payload';
import { getSession, getProviderIdentity } from '@/services/auth';
import { getProfile } from '@/services/user';

export type DislikeReason =
  | 'not_interested'
  | 'not_interested_in_tag'
  | 'dislike_cast'
  | 'already_watched';

export const submitContentReport = async (params: {
  dramaId: string;
  episodeId?: string;
  reason: DislikeReason;
  notes?: string;
}): Promise<void> => {
  const session = await getSession();
  if (!session) throw new Error('Sign in to send feedback.');
  // The Profile screen reads `display_name` from the Supabase `profiles`
  // table, so use the same source here to keep the admin label in sync.
  const [profile, identity] = await Promise.all([
    getProfile(session.userId).catch(() => null),
    getProviderIdentity().catch(() => ({ name: null, avatarUrl: null })),
  ]);

  const drama = Number(params.dramaId);
  const episode = params.episodeId ? Number(params.episodeId) : undefined;

  const emailLocalPart = session.email ? session.email.split('@')[0] : null;
  const reporterName =
    profile?.display_name?.trim() || identity.name || emailLocalPart;

  // Snapshot name + email alongside the Supabase UUID so support can read
  // the reporter column even if the `app-users` lookup on the CMS misses.
  const body = {
    reporterUserId: session.userId,
    ...(session.email ? { reporterEmail: session.email } : {}),
    ...(reporterName ? { reporterName } : {}),
    drama: Number.isFinite(drama) ? drama : params.dramaId,
    ...(episode && Number.isFinite(episode) ? { episode } : {}),
    reason: params.reason,
    ...(params.notes ? { notes: params.notes } : {}),
  };
  console.log('[contentReports] POST /api/content-reports', JSON.stringify(body));
  try {
    await payload.create('content-reports', body);
  } catch (e: any) {
    // Payload wraps validation failures in { errors: [{ message, field }] }.
    // Surface the first field message so the UI can tell the user what
    // Payload rejected instead of just "Payload 400 on /api/content-reports".
    if (e instanceof PayloadError) {
      const body = e.body as {
        errors?: { message?: string; field?: string; data?: unknown; name?: string }[];
        message?: string;
      } | undefined;
      const first = body?.errors?.[0];
      const detail = first?.message || body?.message || e.message;
      // JSON.stringify flattens Metro's `[Object]` truncation so we can see
      // exactly which field+value Payload rejected (value vs allowed options).
      console.warn(
        '[contentReports] Payload rejected submission',
        e.status,
        JSON.stringify(body, null, 2),
      );
      throw new Error(detail);
    }
    throw e;
  }
};
