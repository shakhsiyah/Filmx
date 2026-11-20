# Step 4 — AdMob Server-Side Verification

The `admob-ssv` Edge Function verifies that every rewarded ad payout
actually came from Google (not a spoofed client). Signature verification
uses ECDSA P-256 against Google's rotating public keys, so no shared secret
is required.

This step is **audit-only** in Phase A. It records verified payouts in the
`ad_rewards` ledger with `source='admob_ssv'` so you can diff them against
the `local_grant` rows that actually credited the wallet. A big gap between
the two means clients are spoofing. Phase B flips the roles — SSV becomes
authoritative — but that's a later migration.

## 1. Deploy the schema + function

```bash
cd /Volumes/T7/Github/Filmx
supabase db push
supabase functions deploy admob-ssv --no-verify-jwt
```

- `supabase db push` picks up `20261120000300_ad_rewards_count_source.sql`
  which rescopes the daily-count RPC to only `local_grant` rows (so SSV audit
  rows don't double-count the user's rate limit).
- `--no-verify-jwt` is critical — AdMob's servers don't carry a Supabase JWT.
  The `supabase/config.toml` already pins this via `[functions.admob-ssv]
  verify_jwt = false`, but passing the flag again during deploy is belt-and-suspenders.

The function reads these from Edge Function secrets (already set for
`grant-ad-reward`, so no action needed unless rotating):

- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PAYLOAD_API_URL`
- Optional: `ADMOB_SSV_KEYS_URL` — override for staging mirror. Defaults to
  `https://www.gstatic.com/admob/reward/verifier-keys.json`.

## 2. Configure the SSV URL in AdMob console

1. Go to <https://apps.admob.com/> → **Apps** → pick your app.
2. **Ad units** → click your rewarded ad unit.
3. **Edit ad unit** → **Server-Side Verification**.
4. Paste:
   ```
   https://<your-supabase-project-ref>.functions.supabase.co/admob-ssv
   ```
   where `<your-supabase-project-ref>` is the subdomain you see in your
   Supabase project URL.
5. Save. Repeat for the other platform's ad unit (iOS and Android are
   separate units in AdMob, both point at the same URL).

AdMob will immediately start HEAD-pinging the URL to verify it returns 200.
Our function handles HEAD requests.

## 3. End-to-end test

1. Install the dev client (or new EAS build) on a test device.
2. Flip `EXPO_PUBLIC_USE_MOCK_DATA=false` so the real flow runs.
3. Open the Rewards tab → tap **Watch** → let the test ad play to completion.
4. Immediately after the ad closes, the mobile client calls `grant-ad-reward`
   → a row with `source='local_grant'` appears in `ad_rewards`. Coins credit.
5. Within ~30 seconds, AdMob fires the SSV callback → a second row with
   `source='admob_ssv'` and `signature_verified=true` appears. No credit —
   this row is audit-only.

Verify in the Supabase SQL editor:

```sql
select
  transaction_id, source, signature_verified, unit,
  coin_amount, episode_id, created_at
from ad_rewards
where user_id = '<your-test-user-id>'
order by created_at desc
limit 10;
```

You should see paired rows for each ad watched — one `local_grant`, one
`admob_ssv`, created ~30s apart.

## 4. Monitoring queries

**Coverage — what % of local grants are SSV-verified?**
```sql
with g as (
  select user_id, transaction_id, created_at from ad_rewards
  where source = 'local_grant' and created_at > now() - interval '24 hours'
), s as (
  select user_id, created_at from ad_rewards
  where source = 'admob_ssv' and created_at > now() - interval '24 hours'
)
select
  count(*) filter (
    where exists (
      select 1 from s where s.user_id = g.user_id
        and s.created_at between g.created_at - interval '2 min' and g.created_at + interval '2 min'
    )
  )::float / nullif(count(*), 0) as ssv_coverage
from g;
```
Healthy coverage in prod is 95%+. Lower = either SSV URL misconfigured,
clients spoofing, or Google rate-limiting SSV calls (rare).

**Fraud signal — grants with no matching SSV after 1h:**
```sql
select g.user_id, g.transaction_id, g.created_at
from ad_rewards g
where g.source = 'local_grant'
  and g.created_at < now() - interval '1 hour'
  and g.created_at > now() - interval '24 hours'
  and not exists (
    select 1 from ad_rewards s
    where s.source = 'admob_ssv' and s.user_id = g.user_id
      and s.created_at between g.created_at - interval '5 min' and g.created_at + interval '1 hour'
  )
order by g.created_at desc;
```
A user with many such rows is a candidate for shadow-banning from rewarded ads.

## 5. Phase B (future work)

When you're ready to make SSV authoritative:

1. Change `ad_rewards_today_count` RPC to count `where source = 'admob_ssv'`.
2. Change `grant-ad-reward` to insert a *pending* row (new source value
   `'optimistic'`) and return the optimistic coin balance. No ledger credit.
3. Change `admob-ssv` to perform the real credit and upgrade the pending row.
4. Add a reconciliation job: if a pending row is unmatched after 2 minutes,
   roll back the optimistic UI via a push notification or balance refresh.

This flip removes the "spoof grant-ad-reward" attack entirely at the cost
of a 30-second window where the user's UI shows coins that haven't been
authoritatively granted yet.

## 6. Known gotchas

- **AdMob key rotation**: our in-memory cache has a 24h TTL and auto-retries
  with a fresh fetch if a `key_id` isn't found. First request after key
  rotation might add ~100ms as it refetches the key set.
- **AdMob retries**: AdMob fires SSV up to 10 times with exponential backoff
  until it gets a 2xx. Our idempotent insert (PK = transaction_id) naturally
  dedups. Never return 5xx for signature failures — that triggers retries
  on a payload that will never verify. Signature failures must be 4xx.
- **Clock skew**: SSV doesn't carry a timestamp signature, so we don't check
  freshness here. AdMob won't fire SSV for ads older than ~1h anyway.
- **User-side cancellation**: if the user watches 90% of the ad and quits,
  AdMob won't fire EARNED_REWARD or SSV. Both ledger rows stay absent. Good.
