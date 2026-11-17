# Filmx — Supabase

All user-owned data for the Filmx streaming app. Payload CMS owns the
content catalog (see `../../Filmx-cms`); this project owns everything
user-shaped.

## What's here

```
supabase/
├── migrations/
│   ├── 20261117000000_extensions.sql
│   ├── 20261117000100_profiles_and_users.sql
│   ├── 20261117000200_viewing.sql
│   ├── 20261117000300_monetisation.sql
│   ├── 20261117000400_rewards_and_notifications.sql
│   ├── 20261117000500_interactive_storytelling.sql
│   ├── 20261117000600_admin_and_audit.sql
│   ├── 20261117000700_rls_policies.sql
│   └── 20261117000800_server_functions.sql
└── README.md  ← this file
```

Migrations are plain SQL files. Apply them in filename order.

## Apply

### Using the Supabase CLI (recommended)

```bash
npm install -g supabase
supabase link --project-ref <your-ref>
supabase db push
```

### Via the Supabase SQL editor

Paste each file in order into the SQL editor and run.

### Direct psql

```bash
psql "$DATABASE_URL" -f migrations/20261117000000_extensions.sql
psql "$DATABASE_URL" -f migrations/20261117000100_profiles_and_users.sql
# ...etc
```

## What each migration does

| File | Purpose |
|------|---------|
| `*_extensions.sql` | Enables `uuid-ossp`, `pgcrypto`, `citext`. Run once. |
| `*_profiles_and_users.sql` | `profiles`, `user_preferences`, `user_devices`. Auto-creates a profile on auth.users insert via trigger. |
| `*_viewing.sql` | `watch_history`, `watchlist`, `likes`, `reviews`, `episode_unlocks`. |
| `*_monetisation.sql` | `coin_wallets`, `coin_transactions` (ledger with auto-sync trigger), `subscription_products`, `subscriptions`, `purchase_transactions`. |
| `*_rewards_and_notifications.sql` | `reward_claims`, `referral_codes`, `referrals`, `notifications`, `notification_preferences`. |
| `*_interactive_storytelling.sql` | `user_story_choices`. |
| `*_admin_and_audit.sql` | `audit_logs` (service-role only). |
| `*_rls_policies.sql` | Row-level security on every user-owned table. |
| `*_server_functions.sql` | `SECURITY DEFINER` functions: `unlock_episode_with_coins`, `claim_reward_task`, `record_watch_progress`. |

## RLS summary

Every user-owned table has RLS enabled. Clients using the anon key + a JWT
can only read/write rows where `auth.uid()` matches `user_id`.

Exceptions:
- `reviews` are public-readable (anyone sees ratings on a drama).
- `coin_wallets` + `coin_transactions` are read-only for users; writes go
  through SECURITY DEFINER functions.
- `episode_unlocks` is read-only for users; unlock creation goes through
  `unlock_episode_with_coins`.
- `audit_logs` has RLS enabled with zero policies → clients can't see it.

## Server functions

Mobile calls these via `supabase.rpc(...)`:

```ts
// Watch progress heartbeat
await supabase.rpc('record_watch_progress', {
  p_drama_id: 'dr_123',
  p_episode_id: 'ep_456',
  p_episode_number: 4,
  p_progress_seconds: 142,
  p_duration_seconds: 420,
});

// Unlock an episode
await supabase.rpc('unlock_episode_with_coins', {
  p_drama_id: 'dr_123',
  p_episode_id: 'ep_456',
  p_cost: 15,
});

// Claim a reward
await supabase.rpc('claim_reward_task', {
  p_task_id: 'rwt_daily',
  p_task_kind: 'daily_checkin',
  p_period_key: '2026-11-17',
  p_reward_coins: 5,
});
```

All three are idempotent and enforce `auth.uid()` server-side.

## Environment variables for the mobile app

| Var | Value | Notes |
|-----|-------|-------|
| `EXPO_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` | Safe to ship |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | anon key | Safe to ship — RLS + JWT guard everything |
| `SUPABASE_SERVICE_ROLE_KEY` | service role key | **Never** in the mobile bundle. Use only in Edge Functions. |

## Not included (yet)

- Edge Functions for IAP receipt validation (Apple / Google).
- Stripe webhook handler for web subscriptions.
- Cron job to expire VIP memberships past `vip_expires_at`.
- Content report ingestion endpoint (mobile → Payload) — stubbed, not wired.

Those come in the next phase.
