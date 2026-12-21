import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { emailEnabled } from './notification-center'
import { getVipSettings } from './settings'
import { vipDomainLive } from './live'
import { vipBaseUrl } from './email-prefs'
import { emailParts, esc, VIP_EMAIL_COLORS as C } from './emails'
import { getOrCreateMemberCard } from './member-card'
import { referralLink } from './referrals'
import type { VipViewer } from './access'

/**
 * "Invite a friend" by email (Rewards → Invite a friend).
 *
 * A member types a friend's address; the friend gets ONE email with the
 * member's own invite link (lib/vip/referrals.ts — the referral award is paid
 * as before, when the friend's first membership invoice is paid).
 *
 * Guard rails:
 *   • the email type `referral.invite` starts OFF (/admin/vip/notifications);
 *     while it is off, or the .vip domain is not live, nothing is sent and the
 *     page offers the copy-link instead;
 *   • one invite per address per 30 days, from anyone (an advisory lock per
 *     address makes two members inviting the same person at once send one);
 *   • per member: the in-memory limiter (10 an hour) plus 10 per 24 hours here;
 *   • never to an address that already has an account, or that clicked
 *     "Don't send me invites" — the member sees the same answer either way,
 *     so the form never reveals who is already a customer;
 *   • the address itself is never stored, only its SHA-256.
 */

export const INVITE_TYPE = 'referral.invite'
export const INVITE_WINDOW_DAYS = 30
export const INVITES_PER_DAY = 10

const emailSchema = z.string().trim().toLowerCase().email().max(254)

export function normaliseInviteEmail(input: unknown): string | null {
  const r = emailSchema.safeParse(input)
  return r.success ? r.data : null
}

export function hashInviteEmail(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex')
}

function secret(): string {
  const s = process.env.NEXTAUTH_SECRET
  if (!s) throw new Error('NEXTAUTH_SECRET is not set')
  return s
}

export function signOptOut(hash: string): string {
  return createHmac('sha256', secret()).update(`vip-invite-optout:${hash}`).digest('base64url')
}

export function verifyOptOut(hash: string, token: string): boolean {
  if (!/^[0-9a-f]{64}$/.test(hash)) return false
  const a = Buffer.from(signOptOut(hash))
  const b = Buffer.from(String(token))
  return a.length === b.length && timingSafeEqual(a, b)
}

export function optOutLink(hash: string): string {
  return `${vipBaseUrl()}/invite-optout?${new URLSearchParams({ h: hash, t: signOptOut(hash) })}`
}

export function optOutPostUrl(hash: string): string {
  return `${vipBaseUrl()}/api/vip/invites/optout?${new URLSearchParams({ h: hash, t: signOptOut(hash) })}`
}

/** Can members send email invites right now? (type switched on and the domain live) */
export async function invitesAvailable(): Promise<boolean> {
  return (await emailEnabled(INVITE_TYPE)) && (await vipDomainLive())
}

export function inviteEmail(a: { senderName: string; link: string; optOut: string }) {
  const { h1, p, small, button, layout } = emailParts
  const name = a.senderName.trim().slice(0, 60) || 'A member'
  const subject = `${name} invited you to The Vitality Project Clubhouse`
  const footerHtml = `<p style="margin:0 0 8px;font-size:12px;line-height:1.6;color:${C.faint};">You’re getting this one email because ${esc(name)}, a Clubhouse member, entered your address. You have not been added to any list.</p>
  <p style="margin:0;font-size:12px;line-height:1.6;color:${C.faint};"><a href="${esc(a.optOut)}" style="color:${C.accentSoft};text-decoration:underline;">Don’t send me invites</a> · <a href="${vipBaseUrl()}/privacy" style="color:${C.accentSoft};text-decoration:underline;">Privacy</a></p>`
  const html = layout(
    `${h1(`${esc(name)} thinks you’d like the Clubhouse.`)}
     ${p('The Vitality Project Clubhouse is the members’ community of The Vitality Project: research topics and an academy, live sessions with the team, fitness programs and challenges, and member rewards.')}
     ${p(`Join with ${esc(name)}’s link below.`)}
     ${button('See membership', esc(a.link))}
     ${small('All products discussed in the Clubhouse are for research use only.')}`,
    { preheader: subject, userId: '', kind: null, footerHtml },
  )
  const text = [
    `${name} thinks you’d like the Clubhouse.`,
    '',
    'The Vitality Project Clubhouse is the members’ community of The Vitality Project: research topics and an academy, live sessions with the team, fitness programs and challenges, and member rewards.',
    '',
    `Join with ${name}’s link: ${a.link}`,
    '',
    'All products discussed in the Clubhouse are for research use only.',
    '',
    '—',
    `You’re getting this one email because ${name}, a Clubhouse member, entered your address. You have not been added to any list.`,
    `Don’t send me invites: ${a.optOut}`,
  ].join('\n')
  return { subject, html, text }
}

export type InviteResult =
  | { ok: true; message: string }
  | { ok: false; status: number; error: string; code?: string }

/** The one answer a member sees whether or not the email went out (no account enumeration). */
export const INVITE_DONE = 'Invite on its way. If they already have an account or asked not to get invites, we won’t email them.'

export async function sendInvite(viewer: VipViewer, rawEmail: unknown, now = new Date()): Promise<InviteResult> {
  const email = normaliseInviteEmail(rawEmail)
  if (!email) return { ok: false, status: 400, error: 'Enter a valid email address.' }
  if (email === viewer.email.trim().toLowerCase()) return { ok: false, status: 400, error: 'That’s your own address.' }
  if (!(await invitesAvailable())) {
    return { ok: false, status: 403, code: 'invites_off', error: 'Email invites are switched off right now. Copy your invite link and send it yourself.' }
  }
  const hash = hashInviteEmail(email)
  const since = new Date(now.getTime() - INVITE_WINDOW_DAYS * 86400e3)
  const dayAgo = new Date(now.getTime() - 86400e3)

  const decided = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`vip-invite:${hash}`}))`
    const [recent, sentToday, account, optedOut] = await Promise.all([
      tx.vipInvite.findFirst({ where: { emailHash: hash, status: { not: 'FAILED' }, createdAt: { gte: since } }, select: { id: true } }),
      tx.vipInvite.count({ where: { senderId: viewer.userId, status: { not: 'FAILED' }, createdAt: { gte: dayAgo } } }),
      tx.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } }),
      tx.vipInviteOptOut.findUnique({ where: { emailHash: hash }, select: { emailHash: true } }),
    ])
    if (recent) return { kind: 'recent' as const }
    if (sentToday >= INVITES_PER_DAY) return { kind: 'limit' as const }
    const skip = !!account || !!optedOut
    const row = await tx.vipInvite.create({ data: { senderId: viewer.userId, emailHash: hash, status: skip ? 'SKIPPED' : 'PENDING', createdAt: now } })
    return { kind: skip ? ('skip' as const) : ('send' as const), id: row.id }
  })
  if (decided.kind === 'recent') return { ok: false, status: 409, error: 'That address already got an invite in the last 30 days.' }
  if (decided.kind === 'limit') return { ok: false, status: 429, error: `You can send ${INVITES_PER_DAY} invites a day. Try again tomorrow.` }
  if (decided.kind === 'skip') return { ok: true, message: INVITE_DONE }

  const card = await getOrCreateMemberCard(viewer.userId)
  const content = inviteEmail({ senderName: viewer.displayName, link: referralLink(card.memberNumber), optOut: optOutLink(hash) })
  const settings = await getVipSettings()
  const res = await sendEmail({
    to: email,
    subject: content.subject,
    html: content.html,
    text: content.text,
    replyTo: settings['vip.emailReplyTo'],
    headers: { 'List-Unsubscribe': `<${optOutPostUrl(hash)}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  }).catch((e: unknown) => ({ success: false as const, error: e instanceof Error ? e.message : 'send failed' }))
  const status = res.success ? 'SENT' : 'FAILED'
  await prisma.vipInvite.update({ where: { id: decided.id }, data: { status } })
  // The admin delivery log (/admin/vip/notifications) lists it with every other clubhouse email.
  await prisma.vipNotificationDelivery
    .create({
      data: {
        key: `email:${INVITE_TYPE}:${viewer.userId}:${decided.id}`,
        type: INVITE_TYPE,
        channel: 'EMAIL',
        userId: viewer.userId,
        status,
        subject: content.subject,
        detail: res.success ? null : String('error' in res ? res.error : 'send failed').slice(0, 500),
      },
    })
    .catch((e) => console.error('[vip/invites] delivery log failed:', e))
  if (!res.success) return { ok: false, status: 502, error: 'The invite could not be sent. Try again in a few minutes.' }
  return { ok: true, message: INVITE_DONE }
}

/** "Don't send me invites" — idempotent. */
export async function optOutOfInvites(hash: string, token: string): Promise<boolean> {
  if (!verifyOptOut(hash, token)) return false
  await prisma.$executeRaw`
    INSERT INTO vip_invite_optouts ("emailHash", "createdAt") VALUES (${hash}, now())
    ON CONFLICT ("emailHash") DO NOTHING`
  return true
}

/** What the Rewards page shows about the member's own invites. */
export async function inviteSummary(userId: string, now = new Date()) {
  const [available, sent30] = await Promise.all([
    invitesAvailable(),
    prisma.vipInvite.count({ where: { senderId: userId, status: { in: ['SENT', 'SKIPPED'] }, createdAt: { gte: new Date(now.getTime() - INVITE_WINDOW_DAYS * 86400e3) } } }),
  ])
  return { available, sent30 }
}
