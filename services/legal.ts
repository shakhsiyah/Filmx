import { payload } from '@/lib/payload';
import { shouldUseMockContent } from '@/lib/env';

export type LegalSlug =
  | 'user-policy'
  | 'privacy-policy'
  | 'terms-of-service'
  | 'cookie-policy'
  | 'eula'
  | 'dmca'
  | 'customer-support';

export type LegalSection = { heading: string; body: string };

export type LegalDocument = {
  slug: LegalSlug;
  title: string;
  version: string;
  effectiveDate: string;
  intro?: string;
  sections: LegalSection[];
  contactEmail?: string;
};

// Baked-in fallback used when the CMS is unreachable in mock mode or when a
// brand-new environment hasn't run `pnpm seed:legal` yet. Keeps the screen
// from looking broken.
const FALLBACK: Pick<LegalDocument, 'title' | 'intro' | 'sections'> = {
  title: 'Document unavailable',
  intro: "We couldn't load this document. Please check your connection and try again.",
  sections: [],
};

export const getLegalDocument = async (slug: LegalSlug): Promise<LegalDocument | null> => {
  if (shouldUseMockContent()) {
    return {
      slug,
      title: `${slug} (mock)`,
      version: '0.0',
      effectiveDate: new Date().toISOString(),
      intro: FALLBACK.intro,
      sections: FALLBACK.sections,
    };
  }
  try {
    const res = await payload.find<any>('legal-documents', {
      where: { slug: { equals: slug }, published: { equals: true } },
      limit: 1,
      depth: 0,
    });
    const doc = res.docs?.[0];
    if (!doc) return null;
    return {
      slug: doc.slug,
      title: doc.title ?? FALLBACK.title,
      version: String(doc.version ?? '1.0'),
      effectiveDate: doc.effectiveDate ?? new Date().toISOString(),
      intro: doc.intro ?? undefined,
      sections: Array.isArray(doc.sections)
        ? doc.sections.map((s: any) => ({ heading: s.heading ?? '', body: s.body ?? '' }))
        : [],
      contactEmail: doc.contactEmail ?? undefined,
    };
  } catch {
    return null;
  }
};
