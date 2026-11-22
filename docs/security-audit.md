# Security Audit — Filmx

Reviewed: all 10 Supabase migrations, 8 Edge Functions, 3 server-side `SECURITY DEFINER` RPCs, Payload CMS access controls, R2 signed-URL flow, mobile client secrets surface.

Each finding has a severity (🔴 critical / 🟠 high / 🟡 medium / 🔵 low), a concrete reproduction, and a patch. Severity reflects impact assuming the app is in **production with real users**.

Status key: ⚠️ needs fixing · ✓ acceptable risk · 💡 improvement

---

## 🔴 Critical

### F1 — `unlock_episode_with_coins` trusts client-supplied `p_cost` ✅ **FIXED**

**Resolution landed in** `supabase/migrations/20261118000300_server_verified_rpcs.sql` + `supabase/functions/unlock-episode/`. Mobile now invokes the Edge Function; it fetches the real price from Payload (episode override → drama default → 15) and calls `unlock_episode_server` under service role.

**Follow-up operator step:** After confirming all mobile clients are on the new build, revoke the old client-callable RPC:

```sql
revoke execute on function public.unlock_episode_with_coins(text, text, integer) from authenticated;
```

Keep the function definition for the audit record; just drop the grant.

---

### F1 (original)

**File:** `supabase/migrations/20261117000800_server_functions.sql:10-59`

**Issue:** The RPC accepts `p_cost` from the mobile caller and deducts exactly that much. A malicious client can unlock a 50-coin episode by calling `unlock_episode_with_coins(dramaId, episodeId, 1)`.

**Impact:** Any authenticated user can unlock any coin-locked episode for 1 coin, bypassing the entire paywall.

**Reproduction:**
```ts
await supabase.rpc('unlock_episode_with_coins', {
  p_drama_id: 'any',
  p_episode_id: 'premium_episode_id',
  p_cost: 1,   // ← would normally be 20
});
```

**Fix:** The RPC must fetch the real price server-side. Two options:

- **Option A (clean):** Mirror an `episode_catalog(episode_id, coin_price, access, drama_id)` table in Supabase that Payload populates via a webhook on episode publish. RPC reads from it.
- **Option B (quick):** Edge Function wrapper — `unlock-episode` function fetches the episode from Payload, verifies the price, then calls the RPC with the server-verified cost. The RPC's `p_cost` argument is removed.

Patch sketch for Option B:

```ts
// supabase/functions/unlock-episode/index.ts
const ep = await fetch(`${PAYLOAD_API_URL}/api/episodes/${id}?depth=0`).then(r => r.json());
if (ep.access !== 'coins') return json({ error: 'not_purchasable' }, 400);
const realCost = ep.coinPrice ?? ep.drama?.defaultCoinPrice ?? 15;
return admin.rpc('unlock_episode_with_coins', {
  p_drama_id: ep.drama,
  p_episode_id: ep.id,
  p_cost: realCost,
});
```

### F2 — `claim_reward_task` trusts client-supplied `p_reward_coins` ✅ **FIXED**

**Resolution landed in** the same migration + `supabase/functions/claim-reward/`. Mobile now invokes the Edge Function with only the `taskId`; the function reads `rewardCoins` and cooldown from Payload and computes the period key server-side (preventing period-key spoofing to re-claim).

**Follow-up operator step:**

```sql
revoke execute on function public.claim_reward_task(text, text, text, integer) from authenticated;
```

---

### F2 (original)

**File:** `supabase/migrations/20261117000800_server_functions.sql:65-104`

**Issue:** Same class of bug. A client passes the number of coins they want awarded.

**Impact:** Any user can award themselves unlimited coins per task period.

**Reproduction:**
```ts
await supabase.rpc('claim_reward_task', {
  p_task_id: 'rwt_daily',
  p_task_kind: 'daily_checkin',
  p_period_key: '2026-11-17',
  p_reward_coins: 1000000,  // ← actual task awards 5
});
```

**Fix:** Same pattern as F1 — Edge Function fetches the task from Payload, reads the real `rewardCoins`, passes it to the RPC. Remove `p_reward_coins` from the RPC signature.

### F3 — `validate-iap` grants 500 coins to any authenticated caller ⚠️

**File:** `supabase/functions/validate-iap/index.ts:88-92`

**Issue:** `verifyReceipt()` is a TODO stub that returns `{ ok: true, coins: 500 }` for any input.

**Impact:** Any user with a valid JWT can call `validate-iap` with a fake receipt and get 500 coins added to their wallet. Infinitely.

**Reproduction:**
```ts
await supabase.functions.invoke('validate-iap', {
  body: { platform: 'ios', productSku: 'any', transactionId: 'fake-' + Math.random(), receipt: 'junk' },
});
```

**Fix (immediate):** Gate the function behind a `IAP_VERIFICATION_ENABLED=false` env flag; return `503 not_implemented` until real verification is wired. Do **not** deploy this to production as-is.

**Fix (real):** Implement the Apple App Store Server API verification (verifyReceipt v2 + JWS decoding) and Google Play Developer API verification before shipping. RevenueCat's SDK handles both — if you adopt RevenueCat for coin IAPs too, this whole function can just forward to the revenuecat-webhook flow instead.

---

## 🟠 High

### F4 — `grant-ad-reward` writes `drama_id: 'via-ad'` placeholder ⚠️

**File:** `supabase/functions/grant-ad-reward/index.ts:73`

**Issue:** When unlocking an episode via a rewarded ad, the function inserts `drama_id: 'via-ad'` as a literal string. The real drama id is never fetched or validated.

**Impact:** Unlocks are created with garbage drama ids, so downstream queries (My List → Purchased) can't find them. Low security impact but silent data corruption.

**Fix:** Before inserting, fetch the episode from Payload to get its real `drama` id:

```ts
const ep = await fetch(`${PAYLOAD_API_URL}/api/episodes/${body.episodeId}?depth=0`).then(r => r.json());
if (!ep || ep.status !== 'published') return json({ granted: false, reason: 'not_eligible' });
await admin.from('episode_unlocks').insert({
  user_id: user.id,
  drama_id: typeof ep.drama === 'string' ? ep.drama : ep.drama?.id,
  episode_id: body.episodeId,
  source: 'promo',
  coins_spent: 0,
});
```

### F5 — `expire-vip` fails open when `CRON_SECRET` is unset ⚠️

**File:** `supabase/functions/expire-vip/index.ts:23`

**Issue:**
```ts
if (CRON_SECRET && req.headers.get('x-cron-secret') !== CRON_SECRET) {
  return new Response('forbidden', { status: 403 });
}
```
If `CRON_SECRET` is unset, the check is skipped → **any anonymous caller can trigger VIP expiry**.

**Impact:** Denial of service — someone can force-expire active VIPs. Not a data loss (expire-vip only flips `is_vip=false`; RevenueCat is still the source of truth and will re-grant on next sync).

**Fix:** Fail closed:
```ts
if (!CRON_SECRET || req.headers.get('x-cron-secret') !== CRON_SECRET) {
  return new Response('forbidden', { status: 403 });
}
```

### F6 — `process-video/callback` fails open when `ENCODER_WEBHOOK_SECRET` is unset ⚠️

**File:** `supabase/functions/process-video/index.ts:67-69`

**Issue:** Same fail-open pattern as F5. If the secret isn't set, anyone can POST a callback claiming a video job is complete with an attacker-chosen `hlsMasterKey`. That key gets written back to the Payload episode. Subsequent `sign-episode-url` calls will hand out signed R2 URLs for the attacker-controlled path — which could serve content from a different bucket or arbitrary key within your bucket.

**Impact:** Content redirection attack. Severity depends on R2 bucket layout.

**Fix:** Same as F5 — fail closed.

---

## 🟡 Medium

### F7 — Payload Episodes + Dramas have unrestricted read access 💡

**Files:** `Filmx-cms/src/collections/Episodes.ts:10`, `Filmx-cms/src/collections/Dramas.ts:10`

**Issue:** `access.read: () => true` means the public REST API returns **all** episodes and dramas, including drafts, scheduled, and archived.

**Impact:** Enumerable preview of unreleased content. Not a secret leak, but spoilers and leak of editorial plans.

**Fix:** Gate by status unless the caller is a CMS admin:

```ts
access: {
  read: ({ req: { user } }) => {
    if (user) return true;  // admins see everything
    return { status: { equals: 'published' } };
  },
  // ... rest unchanged
},
```

Apply to both `dramas` and `episodes` collections.

### F8 — `sign-episode-url` fetches episode from unauthenticated Payload API 💡

**File:** `supabase/functions/sign-episode-url/index.ts:109`

**Issue:** Follows from F7 — the function trusts whatever Payload returns. If an attacker races to call `sign-episode-url` for a draft episode's id (which they can enumerate via F7's hole), the function still checks `ep.status !== 'published'` and returns 403. So F8 is mitigated — but only because of the one defensive check on line 61. If that check were removed, F7 would become directly exploitable.

**Fix:** None required beyond fixing F7. Low priority on its own.

### F9 — `validate-iap` is not rate-limited per user 💡

**File:** `supabase/functions/validate-iap/index.ts`

**Issue:** Before F3 is fixed: unlimited coin-granting. After F3: unlimited receipt verification attempts per user. Apple/Google rate-limit the upstream verification endpoints, but a flood of requests still costs us.

**Fix:** Add a per-user counter similar to `grant-ad-reward`:
```ts
const { count } = await admin.from('purchase_transactions')
  .select('id', { head: true, count: 'exact' })
  .eq('user_id', user.id)
  .gte('created_at', new Date(Date.now() - 60_000).toISOString());
if ((count ?? 0) > 10) return json({ error: 'rate_limited' }, 429);
```

### F10 — Mobile app runs with `NSAllowsArbitraryLoads: true` ⚠️ (before App Store submission)

**File:** `app.json:12`

**Issue:** Added for dev to reach Payload over the LAN via plain HTTP. Must be removed before submission.

**Impact:** App Store review rejects apps that allow arbitrary HTTP without a documented justification. Also removes TLS for all traffic — security regression.

**Fix:**
```jsonc
"ios": {
  "supportsTablet": true,
  "bundleIdentifier": "com.originmax1.app"
  // "infoPlist": { ... }  ← remove entirely once prod uses HTTPS everywhere
}
```

Prerequisite: Payload deployed behind HTTPS (Vercel does this automatically with `*.vercel.app` or a custom domain with cert).

---

## 🔵 Low

### F11 — Supabase service-role key + R2 secrets shared in chat history

**Files:** `Filmx-cms/.env`

**Issue:** In an earlier debugging session, your `cat .env` output appeared in Claude chat logs. The chat history is only on your machine, but if you ever share logs or back them up, those secrets travel too.

**Fix:** Rotate (one-time action, 5 min):
- **Supabase service role key:** Supabase dashboard → Project Settings → API → Reset service_role key. Update `SUPABASE_SERVICE_ROLE_KEY` in function secrets.
- **R2 keys:** Cloudflare → R2 → Manage R2 API tokens → delete current, create new. Update `.env` + Vercel env vars.
- **DB password:** Supabase → Project Settings → Database → Reset. Update `DATABASE_URI`.

### F12 — SecureStore adapter fragments tokens in multiple keys

**File:** `lib/supabase.ts:7-50`

**Issue:** Chunking JWTs across multiple SecureStore keys using a `__chunks__:N` sentinel. On a compromised device (jailbroken, keychain accessed), multiple reads are required to reassemble. Very low exploitability.

**Fix:** Not required. Chunking is a defensive accommodation for iOS's 2KB value limit.

### F13 — `delete-account` doesn't scrub Payload-side user references 💡

**File:** `supabase/functions/delete-account/index.ts`

**Issue:** When a user is deleted from Supabase, their `reporterUserId` in Payload's `content-reports` collection still contains their old UUID. Harmless for moderation retention, but technically a "linkable identifier" that outlives the account.

**Fix (optional, for GDPR):** After the auth.users delete, PATCH the Payload content-reports where `reporterUserId` matches:
```ts
await fetch(`${PAYLOAD_API_URL}/api/content-reports?where[reporterUserId][equals]=${user.id}`, {
  method: 'PATCH',
  headers: { ... },
  body: JSON.stringify({ reporterUserId: '[deleted]' }),
});
```

---

## ✓ Verified safe

- **RLS coverage:** Every user-owned table has RLS enabled. `coin_wallets`, `coin_transactions`, `episode_unlocks` are read-only for clients; writes go through SECURITY DEFINER RPCs.
- **`audit_logs`:** RLS enabled with no SELECT policy → clients cannot read. Only service role / Edge Functions can.
- **`playback_events`:** Clients can INSERT their own events (RLS checks `auth.uid() = user_id`). Cannot read back — analytics is server-side only.
- **`send-notification`** fails closed when `SEND_NOTIFICATION_SECRET` is unset (the `!INTERNAL_SECRET || ...` pattern short-circuits correctly on this one).
- **`revenuecat-webhook`** fails closed when `REVENUECAT_WEBHOOK_SECRET` is unset.
- **`handle_new_auth_user` trigger** now has defensive EXCEPTION blocks; a failed profile insert doesn't abort signup.
- **`delete-account`** writes an audit_log row BEFORE the delete so we retain the record after the user row is cascaded away.
- **R2 signed URLs** are short-lived (5 min). Even if F2 (stolen wallet) happens, the attacker can't bookmark the stream URL.
- **Supabase anon key in mobile bundle** is correct — RLS + user JWT are what gate access, not the anon key.
- **RevenueCat public SDK keys in mobile bundle** are correct — RC verifies receipts server-side.

---

## Priority order for fixes

Before taking real payments, in order:

1. **F3** (fake IAPs grant coins) — gate behind env flag immediately
2. **F1** (coin-unlock cost spoofing) — wire via Edge Function
3. **F2** (reward amount spoofing) — same pattern as F1
4. **F5, F6** (fail-open secret checks) — one-line changes each
5. **F4** (ad-grant drama_id placeholder) — fetch real id
6. **F10** (`NSAllowsArbitraryLoads`) — must remove for App Store
7. **F11** (rotate leaked keys)
8. **F7** (Payload read access) — one-time collection change
9. **F9** (rate limiting) — only matters at scale

Items F8, F12, F13 are improvements, not blockers.

---

## Patches to land now

I'll ship fixes for the quickest wins (F5, F6, F4) and the critical fix for F3 (gate behind env flag) in the next commit.
