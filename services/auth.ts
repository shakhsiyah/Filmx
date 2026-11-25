import { supabase, getSupabase } from '@/lib/supabase';
import { shouldUseMock } from '@/lib/env';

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
