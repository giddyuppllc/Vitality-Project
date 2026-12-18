/**
 * One renderer for every notification-centre email, in the clubhouse layout
 * (lib/vip/emails.ts — same palette, header, footer and preference links).
 * Content is plain text; everything is escaped here.
 */
import { VIP_EMAIL_COLORS as C, emailParts, esc, type Rendered } from './emails'
import { vipBaseUrl, type EmailKind } from './email-prefs'

const { h1, p, small, button, panel, layout, textFooter } = emailParts

export interface NotificationEmail {
  subject: string
  preheader?: string
  heading: string
  paragraphs: string[]
  /** Label/value rows in a panel (When, Points, Tracking…). */
  rows?: Array<[string, string]>
  /** A short list (sessions, courses, entries) with optional links. */
  items?: Array<{ title: string; detail?: string; href?: string }>
  itemsTitle?: string
  cta?: { label: string; href: string }
  /** Secondary text links under the button. */
  links?: Array<{ label: string; href: string }>
  note?: string
  /** Research-use notice (shown whenever research-library entries appear). */
  disclaimer?: string
}

/** Clubhouse paths become absolute .vip links; absolute URLs pass through. */
export function abs(href: string): string {
  return /^https?:\/\//i.test(href) ? href : `${vipBaseUrl()}${href.startsWith('/') ? '' : '/'}${href}`
}

export function renderNotificationEmail(a: { userId: string; name: string | null; kind: EmailKind | null; content: NotificationEmail }): Rendered {
  const c = a.content
  const rows = c.rows?.length
    ? panel(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${c.rows
          .map(
            ([k, v]) =>
              `<tr><td style="padding:4px 12px 4px 0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:${C.muted};vertical-align:top;">${esc(k)}</td><td align="right" style="padding:4px 0;font-size:14px;color:#ffffff;font-weight:700;">${esc(v)}</td></tr>`,
          )
          .join('')}</table>`,
      )
    : ''
  const items = c.items?.length
    ? panel(
        `${c.itemsTitle ? `<div style="font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:${C.muted};margin-bottom:8px;">${esc(c.itemsTitle)}</div>` : ''}${c.items
          .map(
            (it, i) =>
              `<div style="${i ? `border-top:1px solid ${C.line};margin-top:10px;padding-top:10px;` : ''}">
                 <div style="font-size:14px;font-weight:700;color:#ffffff;">${it.href ? `<a href="${esc(abs(it.href))}" style="color:#ffffff;text-decoration:none;">${esc(it.title)}</a>` : esc(it.title)}</div>
                 ${it.detail ? `<div style="font-size:13px;line-height:1.55;color:${C.muted};">${esc(it.detail)}</div>` : ''}
               </div>`,
          )
          .join('')}`,
      )
    : ''
  const links = c.links?.length
    ? `<p style="margin:6px 0 14px;font-size:13px;">${c.links
        .map((l) => `<a href="${esc(abs(l.href))}" style="color:${C.accentSoft};text-decoration:underline;">${esc(l.label)}</a>`)
        .join(' &nbsp;·&nbsp; ')}</p>`
    : ''
  const disclaimer = c.disclaimer
    ? `<div style="margin:18px 0 0;padding:12px 14px;border:1px solid rgba(212,178,106,0.35);border-radius:12px;font-size:12px;line-height:1.6;color:${C.muted};">${esc(c.disclaimer)}</div>`
    : ''
  const html = layout(
    `${h1(esc(c.heading))}
     ${c.paragraphs.map((t) => p(esc(t))).join('')}
     ${rows}${items}
     ${c.cta ? button(c.cta.label, esc(abs(c.cta.href))) : ''}
     ${links}
     ${c.note ? small(esc(c.note)) : ''}
     ${disclaimer}`,
    { preheader: c.preheader ?? c.subject, userId: a.userId, kind: a.kind },
  )
  const text = [
    c.heading,
    '',
    ...c.paragraphs.flatMap((t) => [t, '']),
    ...(c.rows ?? []).map(([k, v]) => `${k}: ${v}`),
    ...(c.rows?.length ? [''] : []),
    ...(c.itemsTitle && c.items?.length ? [c.itemsTitle] : []),
    ...(c.items ?? []).map((it) => `• ${it.title}${it.detail ? ` — ${it.detail}` : ''}${it.href ? `\n  ${abs(it.href)}` : ''}`),
    ...(c.items?.length ? [''] : []),
    ...(c.cta ? [`${c.cta.label}: ${abs(c.cta.href)}`] : []),
    ...(c.links ?? []).map((l) => `${l.label}: ${abs(l.href)}`),
    ...(c.note ? ['', c.note] : []),
    ...(c.disclaimer ? ['', c.disclaimer] : []),
    textFooter(a.userId, a.kind),
  ].join('\n')
  return { subject: c.subject, html, text }
}
