import { Platform } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import {
  GoogleSignin,
  statusCodes as googleStatusCodes,
} from '@react-native-google-signin/google-signin';
import {
  LoginManager as FBLoginManager,
  AuthenticationToken as FBAuthenticationToken,
  Settings as FBSettings,
} from 'react-native-fbsdk-next';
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

// Sign in with Apple. Supabase's signInWithIdToken creates a new user if the
// Apple account is unknown and signs in otherwise — same call handles both
// registration and login. Apple only returns the user's full name on the very
// first sign-in, so we persist it to user_metadata.display_name when present.
export const signInWithApple = async (): Promise<AuthSession> => {
  if (shouldUseMock()) return mockSession;
  if (Platform.OS !== 'ios') throw new Error('Apple Sign-In is only available on iOS.');

  const credential = await AppleAuthentication.signInAsync({
    requestedScopes: [
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
      AppleAuthentication.AppleAuthenticationScope.EMAIL,
    ],
  });

  const identityToken = credential.identityToken;
  if (!identityToken) throw new Error('Apple did not return an identity token.');

  const client = supabase();
  const { data, error } = await client.auth.signInWithIdToken({
    provider: 'apple',
    token: identityToken,
  });
  if (error) throw error;

  const fullName = credential.fullName;
  const displayName = [fullName?.givenName, fullName?.familyName].filter(Boolean).join(' ').trim();
  if (displayName && !data.user.user_metadata?.display_name) {
    await client.auth.updateUser({ data: { display_name: displayName } });
  }

  return {
    userId: data.user.id,
    email: data.user.email ?? credential.email ?? null,
    accessToken: data.session!.access_token,
  };
};

// Surface user-cancelled Apple Sign-In so callers can skip the error alert.
export const isAppleCancelError = (e: unknown): boolean => {
  const code = (e as { code?: string })?.code;
  return code === 'ERR_REQUEST_CANCELED' || code === 'ERR_CANCELED';
};

// Lazy, idempotent GoogleSignin.configure — safe to call on every sign-in.
let googleConfigured = false;
const ensureGoogleConfigured = (): void => {
  if (googleConfigured) return;
  if (!env.googleWebClientId) {
    throw new Error('EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID is not set.');
  }
  GoogleSignin.configure({
    webClientId: env.googleWebClientId,
    iosClientId: env.googleIosClientId,
  });
  googleConfigured = true;
};

// Sign in with Google. Same dynamic pattern as Apple — Supabase's
// signInWithIdToken registers the user on first sign-in and logs them in on
// return. Captures the Google-provided display name on first sign-in.
export const signInWithGoogle = async (): Promise<AuthSession> => {
  if (shouldUseMock()) return mockSession;
  ensureGoogleConfigured();

  if (Platform.OS === 'android') {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  }

  const result: any = await GoogleSignin.signIn();
  // google-signin v13+ returns { type: 'success' | 'cancelled', data? }.
  // Older versions returned the user object directly or threw on cancel.
  if (result?.type === 'cancelled') {
    const err: any = new Error('cancelled');
    err.code = googleStatusCodes.SIGN_IN_CANCELLED;
    throw err;
  }
  const userInfo: any = result?.data ?? result;
  const idToken: string | undefined = userInfo?.idToken ?? userInfo?.user?.idToken;
  if (!idToken) throw new Error('Google did not return an ID token.');

  const client = supabase();
  const { data, error } = await client.auth.signInWithIdToken({
    provider: 'google',
    token: idToken,
  });
  if (error) throw error;

  const googleName: string | undefined = userInfo?.user?.name ?? userInfo?.name;
  if (googleName && !data.user.user_metadata?.display_name) {
    await client.auth.updateUser({ data: { display_name: googleName } });
  }

  return {
    userId: data.user.id,
    email: data.user.email ?? userInfo?.user?.email ?? null,
    accessToken: data.session!.access_token,
  };
};

export const isGoogleCancelError = (e: unknown): boolean => {
  const code = (e as { code?: string })?.code;
  return (
    code === googleStatusCodes.SIGN_IN_CANCELLED ||
    code === googleStatusCodes.IN_PROGRESS
  );
};

// Generates a non-cryptographic random nonce. Supabase hashes it and compares
// against the nonce claim embedded in Facebook's signed OIDC token.
const makeNonce = (): string =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

// Sign in with Facebook using iOS Limited Login (iOS 14+). FBSDK auto-inits
// from Info.plist (FacebookAppID / FacebookClientToken) at app launch; we
// just invoke the login manager. Returns an OIDC JWT that Supabase verifies
// via signInWithIdToken. Android would need the web OAuth redirect flow.
export const signInWithFacebook = async (): Promise<AuthSession> => {
  if (shouldUseMock()) return mockSession;
  if (Platform.OS !== 'ios') {
    throw new Error('Facebook Sign-In is currently only wired up for iOS.');
  }

  const nonce = makeNonce();
  const result = await FBLoginManager.logInWithPermissions(
    ['public_profile', 'email'],
    'limited',
    nonce,
  );
  if (result.isCancelled) {
    const err: any = new Error('cancelled');
    err.code = 'FB_CANCELLED';
    throw err;
  }

  const tokenData = await FBAuthenticationToken.getAuthenticationTokenIOS();
  const idToken = tokenData?.authenticationToken;
  if (!idToken) throw new Error('Facebook did not return an authentication token.');

  const client = supabase();
  const { data, error } = await client.auth.signInWithIdToken({
    provider: 'facebook',
    token: idToken,
    nonce,
  });
  if (error) throw error;

  return {
    userId: data.user.id,
    email: data.user.email ?? null,
    accessToken: data.session!.access_token,
  };
};

export const isFacebookCancelError = (e: unknown): boolean => {
  const code = (e as { code?: string })?.code;
  return code === 'FB_CANCELLED';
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
