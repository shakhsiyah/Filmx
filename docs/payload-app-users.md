# Payload `AppUsers` collection

Add this collection to the `Filmx-cms` repo so support/admin staff have a
single "profile card" per user with live engagement + monetisation state,
one-click coin grants, and moderation flags.

Supabase is source-of-truth for auth, wallet, and viewing data. Payload
holds only the admin-editable fields (tags, notes, moderation flags) and
projects live scalars from a Postgres view for display.

Sync flow:

- **New user** → the `on_auth_user_payload_sync` trigger (Supabase migration
  `20261125000600_payload_user_sync.sql`) POSTs to the custom endpoint
  below.
- **Missed signups** → the `payload-reconcile-users-nightly` cron re-POSTs
  the last 7 days of users; the endpoint upserts by `supabaseUserId`, so
  repeats are harmless.
- **Admin edits** → written back to Payload only. Fields that must round-trip
  to Supabase (ban/shadow-ban/admin notes, coin grants) use `afterChange`
  hooks that call the service role (details below).

## Prereqs in Payload

1. A dedicated sync user (`supabase-sync@filmx.internal`) with an API key.
   The key goes into Supabase Vault as `payload_sync_api_key`.
2. The Supabase service role key stored in Payload env as
   `SUPABASE_SERVICE_ROLE_KEY`, and the service URL as `SUPABASE_URL`.
3. The `admin-grant-coins` function's shared secret in Payload env as
   `ADMIN_GRANT_COINS_SECRET` (same value as the Supabase function env).

## File — `src/collections/AppUsers.ts`

```ts
import type { CollectionConfig, Field } from 'payload'

/**
 * AppUsers — Supabase auth.users projected into Payload.
 * Create/update is driven by a Supabase trigger; the admin can only
 * edit tags, notes, and moderation flags here.
 */
export const AppUsers: CollectionConfig = {
  slug: 'app-users',
  admin: {
    group: 'Users',
    useAsTitle: 'email',
    defaultColumns: ['email', 'displayName', 'vipState', 'coinBalance', 'banned'],
    description:
      'Read-only mirror of Supabase auth users. Editable sections: moderation, tags, grant actions.',
  },
  // Only logged-in Payload admins; no public read.
  access: {
    read: ({ req }) => Boolean(req.user),
    create: ({ req }) => Boolean(req.user),
    update: ({ req }) => Boolean(req.user),
    delete: () => false, // Deletions happen in Supabase → cascade here via sync.
  },
  fields: [
    // === Identity (read-only) ============================================
    { name: 'supabaseUserId', type: 'text', required: true, unique: true, admin: { readOnly: true } },
    { name: 'email', type: 'email', admin: { readOnly: true } },
    { name: 'displayName', type: 'text', admin: { readOnly: true } },
    { name: 'avatarUrl', type: 'text', admin: { readOnly: true } },
    { name: 'countryCode', type: 'text', admin: { readOnly: true, width: '33%' } },
    { name: 'signedUpAt', type: 'date', admin: { readOnly: true, width: '33%' } },
    { name: 'lastActiveAt', type: 'date', admin: { readOnly: true, width: '33%' } },

    // === Live metrics (virtual, hydrated by afterRead hook) ==============
    // These fields have no DB column in Payload. The afterRead hook below
    // selects from public.app_user_metrics and fills them in.
    { name: 'watchMinutes', type: 'number', virtual: true, admin: { readOnly: true } },
    { name: 'episodesWatched', type: 'number', virtual: true, admin: { readOnly: true } },
    { name: 'dramasCompleted', type: 'number', virtual: true, admin: { readOnly: true } },
    { name: 'favoritesCount', type: 'number', virtual: true, admin: { readOnly: true } },
    { name: 'watchlistCount', type: 'number', virtual: true, admin: { readOnly: true } },
    { name: 'coinBalance', type: 'number', virtual: true, admin: { readOnly: true } },
    { name: 'coinLifetimeEarned', type: 'number', virtual: true, admin: { readOnly: true } },
    { name: 'coinLifetimeSpent', type: 'number', virtual: true, admin: { readOnly: true } },
    { name: 'vipState', type: 'text', virtual: true, admin: { readOnly: true } },
    { name: 'vipActiveUntil', type: 'date', virtual: true, admin: { readOnly: true } },

    // === Admin action: grant coins =======================================
    // Writing this group triggers an afterChange hook that calls the
    // admin-grant-coins Edge Function and then clears the inputs.
    {
      name: 'grantCoins',
      type: 'group',
      admin: { description: 'Submit a coin grant. Clears after each run.' },
      fields: [
        { name: 'delta', type: 'number', admin: { description: 'Positive to credit, negative to debit. Capped at ±1,000,000.' } },
        { name: 'reason', type: 'textarea', admin: { description: 'Shown in the ledger note.' } },
      ],
    },

    // === Moderation ======================================================
    {
      name: 'moderation',
      type: 'group',
      admin: { description: 'Writes to public.user_moderation via afterChange.' },
      fields: [
        { name: 'banned', type: 'checkbox', defaultValue: false },
        { name: 'banReason', type: 'textarea' },
        { name: 'shadowBanned', type: 'checkbox', defaultValue: false },
        { name: 'adminNotes', type: 'textarea', admin: { description: 'Internal only. Not visible to the user.' } },
      ],
    },

    // === Tags ============================================================
    {
      name: 'tags',
      type: 'select',
      hasMany: true,
      options: [
        { label: 'Tester', value: 'tester' },
        { label: 'VIP prospect', value: 'vip-prospect' },
        { label: 'Refunded', value: 'refunded' },
        { label: 'Power user', value: 'power-user' },
      ],
    },
  ] satisfies Field[],

  hooks: {
    afterRead: [hydrateLiveMetrics],
    afterChange: [onGrantCoins, onModerationChange],
  },
}
```

## Hook — hydrate live metrics

Reads `public.app_user_metrics` (created by migration
`20261125000400_app_user_metrics.sql`) and fills the virtual fields.
Runs on every read; cheap because the view is a scalar per-user lookup.

```ts
import type { CollectionAfterReadHook } from 'payload'

export const hydrateLiveMetrics: CollectionAfterReadHook = async ({ doc, req }) => {
  if (!doc?.supabaseUserId) return doc
  // Payload's Postgres adapter exposes a drizzle instance — reuse it so we
  // don't open a second pool. The view lives in schema=public.
  const rows = await req.payload.db.drizzle.execute(
    `select * from public.app_user_metrics where user_id = $1 limit 1`,
    [doc.supabaseUserId],
  )
  const m = rows?.rows?.[0]
  if (!m) return doc
  return {
    ...doc,
    watchMinutes: m.watch_minutes,
    episodesWatched: m.episodes_watched,
    dramasCompleted: m.dramas_completed,
    favoritesCount: m.favorites_count,
    watchlistCount: m.watchlist_count,
    coinBalance: m.coin_balance,
    coinLifetimeEarned: m.coin_lifetime_earned,
    coinLifetimeSpent: m.coin_lifetime_spent,
    vipState: m.vip_state,
    vipActiveUntil: m.vip_active_until,
  }
}
```

## Hook — grant coins

Posts to the `admin-grant-coins` Edge Function and clears the input fields
so the admin can run another grant without re-entering context.

```ts
import type { CollectionAfterChangeHook } from 'payload'

export const onGrantCoins: CollectionAfterChangeHook = async ({ doc, previousDoc, req, operation }) => {
  if (operation !== 'update') return doc
  const delta = doc?.grantCoins?.delta
  if (!delta || delta === previousDoc?.grantCoins?.delta) return doc

  const url = `${process.env.SUPABASE_URL!.replace(/\/$/, '')
    .replace('.supabase.co', '.functions.supabase.co')}/admin-grant-coins`

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-internal-secret': process.env.ADMIN_GRANT_COINS_SECRET!,
    },
    body: JSON.stringify({
      userId: doc.supabaseUserId,
      delta,
      reason: doc.grantCoins?.reason ?? '',
      grantedBy: req.user?.email ?? String(req.user?.id ?? 'unknown'),
    }),
  })
  if (!res.ok) throw new Error(`admin-grant-coins failed: ${res.status}`)

  // Clear the inputs. Payload's "update without hooks" prevents a loop.
  await req.payload.update({
    collection: 'app-users',
    id: doc.id,
    data: { grantCoins: { delta: null, reason: null } },
    overrideAccess: true,
    context: { skipHooks: true },
  })
  return doc
}
```

## Hook — moderation writeback

Round-trips ban/shadow-ban/notes into `public.user_moderation`. Uses the
Supabase service role key directly (no Edge Function needed — moderation
state is a plain upsert with no business logic).

```ts
import { createClient } from '@supabase/supabase-js'
import type { CollectionAfterChangeHook } from 'payload'

const supabase = () =>
  createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

export const onModerationChange: CollectionAfterChangeHook = async ({ doc, previousDoc, operation, req }) => {
  if (operation !== 'update') return doc
  const next = doc?.moderation
  const prev = previousDoc?.moderation
  const changed =
    next?.banned !== prev?.banned ||
    next?.banReason !== prev?.banReason ||
    next?.shadowBanned !== prev?.shadowBanned ||
    next?.adminNotes !== prev?.adminNotes
  if (!changed) return doc

  await supabase().from('user_moderation').upsert({
    user_id: doc.supabaseUserId,
    banned: Boolean(next?.banned),
    ban_reason: next?.banReason ?? null,
    shadow_banned: Boolean(next?.shadowBanned),
    admin_notes: next?.adminNotes ?? null,
    banned_by: next?.banned ? (req.user?.email ?? String(req.user?.id ?? 'unknown')) : null,
  })
  return doc
}
```

## Custom endpoint — upsert-by-supabase-id

The Supabase trigger POSTs here. Payload's REST API doesn't do upserts by
default, so this adds a thin custom endpoint on the collection.

```ts
// Append to AppUsers.endpoints
endpoints: [
  {
    path: '/upsert-by-supabase-id',
    method: 'post',
    handler: async (req) => {
      const body = await req.json?.() ?? req.body
      const supabaseUserId = String(body?.supabaseUserId ?? '').trim()
      if (!supabaseUserId) {
        return Response.json({ error: 'missing supabaseUserId' }, { status: 400 })
      }
      const existing = await req.payload.find({
        collection: 'app-users',
        where: { supabaseUserId: { equals: supabaseUserId } },
        limit: 1,
        overrideAccess: true,
      })
      if (existing.docs[0]) {
        const updated = await req.payload.update({
          collection: 'app-users',
          id: existing.docs[0].id,
          data: body,
          overrideAccess: true,
          context: { skipHooks: true },
        })
        return Response.json({ id: updated.id, created: false })
      }
      const created = await req.payload.create({
        collection: 'app-users',
        data: body,
        overrideAccess: true,
        context: { skipHooks: true },
      })
      return Response.json({ id: created.id, created: true })
    },
  },
],
```

## Register

```ts
// payload.config.ts
import { AppUsers } from './collections/AppUsers'

export default buildConfig({
  // ...
  collections: [
    AppUsers,
    // ...existing collections
  ],
})
```

## Verification

1. Deploy Payload with the collection + API key.
2. Set the Vault secrets in Supabase (`payload_api_url`,
   `payload_sync_api_key`) — see the migration header for the SQL.
3. Deploy the `admin-grant-coins` Edge Function and set
   `ADMIN_GRANT_COINS_SECRET` in both Supabase and Payload env.
4. Register a new user in the mobile app → confirm an AppUsers row shows up
   within a few seconds.
5. In Payload, grant +50 coins to that user → confirm the wallet balance
   bumps and a `coin_transactions` row appears with `reason='admin_adjustment'`.
6. Toggle `moderation.banned` on → confirm `public.user_moderation.banned`
   flips true for that user.
7. Manually run the reconciliation:
   `select public.payload_reconcile_recent_users();` — confirms the nightly
   back-sync works.

## Out of scope for this starter set (deferred)

- Full watch history list (link out to a filtered Watch History view).
- Reports filed / against (needs a Reports collection first).
- Grant VIP days action (easy follow-up — mirror `admin-grant-coins` with a
  `subscriptions` upsert).
- GDPR export / delete buttons (wire into the existing `delete-account`
  Edge Function).
- Payment / card info (lives in RevenueCat; never in the CMS).
