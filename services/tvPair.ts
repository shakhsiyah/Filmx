// TV-only pairing client. The TV calls `startTvPair()` on mount to get a
// 6-char code + a poll token, displays the code, and polls `pollTvPair()`
// every ~3 s until the server returns tokens (or an expiry). On success the
// TV calls `applyPairedSession()` which installs the mobile user's Supabase
// session locally via `supabase.auth.setSession(...)`.

import { env, isPayloadConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import { Platform } from 'react-native';

export type StartTvPair = {
  code: string;
  pollToken: string;
  expiresAt: string;
  activateUrl: string;
};

type PollResult =
  | { status: 'pending' }
  | { status: 'claimed'; accessToken: string; refreshToken: string; userId: string }
  | { status: 'expired' };

const deviceHint = (): string => {
  if (Platform.OS === 'ios') return 'Apple TV';
  if (Platform.OS === 'android') return 'Android TV';
  return 'TV';
};

const baseUrl = (): string => {
  if (!isPayloadConfigured()) throw new Error('App not configured for TV pairing.');
  return env.payloadBaseUrl!.replace(/\/$/, '');
};

export const startTvPair = async (): Promise<StartTvPair> => {
  const res = await fetch(`${baseUrl()}/api/tv-pair/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ deviceHint: deviceHint() }),
  });
  if (!res.ok) throw new Error(`Could not start TV pair (${res.status}).`);
  return res.json();
};

export const pollTvPair = async (pollToken: string): Promise<PollResult> => {
  const res = await fetch(
    `${baseUrl()}/api/tv-pair/poll?token=${encodeURIComponent(pollToken)}`,
    { headers: { Accept: 'application/json' } },
  );
  if (res.status === 204) return { status: 'pending' };
  if (res.status === 410) return { status: 'expired' };
  if (!res.ok) throw new Error(`Poll failed (${res.status}).`);
  const json = await res.json();
  return {
    status: 'claimed',
    accessToken: json.accessToken,
    refreshToken: json.refreshToken,
    userId: json.userId,
  };
};

/**
 * Install a Supabase session returned by /api/tv-pair/poll. After this call,
 * `getSession()` returns the paired user's session and the TV app reacts
 * identically to any other sign-in.
 */
export const applyPairedSession = async (
  accessToken: string,
  refreshToken: string,
): Promise<void> => {
  const { error } = await supabase().auth.setSession({
    access_token: accessToken,
    refresh_token: refreshToken,
  });
  if (error) throw error;
};
