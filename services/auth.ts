import { supabase, getSupabase } from '@/lib/supabase';
import { shouldUseMock, env } from '@/lib/env';

// Build the Edge Functions base URL from the Supabase URL. Standard Supabase
// pattern: project-ref.supabase.co → project-ref.functions.supabase.co.
const functionsBaseUrl = (): string => {
  const url = env.supabaseUrl;
  if (!url) throw new Error('EXPO_PUBLIC_SUPABASE_URL not set');
  return url.replace('.supabase.co', '.functions.supabase.co').replace(/\/$/, '');
};

export type AuthSession = {
  userId: string;
  email: string | null;
  accessToken: string;
};

const mockSession: AuthSession = {
  userId: 'mock-user',
  email: 'reviewer@filmx.app',
  accessToken: 'mock',
};

export const getSession = async (): Promise<AuthSession | null> => {
  if (shouldUseMock()) return mockSession;
  const { data, error } = await supabase().auth.getSession();
  if (error || !data.session) return null;
  return {
    userId: data.session.user.id,
    email: data.session.user.email ?? null,
    accessToken: data.session.access_token,
  };
};

export const signInWithPassword = async (email: string, password: string): Promise<AuthSession> => {
  if (shouldUseMock()) return mockSession;
  const { data, error } = await supabase().auth.signInWithPassword({ email, password });
  if (error) throw error;
  return {
    userId: data.user.id,
    email: data.user.email ?? null,
    accessToken: data.session!.access_token,
  };
};

export const signUpWithPassword = async (email: string, password: string, displayName?: string): Promise<AuthSession> => {
  if (shouldUseMock()) return mockSession;
  const { data, error } = await supabase().auth.signUp({
    email,
    password,
    options: { data: { display_name: displayName } },
  });
  if (error) throw error;

  // If Supabase is configured with Confirm Email OFF, data.session is already
  // present and we return it. If Confirm Email is ON, signUp returns a user
  // without a session — fall back to signing in with the same credentials so
  // the user lands in the app immediately. Any sign-in error here surfaces
  // the real reason (e.g. "email not confirmed") instead of a vague failure.
  if (!data.session) {
    const signIn = await supabase().auth.signInWithPassword({ email, password });
    if (signIn.error) throw signIn.error;
    return {
      userId: signIn.data.user.id,
      email: signIn.data.user.email ?? null,
      accessToken: signIn.data.session!.access_token,
    };
  }

  return {
    userId: data.user!.id,
    email: data.user!.email ?? null,
    accessToken: data.session.access_token,
  };
};

export const signOut = async (): Promise<void> => {
  if (shouldUseMock()) return;
  await supabase().auth.signOut();
};

// Portable self-service password reset. Step 1: ask the server to email a
// reset link. Always resolves successfully — the server never leaks whether
// the email exists. Only throws on network error.
export const requestPasswordReset = async (email: string): Promise<void> => {
  if (shouldUseMock()) { await new Promise((r) => setTimeout(r, 300)); return; }
  const res = await fetch(`${functionsBaseUrl()}/password-reset-request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  if (!res.ok) throw new Error(`password-reset-request failed: ${res.status}`);
};

// Step 2: submit the email + 6-digit OTP + new password. Throws with
// { code: 'invalid_or_expired' | 'password_too_short' | ... } on expected
// validation failures so the UI can show a human-friendly message.
export const confirmPasswordReset = async (
  email: string,
  code: string,
  newPassword: string,
): Promise<void> => {
  if (shouldUseMock()) { await new Promise((r) => setTimeout(r, 300)); return; }
  const res = await fetch(`${functionsBaseUrl()}/password-reset-confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, code, newPassword }),
  });
  const body = await res.json().catch(() => ({} as any));
  if (!res.ok) {
    const err: any = new Error(body?.error ?? `password-reset-confirm failed: ${res.status}`);
    err.code = body?.error;
    err.minLength = body?.minLength;
    throw err;
  }
};

/**
 * Change the signed-in user's password. Re-authenticates with the current
 * password first — industry standard "prove you know the current secret
 * before changing it". Throws with code='wrong_password' if the current
 * password doesn't verify, or code='password_too_short' / 'same_password'
 * for validation failures.
 *
 * Only the two Supabase calls are provider-specific. When migrating,
 * swap them for the new provider's verify + update methods.
 */
export const changePassword = async (
  currentPassword: string,
  newPassword: string,
): Promise<void> => {
  if (shouldUseMock()) { await new Promise((r) => setTimeout(r, 300)); return; }

  if (newPassword.length < 8) {
    const err: any = new Error('password_too_short');
    err.code = 'password_too_short';
    err.minLength = 8;
    throw err;
  }
  if (currentPassword === newPassword) {
    const err: any = new Error('same_password');
    err.code = 'same_password';
    throw err;
  }

  const client = supabase();
  const { data: sessionData } = await client.auth.getSession();
  const email = sessionData?.session?.user?.email;
  if (!email) {
    const err: any = new Error('not_authenticated');
    err.code = 'not_authenticated';
    throw err;
  }

  // 1. Re-authenticate. ★ Supabase-specific ★
  const reauth = await client.auth.signInWithPassword({ email, password: currentPassword });
  if (reauth.error) {
    const err: any = new Error('wrong_password');
    err.code = 'wrong_password';
    throw err;
  }

  // 2. Update to the new password. ★ Supabase-specific ★
  const update = await client.auth.updateUser({ password: newPassword });
  if (update.error) {
    const err: any = new Error(update.error.message);
    err.code = 'update_failed';
    throw err;
  }
};

// Subscribe to auth state changes (session refresh, sign out from another device).
export const onAuthStateChange = (callback: (session: AuthSession | null) => void): (() => void) => {
  const client = getSupabase();
  if (!client) {
    callback(mockSession);
    return () => {};
  }
  const { data } = client.auth.onAuthStateChange((_event, session) => {
    callback(
      session
        ? {
            userId: session.user.id,
            email: session.user.email ?? null,
            accessToken: session.access_token,
          }
        : null,
    );
  });
  return () => data.subscription.unsubscribe();
};
