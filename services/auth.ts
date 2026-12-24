import { Platform } from 'react-native';
import { isTVDevice } from '@/utils/isTV';
// Apple Sign-In + Google Sign-In are mobile-only — their native modules are
// not shipped in the tvOS build (the @react-native-tvos/config-tv plugin
// excludes them). Top-level `import` would call requireNativeModule at
// bundle-load time and crash the TV app before any route mounts. Lazy-require
// behind an isTVDevice() gate keeps the mobile call-site syntax intact
// while ensuring the import never runs on TV.
const _tvStub = new Proxy(
  {},
  { get() { throw new Error('[auth] mobile-only SDK invoked on TV build'); } },
);
const AppleAuthentication: typeof import('expo-apple-authentication') = isTVDevice()
  ? (_tvStub as any)
  : require('expo-apple-authentication');
const {
  GoogleSignin,
  statusCodes: googleStatusCodes,
}: typeof import('@react-native-google-signin/google-signin') = isTVDevice()
  ? ({ GoogleSignin: _tvStub, statusCodes: {} } as any)
  : require('@react-native-google-signin/google-signin');
// NOTE: react-native-fbsdk-next is NOT imported statically. The library's
// top-level FBAccessToken accesses NativeModules.FBAccessToken at import
// time, which on Android throws "SDK not initialised" BEFORE first render.
// The require() is deferred inside signInWithFacebook() (iOS only).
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

// Pulls the OAuth-provided display name and avatar URL from the current
// session user's metadata. Used by the profile picker when auto-creating
// a default profile so the user's Google/Apple name and photo show up
// instead of a generic "You". Returns null if nothing usable is available.
export type ProviderIdentity = {
  name: string | null;
  avatarUrl: string | null;
};

// On first OAuth sign-in, Supabase's signup trigger stamps public.profiles
// with the email prefix as display_name and leaves avatar_url null. If the
// provider gave us a real name / photo, write them into public.profiles —
// but ONLY when the current value is still the auto-generated placeholder.
// Never overwrites a value the user explicitly set later.
const backfillPublicProfile = async (args: {
  userId: string;
  email: string | null;
  providerName: string | null;
  providerAvatarUrl: string | null;
}): Promise<void> => {
  if (!args.providerName && !args.providerAvatarUrl) return;
  const client = supabase();
  const { data: existing } = await client
    .from('profiles')
    .select('display_name, avatar_url')
    .eq('id', args.userId)
    .maybeSingle();
  const emailPrefix = args.email ? args.email.split('@')[0] : '';
  const patch: Record<string, string> = {};
  if (
    args.providerName &&
    (!existing?.display_name || existing.display_name === emailPrefix)
  ) {
    patch.display_name = args.providerName;
  }
  if (args.providerAvatarUrl && !existing?.avatar_url) {
    patch.avatar_url = args.providerAvatarUrl;
  }
  if (Object.keys(patch).length === 0) return;
  await client.from('profiles').update(patch).eq('id', args.userId);
};

export const getProviderIdentity = async (): Promise<ProviderIdentity> => {
  if (shouldUseMock()) return { name: null, avatarUrl: null };
  const { data } = await supabase().auth.getUser();
  const meta = (data.user?.user_metadata ?? {}) as Record<string, unknown>;
  const pickString = (...keys: string[]): string | null => {
    for (const k of keys) {
      const v = meta[k];
      if (typeof v === 'string' && v.trim().length > 0) return v.trim();
    }
    return null;
  };
  // Supabase mirrors OIDC claims into user_metadata. Google provides `name` /
  // `full_name` / `picture`; Apple only provides a name on the first sign-in
  // (we mirror it as `display_name` in signInWithApple).
  const name = pickString('display_name', 'full_name', 'name');
  const avatarUrl = pickString('avatar_url', 'picture');
  return { name, avatarUrl };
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

  // Mirror the Apple-provided name onto public.profiles (Apple only sends
  // it on the very first sign-in, so this is our one shot). No avatar —
  // Apple doesn't provide one.
  await backfillPublicProfile({
    userId: data.user.id,
    email: data.user.email ?? credential.email ?? null,
    providerName: displayName || null,
    providerAvatarUrl: null,
  }).catch((e) => { if (__DEV__) console.warn('backfillPublicProfile (apple) failed', e); });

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

  // Google's ID-token claims populate user_metadata.name/picture automatically.
  // The native SDK also hands back user.name/user.photo directly; we mirror
  // those into display_name / avatar_url on first sign-in so the default
  // profile picker can read them from one place.
  const googleName: string | undefined = userInfo?.user?.name ?? userInfo?.name;
  const googlePhoto: string | undefined = userInfo?.user?.photo ?? userInfo?.photo;
  const metaPatch: Record<string, string> = {};
  if (googleName && !data.user.user_metadata?.display_name) metaPatch.display_name = googleName;
  if (googlePhoto && !data.user.user_metadata?.avatar_url) metaPatch.avatar_url = googlePhoto;
  if (Object.keys(metaPatch).length > 0) {
    await client.auth.updateUser({ data: metaPatch });
  }

  // Mirror the Google name + photo onto public.profiles so the user Profile
  // tab shows them instead of the email-prefix placeholder from the signup
  // trigger. Safe to call every sign-in; it's a no-op when the user has
  // customised their name or already has an avatar.
  await backfillPublicProfile({
    userId: data.user.id,
    email: data.user.email ?? null,
    providerName: googleName ?? null,
    providerAvatarUrl: googlePhoto ?? null,
  }).catch((e) => { if (__DEV__) console.warn('backfillPublicProfile (google) failed', e); });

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

  // Lazy-require fbsdk-next ONLY when iOS actually invokes sign-in. A
  // top-level import would crash Android at startup (see the import-block
  // comment at the top of the file).
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const {
    LoginManager: FBLoginManager,
    AuthenticationToken: FBAuthenticationToken,
  } = require('react-native-fbsdk-next');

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
