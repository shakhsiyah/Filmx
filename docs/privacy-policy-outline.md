# Privacy Policy — outline

**⚠️ Not legal advice.** This is a structural template to brief your lawyer or
a template service (Termly, Iubenda, PrivacyPolicies.com). The App Store
requires a working privacy policy URL before submission. Both stores'
Data Safety / App Privacy forms also rely on these answers.

Fill `__PLACEHOLDER__` values. Host the final version at `https://filmx.app/privacy`
(or any public URL — the submission just needs it to resolve).

---

## 1. Who we are

Filmx is operated by `__LEGAL_ENTITY_NAME__`, registered in `__JURISDICTION__`.
For privacy questions: `privacy@filmx.app`.

For EU/UK users: our Data Protection Officer is `__DPO_NAME_OR_"none required"__`.

---

## 2. What we collect

| Category | Data | Why | Where it lives |
|---|---|---|---|
| Account | Email, display name, avatar URL, country, preferred language, date of birth (optional) | To create your account, personalise the app | Supabase (EU region) |
| Device | Device model, OS version, app version, Expo push token, locale | Push notifications, crash debugging, bug triage | Supabase |
| Viewing | Episodes watched, playback position, completion, likes, watchlist, favourites, reviews, interactive-story choices | Progress sync across devices, personalised recommendations | Supabase |
| Monetisation | Coin wallet balance, purchase receipts (platform transaction ID only), subscription status, reward claims | Billing, entitlement, fraud prevention | Supabase |
| Telemetry | Playback events (started/completed/buffered/errored), quality, session duration | Product improvement, bug triage. Aggregated after 90 days, raw rows purged after 180 days. | Supabase |
| Content reports | What you reported, when | Moderation and safety | Payload CMS |

We do **not** collect:
- Location (no GPS, no coarse location)
- Contacts, calendar, photo library (no permission requested)
- Microphone or camera data
- Browsing history outside the app
- Social-graph data from third parties

---

## 3. How we use it

- Deliver the app and process in-app purchases
- Recommend content based on what you've watched / liked
- Send push notifications you've opted in to (per-category toggles)
- Debug issues, improve the product
- Detect fraud, enforce fair-use policies on rewarded ads and coins

We do **not** sell personal data. We do **not** share it with ad networks
(there are no third-party ad SDKs integrated as of launch).

---

## 4. Sharing

| Recipient | Purpose | Jurisdiction |
|---|---|---|
| Apple / Google | Receipt verification, IAP delivery | US |
| RevenueCat | Subscription + IAP management | US |
| Cloudflare | Video + image CDN delivery | global |
| Supabase | Database, auth, Edge Functions | EU |
| Expo | Push notification delivery | US |

Each third party has their own privacy policy, linked below.

---

## 5. Retention

- Account data: retained while your account is active
- On account deletion: all personal data is hard-deleted within 24 hours
  (except anonymised audit logs retained for 2 years for fraud / dispute resolution)
- Receipt records: retained 7 years for tax / financial compliance (store
  receipts only; no card numbers — we never see them)
- Content reports: retained 2 years with the reporter's UUID replaced by
  `[deleted]` once the reporter deletes their account

---

## 6. Your rights

Under GDPR / CCPA / equivalent:

- **Access:** email `privacy@filmx.app` — we return a JSON export within 30 days
- **Correction:** Profile → Edit, or via email
- **Deletion:** Settings → Account → Delete account (immediate, in-app) or email
- **Portability:** data export in JSON on request
- **Objection:** opt out of notifications in Settings; opt out of personalisation
  by deleting your watch history (same screen)
- **Complaint:** your local data protection authority

---

## 7. Children

Filmx is rated 17+. We don't knowingly collect data from under-17s. If you
believe a minor has created an account, email `privacy@filmx.app` and we'll
delete it.

---

## 8. Changes

We'll notify you of material changes via in-app notification + email at least
30 days before they take effect. The latest version is always at
`https://filmx.app/privacy` with a Last-updated date at the top.

---

## 9. Contact

`privacy@filmx.app`
`__LEGAL_ENTITY_ADDRESS__`

---

## For your lawyer / template service

The data-collection matrix in §2 is the authoritative list — make sure the
final policy lists all of it and no more. If you add any of the following
later, the policy needs updating + Apple App Privacy nutrition label updated:

- Any crash reporting SDK (Sentry, Firebase Crashlytics) → add crash data
- Any ad SDK (AdMob) → add device identifiers, ad-interaction data
- Any analytics SDK (Amplitude, Mixpanel) → add usage analytics
- In-app chat / comments → add user-generated content
- Social sign-in (Apple/Google/Facebook) → add profile data from those providers

The Expo / React Native base alone does not collect anything without you
explicitly wiring an SDK. Current state of the project is as described above.
