# Step 1 — Payload CMS: MonetizationSettings global

Add this global to your `Filmx-cms` repo so admins can tune rewarded-ad caps
and coin values without a redeploy.

## File — `src/globals/MonetizationSettings.ts`

```ts
import type { GlobalConfig } from 'payload'

export const MonetizationSettings: GlobalConfig = {
  slug: 'monetization-settings',
  admin: {
    group: 'Monetization',
    description:
      'Rewarded-ad configuration. Changes take effect within ~5 minutes on mobile ' +
      '(client cache TTL) and immediately in Edge Functions.',
  },
  // Globals that drive mobile UX must be publicly readable.
  access: { read: () => true },
  fields: [
    {
      name: 'rewardedAdEnabled',
      type: 'checkbox',
      defaultValue: true,
      admin: {
        description: 'Master switch. When off, the Watch-ad buttons are hidden and the Edge Function refuses to credit.',
      },
    },
    {
      name: 'dailyLimitPerUser',
      type: 'number',
      required: true,
      defaultValue: 5,
      min: 0,
      max: 100,
      admin: {
        description: 'Max rewarded ads one user can be credited for in a UTC day.',
      },
    },
    {
      name: 'coinsPerAd',
      type: 'number',
      required: true,
      defaultValue: 10,
      min: 0,
      admin: {
        description: 'Coins awarded for the "Watch an ad, get coins" flow.',
      },
    },
    {
      name: 'allowEpisodeUnlockViaAd',
      type: 'checkbox',
      defaultValue: true,
      admin: {
        description: 'When off, the Episode-lock overlay hides its "Watch ad to unlock" option.',
      },
    },
    {
      name: 'ssvPublicKeyUrl',
      type: 'text',
      defaultValue: 'https://www.gstatic.com/admob/reward/verifier-keys.json',
      admin: {
        description: 'Only consumed by the admob-ssv Edge Function (Step 4). Leave default unless rotating.',
      },
    },
  ],
}
```

## Register it in `payload.config.ts`

```ts
import { MonetizationSettings } from './globals/MonetizationSettings'

export default buildConfig({
  // ...
  globals: [
    MonetizationSettings,
    // ...other globals
  ],
})
```

## After deploying Payload

- Visit Payload Admin → Globals → Monetization → Monetization Settings
- Set initial values (or keep defaults)
- The mobile client caches for 5 minutes; Edge Functions re-fetch every invocation

## Verification

```bash
curl https://<your-payload-domain>/api/globals/monetization-settings
# Should return the JSON object with the five fields above.
```

If this 404s, the mobile client + Edge Function will silently fall back to the hardcoded defaults (`dailyLimitPerUser=5`, `coinsPerAd=10`) — nothing breaks, but admins can't tune without a redeploy.
