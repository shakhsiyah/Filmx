import { useEffect, useState } from 'react';
import { payload } from '@/lib/payload';
import { asMediaUrl } from '@/services/_payloadTypes';
import { shouldUseMockContent } from '@/lib/env';

/**
 * In-app branding pulled from the Payload `branding` global. Lets admins swap
 * the top-bar logo + display name + splash overlay without an app release.
 *
 * Does NOT affect the OS-level app icon or splash image — those are baked
 * into the EAS build. Only the IN-APP chrome reads these URLs.
 */
export type Branding = {
  appDisplayName: string;
  tagline: string | null;
  inAppLogoUrl: string | null;
  inAppLogoDarkUrl: string | null;
  splashLogoOverrideUrl: string | null;
};

const DEFAULTS: Branding = {
  appDisplayName: 'ORIGIN MAX',
  tagline: null,
  inAppLogoUrl: null,
  inAppLogoDarkUrl: null,
  splashLogoOverrideUrl: null,
};

let cached: Branding | null = null;
let cachedAt = 0;
const TTL_MS = 5 * 60 * 1000;

export const getBranding = async (): Promise<Branding> => {
  if (shouldUseMockContent()) return DEFAULTS;
  if (cached && Date.now() - cachedAt < TTL_MS) return cached;
  try {
    // depth=1 so the upload relations (inAppLogo / inAppLogoDark /
    // splashLogoOverride) come back as populated Media objects with their
    // .url set. At depth=0 Payload returns just the Media document ID and
    // `asMediaUrl` below would silently drop it.
    const data = await payload.findGlobal<any>('branding', 1);
    cached = {
      appDisplayName: (data?.appDisplayName as string) || DEFAULTS.appDisplayName,
      tagline: (data?.tagline as string) || null,
      inAppLogoUrl: asMediaUrl(data?.inAppLogo) ?? null,
      inAppLogoDarkUrl: asMediaUrl(data?.inAppLogoDark) ?? null,
      splashLogoOverrideUrl: asMediaUrl(data?.splashLogoOverride) ?? null,
    };
    cachedAt = Date.now();
    return cached;
  } catch {
    return DEFAULTS;
  }
};

export const invalidateBranding = (): void => {
  cached = null;
  cachedAt = 0;
};

/**
 * React hook — components that render the logo use this so a Payload edit
 * flows into the UI on the next cache refresh (max 5 min) without a reload.
 */
export const useBranding = (): Branding => {
  const [b, setB] = useState<Branding>(cached ?? DEFAULTS);
  useEffect(() => {
    let cancelled = false;
    getBranding().then((v) => { if (!cancelled) setB(v); });
    return () => { cancelled = true; };
  }, []);
  return b;
};
