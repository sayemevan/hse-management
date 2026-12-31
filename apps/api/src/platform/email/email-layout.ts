import type { Language } from '@hse/shared';

export interface EmailContent {
  subject: string;
  heading: string;
  paragraphs: string[];
  /** US-072: lists of short sentences, each with its own link. */
  sections?: EmailSection[];
  action?: { label: string; url: string };
  /** Shown in a highlighted box, e.g. a rejection reason quoted as written. */
  quote?: string;
  footer: string;
  footerLink?: { label: string; url: string };
  /** Named in the sender line in front of the platform, e.g. a company (US-072 FR-7). */
  fromName?: string;
}

export interface EmailSection {
  title?: string;
  lines: { text: string; url: string }[];
  /** "and 7 more" */
  more?: string;
}

export interface RenderedEmail {
  fromName?: string;
  subject: string;
  html: string;
  text: string;
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Every value inserted into HTML goes through this (PLT-05 security test). */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

/**
 * Text as HTML. The app's sentences keep codes left to right with invisible characters that some
 * email programs show as boxes; here they become markup.
 */
function html(value: string): string {
  return escapeHtml(value)
    .replace(/\u2066([^\u2066-\u2069]*)\u2069/g, '<span dir="ltr">$1</span>')
    .replace(/\u2068([^\u2066-\u2069]*)\u2069/g, '<bdi>$1</bdi>')
    .replace(/[\u2066-\u2069]/g, '');
}

/**
 * The sender line: `Acme Construction (HSE Platform) <no-reply@…>`. A name can't end the quotes or
 * add an address.
 */
export function senderWithName(from: string, name: string | undefined): string {
  // Control characters, quotes, brackets and the like have no place in a display name.
  const clean = (name ?? '').replace(/[^\p{L}\p{M}\p{N} .&'-]/gu, ' ').replace(/\s+/g, ' ').trim();
  const match = /^\s*"?([^"<]*?)"?\s*<([^<>]+)>\s*$/.exec(from);
  if (!clean) return from;
  const platform = match?.[1] ? ` (${match[1]})` : '';
  return `"${clean.slice(0, 80)}${platform}" <${match?.[2] ?? from}>`;
}

/**
 * One consistent, simple layout for every email: HTML (with `lang` and `dir`, T-12) and a
 * plain-text alternative. Styles are inline because many email clients drop <style>.
 */
export function renderLayout(language: Language, content: EmailContent): RenderedEmail {
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const align = dir === 'rtl' ? 'right' : 'left';
  const font =
    language === 'ar'
      ? "'IBM Plex Sans Arabic', Tahoma, Arial, sans-serif"
      : "'IBM Plex Sans', Arial, sans-serif";

  const paragraphs = content.paragraphs
    .map((text) => `<p style="margin:0 0 16px;line-height:1.6">${html(text)}</p>`)
    .join('');
  const sections = (content.sections ?? [])
    .map(
      ({ title, lines, more }) =>
        `${title ? `<h2 style="margin:24px 0 8px;font-size:16px">${html(title)}</h2>` : ''}<ul style="margin:0 0 16px;padding:0;list-style:none">${lines
          .map(
            (line) =>
              `<li style="margin:0;padding:10px 0;border-bottom:1px solid #e5e7eb;line-height:1.5"><a href="${escapeHtml(line.url)}" style="color:#1d4ed8;text-decoration:none">${html(line.text)}</a></li>`,
          )
          .join('')}${more ? `<li style="padding:10px 0;color:#4b5563">${html(more)}</li>` : ''}</ul>`,
    )
    .join('');
  const quote = content.quote
    ? `<div dir="auto" style="margin:0 0 16px;padding:12px 16px;background:#fefce8;border-radius:8px;white-space:pre-wrap">${escapeHtml(content.quote)}</div>`
    : '';
  const action = content.action
    ? `<p style="margin:24px 0"><a href="${escapeHtml(content.action.url)}" style="display:inline-block;padding:12px 20px;background:#1d4ed8;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:600">${escapeHtml(content.action.label)}</a></p><p style="margin:0 0 16px;font-size:13px;color:#4b5563;word-break:break-all" dir="ltr">${escapeHtml(content.action.url)}</p>`
    : '';

  const page = `<!doctype html><html lang="${language}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(content.subject)}</title></head><body style="margin:0;padding:24px;background:#f3f4f6;font-family:${font};color:#030712;text-align:${align}"><div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px"><h1 style="margin:0 0 20px;font-size:20px">${escapeHtml(content.heading)}</h1>${paragraphs}${quote}${sections}${action}<p style="margin:24px 0 0;font-size:13px;color:#4b5563">${html(content.footer)}${content.footerLink ? ` <a href="${escapeHtml(content.footerLink.url)}" style="color:#1d4ed8">${escapeHtml(content.footerLink.label)}</a>` : ''}</p></div></body></html>`;

  const text = [
    content.heading,
    '',
    ...content.paragraphs.flatMap((paragraph) => [paragraph, '']),
    ...(content.quote ? [content.quote, ''] : []),
    ...(content.sections ?? []).flatMap(({ title, lines, more }) => [
      ...(title ? [title] : []),
      ...lines.flatMap((line) => [`- ${line.text}`, `  ${line.url}`]),
      ...(more ? [`  ${more}`] : []),
      '',
    ]),
    ...(content.action ? [`${content.action.label}: ${content.action.url}`, ''] : []),
    content.footer,
    ...(content.footerLink ? [`${content.footerLink.label}: ${content.footerLink.url}`] : []),
  ].join('\n');

  return {
    subject: content.subject,
    html: page,
    text,
    ...(content.fromName ? { fromName: content.fromName } : {}),
  };
}
