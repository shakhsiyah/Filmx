import { useEffect, useState } from 'react';
import { payload } from '@/lib/payload';
import { shouldUseMockContent } from '@/lib/env';

/**
 * Copy and behaviour for the mobile Register screen, pulled from the Payload
 * `auth-screens` global. Lets product change headings, CTAs, labels and
 * policy URLs without an app release. Login copy is still hardcoded; extend
 * here when needed.
 */
export type AuthScreens = {
  register: {
    title: string;
    subtitle: string;
    nameLabel: string;
    namePlaceholder: string;
    nameRequired: boolean;
    emailLabel: string;
    emailPlaceholder: string;
    passwordLabel: string;
    passwordPlaceholder: string;
    submitButtonText: string;
    signInPromptText: string;
    signInLinkText: string;
  };
  terms: {
    required: boolean;
    agreementText: string;
    termsUrl: string;
    privacyUrl: string;
  };
};

const DEFAULTS: AuthScreens = {
  register: {
    title: 'Create account',
    subtitle: 'Start streaming in under a minute.',
    nameLabel: 'Name',
    namePlaceholder: 'Your name',
    nameRequired: false,
    emailLabel: 'Email',
    emailPlaceholder: 'you@example.com',
    passwordLabel: 'Password',
    passwordPlaceholder: 'At least 8 characters',
    submitButtonText: 'Create account',
    signInPromptText: 'Already have an account?',
    signInLinkText: 'Sign in',
  },
  terms: {
    required: true,
    agreementText: 'I agree to the Terms and Privacy Policy',
    termsUrl: 'https://originmax.ai/terms',
    privacyUrl: 'https://originmax.ai/privacy',
  },
};

let cached: AuthScreens | null = null;
let cachedAt = 0;
const TTL_MS = 5 * 60 * 1000;

export const getAuthScreens = async (): Promise<AuthScreens> => {
  if (shouldUseMockContent()) return DEFAULTS;
  if (cached && Date.now() - cachedAt < TTL_MS) return cached;
  try {
    const data = await payload.findGlobal<any>('auth-screens');
    cached = {
      register: {
        title: data?.registerTitle || DEFAULTS.register.title,
        subtitle: data?.registerSubtitle || DEFAULTS.register.subtitle,
        nameLabel: data?.nameLabel || DEFAULTS.register.nameLabel,
        namePlaceholder: data?.namePlaceholder || DEFAULTS.register.namePlaceholder,
        nameRequired: Boolean(data?.nameRequired),
        emailLabel: data?.emailLabel || DEFAULTS.register.emailLabel,
        emailPlaceholder: data?.emailPlaceholder || DEFAULTS.register.emailPlaceholder,
        passwordLabel: data?.passwordLabel || DEFAULTS.register.passwordLabel,
        passwordPlaceholder: data?.passwordPlaceholder || DEFAULTS.register.passwordPlaceholder,
        submitButtonText: data?.submitButtonText || DEFAULTS.register.submitButtonText,
        signInPromptText: data?.signInPromptText || DEFAULTS.register.signInPromptText,
        signInLinkText: data?.signInLinkText || DEFAULTS.register.signInLinkText,
      },
      terms: {
        required: data?.requireTermsAgreement !== false,
        agreementText: data?.termsAgreementText || DEFAULTS.terms.agreementText,
        termsUrl: data?.termsUrl || DEFAULTS.terms.termsUrl,
        privacyUrl: data?.privacyUrl || DEFAULTS.terms.privacyUrl,
      },
    };
    cachedAt = Date.now();
    return cached;
  } catch {
    return DEFAULTS;
  }
};

export const invalidateAuthScreens = (): void => {
  cached = null;
  cachedAt = 0;
};

export const useAuthScreens = (): AuthScreens => {
  const [v, setV] = useState<AuthScreens>(cached ?? DEFAULTS);
  useEffect(() => {
    let cancelled = false;
    getAuthScreens().then((val) => { if (!cancelled) setV(val); });
    return () => { cancelled = true; };
  }, []);
  return v;
};
