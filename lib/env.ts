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

  // AdMob rewarded-video ad unit IDs. Leave blank in dev — the rewardedAds
  // service falls back to Google's TestIds so you don't need an AdMob account
  // to test the flow. Replace with the real ad unit IDs for production builds.
  admobIosRewardedUnitId: readString('EXPO_PUBLIC_ADMOB_IOS_REWARDED_UNIT_ID'),
  admobAndroidRewardedUnitId: readString('EXPO_PUBLIC_ADMOB_ANDROID_REWARDED_UNIT_ID'),
} as const;

// Narrower helpers used by services.
export const isSupabaseConfigured = (): boolean =>
  Boolean(env.supabaseUrl && env.supabaseAnonKey);

export const isPayloadConfigured = (): boolean => Boolean(env.payloadBaseUrl);

// Content (dramas/episodes/genres/banners) lives in Payload. Gated independently
// so the app can be CMS-driven even before Supabase is wired.
export const shouldUseMockContent = (): boolean =>
  env.useMockData || !isPayloadConfigured();

// User data (profile, watch history, coins, favorites) lives in Supabase.
export const shouldUseMockUser = (): boolean =>
  env.useMockData || !isSupabaseConfigured();

// Legacy global switch. Kept so existing call sites compile; new code should
// use the narrower gates above.
export const shouldUseMock = shouldUseMockUser;
