# App Store / Play Store review notes

Paste into App Store Connect → App Review Information → Notes.
Google Play equivalent goes under Store listing → Store listing contact details / Review notes.

Fill in `__PLACEHOLDER__` fields before pasting.

---

## Reviewer test account

Required by Apple for any app behind auth. Create a real account specifically
for review, store creds somewhere safe (1Password / team secrets).

```
Email:    reviewer@filmx.app
Password: __REVIEWER_PASSWORD__

Starting state:
- Email is already verified so sign-in works immediately
- Wallet contains 500 coins so the reviewer can test paid-episode unlock without an IAP
- Not a VIP so VIP episodes stay locked (reviewer can verify the paywall)
- 3 episodes already in watch_history so Continue Watching is non-empty
```

Set this up in the Supabase dashboard — Auth → Users → Add user → confirm email,
then run:

```sql
insert into public.coin_transactions (user_id, delta, reason, reference_id)
values ('<reviewer-user-id>', 500, 'admin_adjustment', 'reviewer-grant');
```

---

## IAP sandbox testing

```
In-app purchases:
- All coin packs are consumable
- VIP (weekly/monthly/annual) are auto-renewing subscriptions
- Sandbox prices match retail

To test VIP purchase:
1. Sign in with the reviewer account
2. Tap the gold "Go VIP" button on the Home top bar
3. Pick Weekly ($4.99) — fastest approval cycle
4. App Store sandbox popup → confirm
5. Within 10 seconds, VIP status activates:
   - Profile shows "VIP · expires in 7 days"
   - All previously locked episodes become playable

To test Restore Purchases:
Settings → Account → Restore purchases
```

---

## Account deletion (Apple requirement 5.1.1(v))

```
To delete the account:
1. Go to Profile tab → Settings
2. Scroll to ACCOUNT ACTIONS section at the bottom
3. Tap "Delete account"
4. Confirm the destructive dialog

Account is deleted immediately:
- Auth record removed
- All personal data cascaded: profile, watch history, watchlist, likes,
  reviews, wallet, subscriptions, unlocks, reward claims, notifications
- RevenueCat customer entry also deleted (non-blocking)
- User is signed out and returned to the onboarding flow

Re-using the same email to sign up again is permitted.
```

---

## Mature content

```
Content rating: 17+ due to romance/thriller themes
- No explicit sexual content
- No graphic violence
- No gambling, no user-to-user chat
- All content is professionally produced short-form drama
- Episodes are 60–180 seconds
```

---

## Why we use location / contacts / etc.

Default: the app does not request any of these permissions. If any permission
is added later, document the user-facing reason here so Apple's Permission
Purpose review passes.

---

## Push notifications

```
Permission is requested after the user signs in (not at launch).
Notifications are used for:
- New episode releases on dramas the user has watched
- Daily check-in reward reminders
- Coin / VIP purchase confirmations
- Promotional offers (user can opt out per-kind in Settings)

Users can disable all notifications in iOS Settings → Filmx → Notifications,
or per-kind inside the app at Profile → Settings → Notifications.
```

---

## Streaming backend

```
Video streams from Cloudflare R2 via short-lived signed URLs (5 min TTL).
Sign-URL requests pass through a Supabase Edge Function that verifies the
user's entitlement (free / coin-unlocked / VIP) before returning a URL.
No raw stream URLs are ever embedded in the app binary.
```

---

## Rejection-risk hot spots

Pre-empt these common reviewer questions:

| Reviewer concern | Our answer |
|---|---|
| "Where is the sign-in bypass test account?" | See above, reviewer@filmx.app |
| "The app allows HTTP connections" | No — ATS is strict. `NSAllowsArbitraryLoads` has been removed for release (see F10 in security-audit.md). |
| "In-app purchases don't restore" | Settings → Account → Restore purchases is wired to `Purchases.restorePurchases()` from RevenueCat. |
| "Account deletion is just 'deactivate', not delete" | Hard delete. Auth row + all public.* FK-cascaded tables gone within 1 second. See `supabase/functions/delete-account/index.ts`. |
| "No clear price display" | Every paywall shows coin cost + currency equivalent. Subscription screen shows auto-renewal terms + cancel instructions. |
| "Child-directed app without parental controls" | Not a child-directed app — rated 17+ for romance/thriller themes. |

---

## Attribution / 3rd-party acknowledgements

Expo, React Native, Supabase, RevenueCat, Payload CMS, Cloudflare — all MIT / Apache 2 or similar.
No tracking SDKs, no ad SDKs (yet — rewarded ads are documented but not integrated).

---

## Support contact

Primary: support@filmx.app
Business: hello@filmx.app
