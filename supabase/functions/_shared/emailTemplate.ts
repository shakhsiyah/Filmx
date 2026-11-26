// Shared helper: render a transactional email template whose copy lives
// in Payload, wrapping it in a brand-styled HTML shell that stays in code.
//
// Content lives in CMS, layout lives here. Admins can tweak copy without
// a deploy, but they can't break email rendering in Outlook/Gmail by
// editing CSS.
//
// Variable syntax is Mustache-lite: `{{varName}}` — no logic. All
// variables are HTML-escaped to prevent injection in case an admin ever
// pastes untrusted text into a template field.
//
// Falls back to a hardcoded default if:
//   - Payload is unreachable / errors
//   - The template is missing
//   - The template is marked disabled
// So password reset never breaks because of a CMS problem.

// deno-lint-ignore-file no-explicit-any

const PAYLOAD_API_URL = Deno.env.get('PAYLOAD_API_URL');
const PAYLOAD_API_KEY = Deno.env.get('PAYLOAD_API_KEY');
// Used only when the template is missing/disabled/empty fromEmail. Kept
// as a safety net so password reset never fails on a bad CMS edit.
const FALLBACK_FROM = Deno.env.get('PASSWORD_RESET_FROM') ?? 'no-reply@originmax.ai';
const FALLBACK_FROM_NAME = Deno.env.get('APP_NAME') ?? 'Origin Max';

export type EmailSlug = 'password-reset-request' | 'password-reset-confirm';

export type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
  // Resend expects a single `from` string. We build `"Name <addr@domain>"`
  // when the template carries a display name, else just the raw address.
  from: string;
};

type Template = {
  slug: EmailSlug;
  enabled: boolean;
  fromName?: string;
  fromEmail?: string;
  subject: string;
  preheader?: string;
  heading: string;
  intro?: string;
  outro?: string;
};

type Vars = Record<string, string | number | null | undefined>;

// Baked-in fallbacks. Kept in sync with src/seed/emailTemplates.ts in
// Filmx-cms so running the seed produces the same copy that's hardcoded
// here. If the CMS is wiped or unreachable, we send these instead.
const DEFAULTS: Record<EmailSlug, Template> = {
  'password-reset-request': {
    slug: 'password-reset-request',
    enabled: true,
    fromName: FALLBACK_FROM_NAME,
    fromEmail: FALLBACK_FROM,
    subject: 'Your {{appName}} password reset code',
    preheader: 'Enter this code to reset your password.',
    heading: 'Reset your password',
    intro: 'Enter the code below in the {{appName}} app to set a new password.',
    outro:
      "This code expires in {{expiresIn}} and can only be used once. If you didn't request this, you can safely ignore the email.",
  },
  'password-reset-confirm': {
    slug: 'password-reset-confirm',
    enabled: true,
    fromName: FALLBACK_FROM_NAME,
    fromEmail: FALLBACK_FROM,
    subject: 'Your {{appName}} password was changed',
    preheader: "If this wasn't you, contact support immediately.",
    heading: 'Your password was changed',
    intro:
      "The password for your {{appName}} account was just updated. You've been signed out of all other devices.",
    outro:
      "Didn't make this change? Reply to this email immediately — someone may have access to your account.",
  },
};

export async function renderEmailTemplate(
  slug: EmailSlug,
  vars: Vars,
): Promise<RenderedEmail> {
  const template = await loadTemplate(slug);
  const subject = interpolate(template.subject, vars);
  const heading = interpolate(template.heading, vars);
  const preheader = template.preheader ? interpolate(template.preheader, vars) : '';
  const intro = template.intro ? interpolate(template.intro, vars) : '';
  const outro = template.outro ? interpolate(template.outro, vars) : '';
  // The CTA block is only populated if vars.code is present — currently
  // only the request email has an OTP to display. Adding button-style CTAs
  // for other templates later: pass vars.ctaLabel + vars.ctaUrl.
  const code = vars.code ? String(vars.code) : null;

  const fromEmail = template.fromEmail || FALLBACK_FROM;
  const fromName = (template.fromName || '').trim();
  const from = fromName ? `${fromName} <${fromEmail}>` : fromEmail;

  return {
    subject,
    from,
    html: shellHtml({ preheader, heading, intro, outro, code }),
    text: shellText({ heading, intro, outro, code }),
  };
}

async function loadTemplate(slug: EmailSlug): Promise<Template> {
  if (!PAYLOAD_API_URL || !PAYLOAD_API_KEY) return DEFAULTS[slug];
  try {
    const url =
      `${PAYLOAD_API_URL.replace(/\/$/, '')}/api/email-templates` +
      `?where[slug][equals]=${encodeURIComponent(slug)}&limit=1&depth=0`;
    const res = await fetch(url, {
      headers: { Authorization: `users API-Key ${PAYLOAD_API_KEY}` },
      // Keep this fast — we don't want a slow Payload to drag out the
      // user-facing reset request.
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) throw new Error(`payload ${res.status}`);
    const body = await res.json();
    const doc = body?.docs?.[0];
    if (!doc || doc.enabled === false) return DEFAULTS[slug];
    return {
      slug,
      enabled: Boolean(doc.enabled),
      fromName: doc.fromName ?? DEFAULTS[slug].fromName,
      fromEmail: doc.fromEmail ?? DEFAULTS[slug].fromEmail,
      subject: doc.subject ?? DEFAULTS[slug].subject,
      preheader: doc.preheader ?? DEFAULTS[slug].preheader,
      heading: doc.heading ?? DEFAULTS[slug].heading,
      intro: doc.intro ?? DEFAULTS[slug].intro,
      outro: doc.outro ?? DEFAULTS[slug].outro,
    };
  } catch (err) {
    console.warn(`[emailTemplate] fetch ${slug} failed, using default:`, err);
    return DEFAULTS[slug];
  }
}

function interpolate(template: string, vars: Vars): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, name) => {
    const raw = vars[name];
    if (raw === undefined || raw === null) return match;
    return escapeHtml(String(raw));
  });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shellHtml(parts: {
  preheader: string;
  heading: string;
  intro: string;
  outro: string;
  code: string | null;
}): string {
  // Inline styles because Gmail strips <style> blocks on mobile. Dark
  // background is deliberate — matches the app and photographs better in
  // marketing screenshots.
  const preheaderBlock = parts.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${parts.preheader}</div>`
    : '';
  const introBlock = parts.intro
    ? `<p style="font-size:15px;line-height:1.5;margin:0 0 20px 0;color:#b8b8c3;">${parts.intro}</p>`
    : '';
  const outroBlock = parts.outro
    ? `<p style="font-size:13px;line-height:1.5;margin:20px 0 0 0;color:#8a8a99;">${parts.outro}</p>`
    : '';
  const codeBlock = parts.code
    ? `<div style="font-size:34px;font-weight:700;letter-spacing:10px;text-align:center;background:#1e1e28;color:#fff;padding:18px;border-radius:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${parts.code}</div>`
    : '';

  return `<!doctype html>
<html><body style="margin:0;padding:24px;background:#0b0b0f;color:#e8e8e8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  ${preheaderBlock}
  <div style="max-width:480px;margin:0 auto;background:#15151c;border-radius:14px;padding:28px;">
    <h1 style="font-size:22px;margin:0 0 12px 0;">${parts.heading}</h1>
    ${introBlock}
    ${codeBlock}
    ${outroBlock}
  </div>
</body></html>`;
}

function shellText(parts: {
  heading: string;
  intro: string;
  outro: string;
  code: string | null;
}): string {
  const lines = [parts.heading, ''];
  if (parts.intro) lines.push(parts.intro, '');
  if (parts.code) lines.push(parts.code, '');
  if (parts.outro) lines.push(parts.outro);
  return lines.join('\n');
}
