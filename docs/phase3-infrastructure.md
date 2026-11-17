# Phase 3 — External infrastructure checklist

This document is the operator playbook for wiring up the real services that
Phase 3 depends on. Every item here is action you take outside of any code
change. Links to the specific files that read the resulting env var are
included.

## 1. Cloudflare R2 (video + media storage)

### Create the bucket

1. Cloudflare dashboard → **R2** → **Create bucket** → name it `filmx-media`.
2. **R2 API tokens** → **Create API token** with Object Read + Write on the
   bucket. Save:
   - Account ID
   - Access Key ID
   - Secret Access Key
   - S3 endpoint (looks like `https://<account-id>.r2.cloudflarestorage.com`)
3. **Settings → Public access**: either enable the `r2.dev` subdomain (quick)
   or point a custom domain (e.g. `media.filmx.example`) at the bucket via a
   Cloudflare worker or custom domain binding.

### Object layout

The code assumes this layout under the bucket root:

```
media/<media-id>                    ← Payload media uploads (raw files)
dramas/<drama-id>/
  episodes/<episode-id>/
    original/<filename>             ← admin's uploaded source
    hls/master.m3u8                 ← HLS master (written by encoder)
    hls/360p/*.m3u8, *.ts           ← rendition playlists + segments
    hls/720p/..., 1080p/...
    thumbnails/sprite.jpg           ← seek sprite
    subtitles/<lang>.vtt
```

The signed URL function reads from `episode.hlsMasterKey` when set, otherwise
falls back to `media/<video-id>` (raw MP4 — usable for very short clips).

### Env vars this unlocks

| Var | Used by | File |
|-----|---------|------|
| `R2_ACCOUNT_ID` | Payload storage plugin + sign-episode-url | `Filmx-cms/.env`, Supabase function secrets |
| `R2_ACCESS_KEY_ID` | " | same |
| `R2_SECRET_ACCESS_KEY` | " | same |
| `R2_BUCKET` | " | same |
| `R2_ENDPOINT` | " | same |
| `NEXT_PUBLIC_R2_PUBLIC_URL` | Payload admin thumbnails + web frontend | `Filmx-cms/.env` |

## 2. Video encoder

R2 is object storage — it does not transcode. Pick one:

| Option | Pros | Cons | Fit |
|--------|------|------|-----|
| **Cloudflare Stream** | Transcode + HLS + player + storage in one; signed URLs built-in | Price scales per-minute delivered; vendor lock-in | Easiest; recommended for small/medium volume |
| **Mux** | Best-in-class API, great analytics | More expensive than CF Stream | If analytics matter |
| **Self-hosted FFmpeg on Fly.io** | Cheapest at scale, full control | You maintain the worker, retry logic, auth | Only if you've done this before |

`supabase/functions/process-video/index.ts` has a `callExternalEncoder` stub
that you fill in for whichever path you choose. Its callback endpoint is
`POST /functions/v1/process-video/callback` with an `x-encoder-secret` header.

### Env vars

| Var | Purpose |
|-----|---------|
| `ENCODER_URL` | Base URL of your encoder service |
| `ENCODER_TOKEN` | Auth token sent on each enqueue |
| `ENCODER_WEBHOOK_SECRET` | Verified against `x-encoder-secret` on callbacks |

## 3. Supabase Edge Functions

### Secrets

Set these once per project with `supabase secrets set`:

```bash
# shared
supabase secrets set SUPABASE_URL=...
supabase secrets set SUPABASE_ANON_KEY=...
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=...

# Payload bridge
supabase secrets set PAYLOAD_API_URL=https://cms.filmx.example
supabase secrets set PAYLOAD_API_TOKEN=<users API-Key for a service account>

# R2
supabase secrets set R2_ACCOUNT_ID=...
supabase secrets set R2_ACCESS_KEY_ID=...
supabase secrets set R2_SECRET_ACCESS_KEY=...
supabase secrets set R2_BUCKET=filmx-media

# RevenueCat webhook
supabase secrets set REVENUECAT_WEBHOOK_SECRET=<generated>
supabase secrets set REVENUECAT_VIP_ENTITLEMENT=vip

# Encoder
supabase secrets set ENCODER_URL=...
supabase secrets set ENCODER_TOKEN=...
supabase secrets set ENCODER_WEBHOOK_SECRET=<generated>

# Rewarded ads
supabase secrets set REWARDED_AD_DAILY_LIMIT=5
supabase secrets set REWARDED_AD_COIN_REWARD=10

# Scheduled jobs
supabase secrets set CRON_SECRET=<generated>
```

### Deploy

```bash
supabase functions deploy sign-episode-url
supabase functions deploy process-video
supabase functions deploy validate-iap
supabase functions deploy expire-vip
supabase functions deploy revenuecat-webhook --no-verify-jwt
supabase functions deploy grant-ad-reward
```

Schedule `expire-vip` via Supabase → Database → Cron (hourly), passing the
`x-cron-secret: $CRON_SECRET` header.

## 4. RevenueCat (subscriptions)

1. Create project at `app.revenuecat.com`.
2. Add iOS + Android apps. Upload the App Store Connect shared secret and
   Google Play service-account JSON when prompted.
3. **Products** → mirror your App Store Connect / Play Console SKUs:
   - `vip_weekly`, `vip_monthly`, `vip_annual` (your actual SKUs).
4. **Entitlements** → create one called `vip` and attach all three products
   to it. (Match `EXPO_PUBLIC_REVENUECAT_VIP_ENTITLEMENT`.)
5. **Offerings** → create a `current` offering with the three packages
   (`$rc_weekly`, `$rc_monthly`, `$rc_annual`).
6. **API Keys** → copy the iOS + Android **public** keys:
   - `EXPO_PUBLIC_REVENUECAT_IOS_KEY`
   - `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`
7. **Integrations → Webhooks** → add:
   - URL: `https://<project-ref>.functions.supabase.co/revenuecat-webhook`
   - Header: `Authorization: Bearer <REVENUECAT_WEBHOOK_SECRET>`

### App Store Connect

- Create the matching in-app purchase products (Auto-Renewable Subscription
  group). SKUs must match RevenueCat.
- Subscription Group → add localisations.
- Paid Apps Agreement + tax forms must be accepted before IAPs go live.

### Google Play Console

- Monetize → Products → Subscriptions → add `vip_weekly` etc.
- Base plans + offers; grace period recommended = 7 days.
- Add the service-account email RevenueCat generated to the project's
  Developer settings (Financial permissions).

## 5. AdMob / rewarded ads (deferred)

Current state: `services/rewardedAds.ts` is a server-verified stub. When
ready to wire real ads:

1. Create an AdMob account, add the iOS + Android app, create one
   **Rewarded** ad unit per platform.
2. Install `react-native-google-mobile-ads` in the mobile repo.
3. Replace the `TODO` in `services/rewardedAds.ts` with `loadRewardedAd()` +
   `show()` + extract the SSV token.
4. Fill in SSV verification in `supabase/functions/grant-ad-reward/index.ts`.

## 6. Mobile env (after everything above)

`.env` in the mobile repo:

```
EXPO_PUBLIC_USE_MOCK_DATA=false
EXPO_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=...
EXPO_PUBLIC_PAYLOAD_URL=https://cms.filmx.example
EXPO_PUBLIC_REVENUECAT_IOS_KEY=appl_...
EXPO_PUBLIC_REVENUECAT_ANDROID_KEY=goog_...
EXPO_PUBLIC_REVENUECAT_VIP_ENTITLEMENT=vip
```

## 7. Apply new migrations

```bash
cd /Volumes/T7/Github/Filmx
supabase db push   # applies 20261118000000_playback_events.sql + 20261118000100_video_jobs.sql
```

## 8. Rebuild native app

`react-native-purchases` ships native code, so:

```bash
cd ios && pod install && cd ..
npx expo run:ios
npx expo run:android
```

## 9. Smoke test checklist

Once everything is wired:

- [ ] `pnpm seed` in Filmx-cms uploads dramas + media to R2 (check bucket)
- [ ] Mobile Home shows dramas; images load from R2
- [ ] Open a drama → tap Play → signed URL returned → video plays
- [ ] Try a coin-locked episode without unlock → 403 from sign-episode-url
- [ ] Unlock → retry → video plays
- [ ] Watch for ~30s, close app, re-open same episode → resumes at last position
- [ ] Swipe up to next episode → preloaded, plays instantly
- [ ] VIP → buy weekly in sandbox → `is_vip=true` in profiles within a minute
- [ ] Restore purchases from another device in sandbox → entitlement sync
- [ ] Rewarded ad watch (dev stub) → coin_transactions row with reason=reward_task
- [ ] Six playback events in playback_events per session (start, buffer, resume, complete, etc.)
