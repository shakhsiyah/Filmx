# Filmx — Launch Checklist

The final mile before App Store + Play Store submission. Work top to bottom.
Most items are 5–15 minutes. The whole checklist is 1–2 days end to end,
excluding store review wait times.

---

## 0. One-time credential hygiene

- [ ] **Rotate Supabase service role key.** Dashboard → Settings → API → Reset.
  Update `SUPABASE_SERVICE_ROLE_KEY` in every function secret and in Filmx-cms Vercel env.
- [ ] **Rotate R2 keys.** Cloudflare → R2 → Manage API tokens → delete current + create new.
  Update `R2_ACCESS_KEY_ID` + `R2_SECRET_ACCESS_KEY` in Filmx-cms `.env` and Vercel env.
- [ ] **Rotate Supabase DB password.** Dashboard → Settings → Database → Reset. Update `DATABASE_URI`.
- [ ] Remove any `.env*` files from backup locations (Dropbox, Time Machine) that captured the old secrets.

## 1. Deploy Supabase Edge Functions

All functions, in order:

```bash
cd /Volumes/T7/Github/Filmx
supabase functions deploy sign-episode-url
supabase functions deploy unlock-episode
supabase functions deploy claim-reward
supabase functions deploy delete-account
supabase functions deploy send-notification
supabase functions deploy grant-ad-reward
supabase functions deploy validate-iap
supabase functions deploy process-video
supabase functions deploy expire-vip
supabase functions deploy revenuecat-webhook --no-verify-jwt
```

### Function secrets

```bash
supabase secrets set \
  SUPABASE_URL=https://nvkjllhgmltrleffkgnd.supabase.co \
  SUPABASE_ANON_KEY=<anon> \
  SUPABASE_SERVICE_ROLE_KEY=<new rotated service role> \
  PAYLOAD_API_URL=https://cms.filmx.example \
  PAYLOAD_API_TOKEN=<users API-Key for a service admin> \
  R2_ACCOUNT_ID=<id> \
  R2_ACCESS_KEY_ID=<new rotated> \
  R2_SECRET_ACCESS_KEY=<new rotated> \
  R2_BUCKET=dramam-videos \
  SEND_NOTIFICATION_SECRET=<openssl rand -base64 32> \
  CRON_SECRET=<openssl rand -base64 32> \
  ENCODER_WEBHOOK_SECRET=<openssl rand -base64 32> \
  REVENUECAT_WEBHOOK_SECRET=<openssl rand -base64 32> \
  REVENUECAT_VIP_ENTITLEMENT=vip \
  REVENUECAT_SECRET_KEY=<sk_... from RevenueCat dashboard> \
  REWARDED_AD_DAILY_LIMIT=5 \
  REWARDED_AD_COIN_REWARD=10
```

### Schedule cron jobs

- **expire-vip** → Supabase Dashboard → Database → Cron Jobs → every hour, calls
  `POST /functions/v1/expire-vip` with header `x-cron-secret: <CRON_SECRET>`

## 2. Revoke old vulnerable RPCs

After confirming the new mobile build with Edge-Function-based unlock/claim is
in production:

```sql
revoke execute on function public.unlock_episode_with_coins(text, text, integer) from authenticated;
revoke execute on function public.claim_reward_task(text, text, text, integer) from authenticated;
```

Keep the functions themselves — just drop the grant. Clients on the old build
will get `permission denied`, which is correct: those builds were trusting
client-supplied prices.

## 3. Remove dev-only compromises

- [ ] Remove `NSAppTransportSecurity.NSAllowsArbitraryLoads: true` from `app.json`.
  Only needed during physical-device dev over LAN HTTP. Prod uses HTTPS everywhere
  so this isn't required and Apple reviewers flag it.
- [ ] Ensure `EXPO_PUBLIC_USE_MOCK_DATA=false` in the production build's env.
- [ ] Ensure Payload is deployed behind HTTPS (Vercel default) and `EXPO_PUBLIC_PAYLOAD_URL`
  points at the prod URL, not a LAN IP.

## 4. RevenueCat — real products

In RevenueCat dashboard:

- [ ] Create products matching your App Store Connect / Play Console SKUs
  (e.g. `vip_weekly`, `vip_monthly`, `vip_annual`, `coins_300`, `coins_600`).
- [ ] Create entitlement `vip` and attach all VIP products.
- [ ] Create a `current` offering with your three VIP packages.
- [ ] Copy iOS + Android **public** API keys into Filmx mobile `.env`:
  ```
  EXPO_PUBLIC_REVENUECAT_IOS_KEY=appl_...
  EXPO_PUBLIC_REVENUECAT_ANDROID_KEY=goog_...
  EXPO_PUBLIC_REVENUECAT_VIP_ENTITLEMENT=vip
  ```
- [ ] Integrations → Webhooks → add URL
  `https://nvkjllhgmltrleffkgnd.functions.supabase.co/revenuecat-webhook`
  with header `Authorization: Bearer <REVENUECAT_WEBHOOK_SECRET>`.

## 5. App Store Connect setup

- [ ] Create the app record (bundle id `com.originmax1.app`).
- [ ] Create IAP products — subscriptions in a single group named "Filmx VIP";
  consumables for coin packs.
- [ ] Accept Paid Apps Agreement + complete banking/tax forms.
- [ ] Upload required metadata — see `docs/app-store-metadata.md`.
- [ ] Attach **App Review notes** — see `docs/review-notes.md`. Critical: provide
  a test account the reviewer can sign in with (not the dev auto-login).
- [ ] Attach **Privacy policy URL** — see `docs/privacy-policy-outline.md`.
- [ ] Age rating questionnaire → likely 17+ due to romance content.
- [ ] Data Safety — declare all data collected (email, device id, usage telemetry).

## 6. Google Play Console setup

- [ ] Create app (package `com.originmax1.app`).
- [ ] Monetize → Subscriptions → create matching products.
- [ ] Add RevenueCat's service account to Google Play Console with Financial permissions.
- [ ] Complete the Data Safety form.
- [ ] Upload content rating questionnaire.
- [ ] Set up Internal Testing track + add a test account for Google's reviewer.

## 7. Native build config

- [ ] **Icons:** 1024×1024 master. Run `npx expo-icon` or paste into `assets/icon.png`.
- [ ] **Splash:** `assets/splash.png` 1242×2436 — brand background.
- [ ] **Version numbers:** bump `app.json` `version` + ios.buildNumber + android.versionCode.
- [ ] **Bundle ID verified:** `com.originmax1.app` matches App Store Connect record exactly.

## 8. EAS Build

```bash
# One-time
eas login
eas build:configure

# Production builds
eas build --platform ios --profile production
eas build --platform android --profile production
```

Set env vars under EAS Secrets for the production profile:
`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_PAYLOAD_URL`,
`EXPO_PUBLIC_REVENUECAT_*`, `EXPO_PUBLIC_USE_MOCK_DATA=false`.

## 9. Pre-submission manual QA

Run this entire list on **both iOS physical device + Android physical device**
with the production build (not Expo Go). Check off only after actual observation.

### Authentication
- [ ] Sign up with a brand new email → receive verification email → click → sign in
- [ ] Sign in with correct credentials → lands on Home
- [ ] Sign in with wrong password → shows error, no crash
- [ ] Sign out → returns to onboarding
- [ ] Delete account → confirmation dialog → account gone, data cascaded, redirected to onboarding
- [ ] Try sign-in with the deleted account's credentials → rejected
- [ ] Password reset flow → email received → new password works

### Content browsing
- [ ] Home loads with carousels within 3 seconds on LTE
- [ ] All drama cards show poster image (no broken placeholders)
- [ ] Tap drama → details screen shows synopsis, cast, episodes
- [ ] Episode count shown is accurate
- [ ] Swipe-up pager advances between episodes
- [ ] Search finds dramas by title substring
- [ ] Discover tab shows all genre + sort filters, results update on tap
- [ ] My List → Favorites / Watchlist / Continue / History tabs populate

### Streaming
- [ ] Free episode plays on first tap, no 403
- [ ] Locked episode shows paywall card with correct coin price
- [ ] Locked episode with sufficient coins → tap Unlock → coins deducted, video plays
- [ ] Locked episode without coins → routed to Coin Store
- [ ] Try to call unlock-episode Edge Function with fake low cost → ignored (real price charged)
- [ ] Mid-playback: close app, reopen → episode resumes within 2 seconds of exit point
- [ ] Airplane mode mid-playback → Error state with retry button; retry when back online succeeds
- [ ] Rotate device → player maintains vertical lock (no landscape)

### Monetization
- [ ] Coin Store → buy a small package in sandbox → App Store popup → verified → coins added
- [ ] Buy history shows the transaction
- [ ] VIP → buy weekly in sandbox → popup → verified → `is_vip=true` in DB → VIP episodes unlocked
- [ ] Cancel the VIP from Settings → at expiry time, `is_vip=false` via expire-vip cron
- [ ] Restore Purchases → RevenueCat returns entitlement → state syncs
- [ ] Rewarded ad watch → coin_transactions row with reason=reward_task appears
- [ ] Daily check-in claim → coins credited, cannot re-claim same day

### Notifications
- [ ] On first launch: permission prompt → accept
- [ ] Token appears in `user_devices.expo_push_token` within 10s
- [ ] Trigger send-notification → notification arrives
- [ ] Tap notification → deep-links to correct drama/episode/vip screen
- [ ] Settings → Notification preferences → turn off `rewards` → reward-type notifications stop

### Error states (deliberately break things)
- [ ] Airplane mode on home → loading → error state with retry
- [ ] Sign in with no network → error alert, no crash
- [ ] Open drama with an invalid id in the URL → "Drama not found" screen with Go Back
- [ ] Payload down → home shows "Couldn't reach server" message

### Edge cases Apple reviewers love to try
- [ ] Sign in → Settings → Delete account → sign up with same email again → works
- [ ] Attempt to purchase when already VIP → RevenueCat handles gracefully (upgrades or shows "already subscribed")
- [ ] App backgrounded for 1 hour → foreground → still signed in, state preserved
- [ ] Kill app during purchase → reopen → RevenueCat finalises on launch, coin credit arrives

## 10. App Store submission

- [ ] Upload the EAS production build via Transporter or `eas submit`
- [ ] All screenshots uploaded for iPhone 6.7" + 6.5" sizes (min 3, max 10 each)
- [ ] Review notes include: test account credentials, sandbox purchase instructions, how to reach account deletion
- [ ] Promo text, description, keywords all filled
- [ ] Privacy policy URL resolves + loads
- [ ] "Paid Agreements" status = Active in App Store Connect
- [ ] Submit → wait ~24h for review

## 11. Post-submission

- [ ] Subscribe to RevenueCat webhook firings to confirm they're being received
- [ ] Monitor Supabase Logs → Postgres + Edge Function logs for first-24h errors
- [ ] Set up Sentry or similar for crash reporting (not in scope here; recommended)
- [ ] Prepare a hotfix EAS Update channel for post-launch JS-only fixes

---

## Known not-done (acceptable for v0.1 but on the backlog)

- Video transcoding pipeline — currently we serve raw uploads from R2.
  HLS multi-rendition requires an external encoder (Cloudflare Stream /
  Mux / self-hosted FFmpeg). Documented in `docs/phase3-infrastructure.md`.
- Comments + moderation — out of scope for v1.
- Full recommendations personalisation — currently derived client-side from
  the fetched drama list. Needs a dedicated service when the catalog grows.
- Interactive storytelling — collection + table scaffolded, choice-points not
  wired in the mobile player yet.
- Rewarded ads — SDK not integrated; `services/rewardedAds.ts` is a stub.
  The server-side grant path works; mobile just lacks the AdMob view.

These are documented in the respective phase reports. Nothing here blocks App
Store submission for a v1.0 — they're growth features.
