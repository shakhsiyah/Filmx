/**
 * Centralised access to Expo public env vars. Expo inlines any var whose name
 * starts with EXPO_PUBLIC_ at build time, so these are safe to read directly.
 *
 * Never read secret vars (service role keys, Payload admin secrets) from here —
 * those belong in Edge Functions, not in the mobile bundle.
 */

const readString = (key: string, fallback?: string): string | undefined => {
  const value = process.env[key];
  return value && value.length > 0 ? value : fallback;
};

const readBool = (key: string, fallback: boolean): boolean => {
  const value = process.env[key];
  if (value === undefined) return fallback;
  return value === 'true' || value === '1';
};

export const env = {
  supabaseUrl: readString('EXPO_PUBLIC_SUPABASE_URL'),
  supabaseAnonKey: readString('EXPO_PUBLIC_SUPABASE_ANON_KEY'),
  payloadBaseUrl: readString('EXPO_PUBLIC_PAYLOAD_URL'),

  // When true, services return in-memory mock data instead of hitting the network.
  // Defaults to true in dev so the app still boots with no backend configured.
  // Set EXPO_PUBLIC_USE_MOCK_DATA=false to hit real Supabase + Payload.
  useMockData: readBool('EXPO_PUBLIC_USE_MOCK_DATA', true),
} as const;

// Narrower helpers used by services.
export const isSupabaseConfigured = (): boolean =>
  Boolean(env.supabaseUrl && env.supabaseAnonKey);

export const isPayloadConfigured = (): boolean => Boolean(env.payloadBaseUrl);

export const shouldUseMock = (): boolean =>
  env.useMockData || !isSupabaseConfigured() || !isPayloadConfigured();
