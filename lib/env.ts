/**
 * Centralised access to Expo public env vars. Expo inlines EXPO_PUBLIC_ vars at
 * build time, but only where they are written out in full as
 * `process.env.EXPO_PUBLIC_NAME`. A dynamic lookup like `process.env[key]` is
 * not replaced: it happens to work in development (Metro provides the values at
 * runtime) but is undefined in release / TestFlight builds. So every var below
 * is referenced by its full name.
 *
 * Never read secret vars (service role keys, Payload admin secrets) from here —
 * those belong in Edge Functions, not in the mobile bundle.
 */

const readString = (value: string | undefined, fallback?: string): string | undefined =>
  value && value.length > 0 ? value : fallback;

const readBool = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined || value === '') return fallback;
  return value === 'true' || value === '1';
};

export const env = {
  supabaseUrl: readString(process.env.EXPO_PUBLIC_SUPABASE_URL),
  supabaseAnonKey: readString(process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY),
  payloadBaseUrl: readString(process.env.EXPO_PUBLIC_PAYLOAD_URL),

  // When true, services return in-memory mock data instead of hitting the network.
  // Defaults to true in dev so the app still boots with no backend configured.
  // Set EXPO_PUBLIC_USE_MOCK_DATA=false to hit real Supabase + Payload.
  useMockData: readBool(process.env.EXPO_PUBLIC_USE_MOCK_DATA, true),

  // AdMob rewarded-video ad unit IDs. Leave blank in dev — the rewardedAds
  // service falls back to Google's TestIds so you don't need an AdMob account
  // to test the flow. Replace with the real ad unit IDs for production builds.
  admobIosRewardedUnitId: readString(process.env.EXPO_PUBLIC_ADMOB_IOS_REWARDED_UNIT_ID),
  admobAndroidRewardedUnitId: readString(process.env.EXPO_PUBLIC_ADMOB_ANDROID_REWARDED_UNIT_ID),
  // TV-specific units: Android TV + Apple TV register as their own AdMob
  // apps; mobile ad units return no-fill on TV. Leave blank to fall back
  // to Google's TestIds which always serve on any form factor.
  admobTvRewardedUnitId: readString(process.env.EXPO_PUBLIC_ADMOB_TV_REWARDED_UNIT_ID),

  // AdMob interstitial ad unit IDs — shown between episodes for non-VIP
  // users (DramaBox pattern). Same fallback-to-TestIds behaviour as the
  // rewarded unit above.
  admobIosInterstitialUnitId: readString(process.env.EXPO_PUBLIC_ADMOB_IOS_INTERSTITIAL_UNIT_ID),
  admobAndroidInterstitialUnitId: readString(process.env.EXPO_PUBLIC_ADMOB_ANDROID_INTERSTITIAL_UNIT_ID),
  admobTvInterstitialUnitId: readString(process.env.EXPO_PUBLIC_ADMOB_TV_INTERSTITIAL_UNIT_ID),

  // Google Sign-In OAuth client IDs (Google Cloud Console → Credentials).
  // webClientId is required by Supabase to verify the ID token; iosClientId
  // is the native iOS OAuth client. Android uses webClientId only (plus the
  // SHA-1 fingerprint registered in Cloud Console).
  googleWebClientId: readString(process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID),
  googleIosClientId: readString(process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID),

  // Facebook Login (developers.facebook.com → App → Settings → Basic).
  // App ID identifies the FB app; client token enables Limited Login (iOS 14+)
  // without the classic App Review process. Both values are embedded in the
  // native binary via the Expo plugin + Info.plist.
  facebookAppId: readString(process.env.EXPO_PUBLIC_FACEBOOK_APP_ID),
  facebookClientToken: readString(process.env.EXPO_PUBLIC_FACEBOOK_CLIENT_TOKEN),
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
