import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { getVipSettings } from './settings'
import { vipDomainLive } from './live'
import { KIND_FIELDS, oneClickLink, type EmailPrefField } from './email-prefs'
import { NOTIFICATION_TYPES, notificationType, toggleKey, type NotificationType } from './notification-types'
import { renderNotificationEmail, type NotificationEmail } from './notification-emails'

/**
 * The clubhouse notification centre: ONE function (`notify`) delivers every
 * automated system notification, in-app and/or by email.
 *
 * For each (type, member, scope) it:
 *   1. checks the admin switch for the type and channel (/admin/vip/notifications);
 *   2. checks the member is someone the type is for (active member, account
 *      holder or admin);
 *   3. for a non-transactional email, checks the member's email group and the
 *      store-wide marketing opt-out;
 *   4. CLAIMS the delivery — INSERT … ON CONFLICT DO NOTHING on
 *      vip_notification_deliveries.key — before anything is written or sent,
 *      so a cron re-run, an overlapping run or a double click never delivers
 *      twice;
 *   5. sends (email held — claim released — until vitalityproject.vip
 *      resolves, like every clubhouse email) and records SENT / FAILED.
 *
 * Failures never throw to the caller: a notification must never fail the
 * action that caused it.
 */

export type Outcome =
  | 'sent'
  | 'duplicate'
  | 'disabled'
  | 'opted_out'
  | 'ineligible'
  | 'held'
  | 'failed'
  | 'unsupported'
  | 'dry_run'

export interface Toggles {
  email: boolean
  inApp: boolean
}

export interface NotifyCtx {
  toggles: Map<string, Toggles>
  replyTo: string
}

/** Admin switches for every type (missing row = the type's default). */
export async function getNotificationToggles(): Promise<Map<string, Toggles>> {
  const rows = await prisma.siteSetting.findMany({ where: { key: { startsWith: 'vip.notify.' } } })
  const map = new Map(rows.map((r) => [r.key, r.value]))
  const read = (k: string, def: boolean) => {
    const v = map.get(k)
    return v === undefined ? def : v === '1' || v === 'true'
  }
  return new Map(
    NOTIFICATION_TYPES.map((t) => [
      t.key,
      { email: t.email && read(toggleKey(t.key, 'email'), t.defaultEmail), inApp: t.inApp && read(toggleKey(t.key, 'inapp'), t.defaultInApp) },
    ]),
  )
}

export async function setNotificationToggle(key: string, channel: 'email' | 'inapp', on: boolean): Promise<void> {
  const t = notificationType(key)
  if ((channel === 'email' && !t.email) || (channel === 'inapp' && !t.inApp)) throw new Error('This notification has no such channel')
  const k = toggleKey(key, channel)
  await prisma.siteSetting.upsert({ where: { key: k }, update: { value: on ? '1' : '0' }, create: { key: k, value: on ? '1' : '0' } })
}

/** Is this type's email switched on? (existing flows in mailer/rewards/academy ask before sending.) */
export async function emailEnabled(key: string): Promise<boolean> {
  const t = notificationType(key)
  const row = await prisma.siteSetting.findUnique({ where: { key: toggleKey(key, 'email') } })
  return t.email && (row ? row.value === '1' || row.value === 'true' : t.defaultEmail)
}

export async function notifyContext(): Promise<NotifyCtx> {
  const [toggles, settings] = await Promise.all([getNotificationToggles(), getVipSettings()])
  return { toggles, replyTo: settings['vip.emailReplyTo'] }
}

// ─── Recipients ─────────────────────────────────────────────────────────────

export interface Recipient {
  id: string
  email: string
  name: string | null
  role: string
  tier: string
  status: string | null
  isMember: boolean
  suspended: boolean
  prefs: Record<EmailPrefField, boolean>
  marketingOff: boolean
}

const PREF_SELECT = Object.fromEntries(Object.values(KIND_FIELDS).map((f) => [f, true])) as Record<EmailPrefField, true>

export async function loadRecipient(userId: string): Promise<Recipient | null> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      membership: { select: { tier: true, status: true } },
      vipProfile: { select: { ...PREF_SELECT, suspendedAt: true } },
    },
  })
  if (!u) return null
  const comm = await prisma.communicationPreference.findUnique({ where: { userId }, select: { marketingEmail: true } })
  const prefs = Object.fromEntries(Object.values(KIND_FIELDS).map((f) => [f, u.vipProfile?.[f] !== false])) as Record<EmailPrefField, boolean>
  const tier = u.membership?.tier ?? 'NONE'
  const status = u.membership?.status ?? null
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    tier,
    status,
    isMember: u.role === 'ADMIN' || (status === 'ACTIVE' && tier !== 'NONE'),
    suspended: !!u.vipProfile?.suspendedAt,
    prefs,
    marketingOff: comm?.marketingEmail === false,
  }
}

function eligible(t: NotificationType, r: Recipient): boolean {
  if (t.audience === 'admin') return r.role === 'ADMIN'
  if (t.audience === 'member') return r.isMember
  return r.role === 'ADMIN' || r.status !== null
}

/** Active admins (team alerts). */
export async function adminIds(): Promise<string[]> {
  return (await prisma.user.findMany({ where: { role: 'ADMIN' }, select: { id: true } })).map((u) => u.id)
}

// ─── Exactly-once claims ────────────────────────────────────────────────────

export function deliveryKey(channel: 'email' | 'inapp', type: string, userId: string, scope: string): string {
  return `${channel}:${type}:${userId}:${scope}`.slice(0, 480)
}

async function claim(key: string, type: string, channel: 'EMAIL' | 'INAPP', userId: string): Promise<string | null> {
  const id = `nd_${crypto.randomUUID()}`
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    INSERT INTO vip_notification_deliveries (id, key, type, channel, "userId", status, "createdAt", "updatedAt")
    VALUES (${id}, ${key}, ${type}, ${channel}, ${userId}, 'PENDING', now(), now())
    ON CONFLICT (key) DO NOTHING
    RETURNING id`
  return rows[0]?.id ?? null
}

async function settle(id: string, status: 'SENT' | 'FAILED', detail?: string | null, subject?: string | null) {
  await prisma.vipNotificationDelivery.update({ where: { id }, data: { status, detail: detail ? detail.slice(0, 500) : null, subject: subject ?? null } })
}

// ─── "Since" watermark ──────────────────────────────────────────────────────

const SINCE_KEY = 'vip.notify.since'

/**
 * When the notification centre first ran. Sweeps never look further back, so
 * switching it on does not replay months of RSVPs, badges or redemptions.
 */
export async function notifySince(now = new Date()): Promise<Date> {
  const row = await prisma.siteSetting.findUnique({ where: { key: SINCE_KEY } })
  const d = row ? new Date(row.value) : null
  if (d && !Number.isNaN(d.getTime())) return d
  // Create-or-ignore, then read: two first runs at once (two events in the
  // same moment) both try to create the row. An upsert there raised P2002 in
  // the loser and its event notification was dropped; ON CONFLICT DO NOTHING
  // never throws, and both then read the one row that won.
  await prisma.$executeRaw`
    INSERT INTO site_settings (key, value, "updatedAt") VALUES (${SINCE_KEY}, ${now.toISOString()}, now())
    ON CONFLICT (key) DO NOTHING`
  const again = await prisma.siteSetting.findUniqueOrThrow({ where: { key: SINCE_KEY } })
  return new Date(again.value)
}

/** max(since, now − lookback). */
export async function sweepFloor(now: Date, lookbackMs: number): Promise<Date> {
  const since = await notifySince(now)
  const back = new Date(now.getTime() - lookbackMs)
  return since > back ? since : back
}

// ─── "Seen" watermarks for new-content sweeps ───────────────────────────────

/**
 * Which of `ids` are new since the last sweep of `kind`. The very first sweep
 * of a kind records everything as seen and reports nothing (no backfill).
 * Call markSeen() after notifying.
 */
export async function unseen(kind: string, ids: string[]): Promise<string[]> {
  if (!ids.length) {
    await ensureBaseline(kind, [])
    return []
  }
  if (await ensureBaseline(kind, ids)) return []
  const keys = ids.map((id) => `seen:${kind}:${id}`)
  const seen = new Set((await prisma.vipNotificationDelivery.findMany({ where: { key: { in: keys } }, select: { key: true } })).map((r) => r.key))
  return ids.filter((id) => !seen.has(`seen:${kind}:${id}`))
}

async function ensureBaseline(kind: string, ids: string[]): Promise<boolean> {
  const marker = `seen:${kind}:__baseline`
  const exists = await prisma.vipNotificationDelivery.findUnique({ where: { key: marker }, select: { id: true } })
  if (exists) return false
  await markSeen(kind, ids)
  await markSeen(kind, ['__baseline'])
  return true
}

export async function markSeen(kind: string, ids: string[]): Promise<void> {
  for (const id of ids) {
    await prisma.$executeRaw`
      INSERT INTO vip_notification_deliveries (id, key, type, channel, status, "createdAt", "updatedAt")
      VALUES (${`nd_${crypto.randomUUID()}`}, ${`seen:${kind}:${id}`}, ${kind}, 'SEEN', 'SEEN', now(), now())
      ON CONFLICT (key) DO NOTHING`
  }
}

// ─── notify ─────────────────────────────────────────────────────────────────

export interface NotifyArgs {
  type: string
  userId: string
  /** What makes this delivery unique for the member (an event id, a date, a milestone…). */
  scope: string
  inApp?: { title: string; body?: string | null; href?: string | null }
  email?: (r: Recipient) => NotificationEmail
  /** Send to this address instead of the account's (sign-in email changed → the old address). */
  emailTo?: string
  attachments?: Array<{ filename: string; content: string; contentType?: string }>
  ctx?: NotifyCtx
  dryRun?: boolean
  /** Pre-loaded recipient (fan-outs). */
  recipient?: Recipient | null
}

export interface NotifyResult {
  email: Outcome
  inApp: Outcome
}

export async function notify(a: NotifyArgs): Promise<NotifyResult> {
  try {
    return await deliver(a)
  } catch (err) {
    console.error(`[vip/notify] ${a.type} for ${a.userId} failed:`, err)
    return { email: 'failed', inApp: 'failed' }
  }
}

async function deliver(a: NotifyArgs): Promise<NotifyResult> {
  const t = notificationType(a.type)
  const ctx = a.ctx ?? (await notifyContext())
  const sw = ctx.toggles.get(t.key) ?? { email: t.defaultEmail, inApp: t.defaultInApp }
  const r = a.recipient !== undefined ? a.recipient : await loadRecipient(a.userId)
  const out: NotifyResult = { email: 'unsupported', inApp: 'unsupported' }
  if (!r || !eligible(t, r)) return { email: 'ineligible', inApp: 'ineligible' }

  // In-app
  if (t.inApp && a.inApp) {
    if (!sw.inApp) out.inApp = 'disabled'
    else if (a.dryRun) out.inApp = 'dry_run'
    else {
      const id = await claim(deliveryKey('inapp', t.key, r.id, a.scope), t.key, 'INAPP', r.id)
      if (!id) out.inApp = 'duplicate'
      else {
        await prisma.vipNotification.create({
          data: { userId: r.id, type: t.key, title: a.inApp.title.slice(0, 200), body: a.inApp.body?.slice(0, 600) ?? null, href: a.inApp.href ?? null },
        })
        await settle(id, 'SENT')
        out.inApp = 'sent'
      }
    }
  }

  // Email
  if (t.email && a.email) {
    if (!sw.email) out.email = 'disabled'
    else if (!t.transactional && t.pref && (!r.prefs[KIND_FIELDS[t.pref]] || (t.audience !== 'admin' && r.marketingOff))) out.email = 'opted_out'
    else if (a.dryRun) out.email = 'dry_run'
    else {
      const key = deliveryKey('email', t.key, r.id, a.scope)
      const id = await claim(key, t.key, 'EMAIL', r.id)
      if (!id) out.email = 'duplicate'
      else if (!(await vipDomainLive())) {
        // Held like every clubhouse email; released so a later sweep retries.
        await prisma.vipNotificationDelivery.delete({ where: { id } })
        out.email = 'held'
      } else {
        const content = a.email(r)
        const rendered = renderNotificationEmail({ userId: r.id, name: r.name, kind: t.transactional ? null : t.pref, content })
        const headers: Record<string, string> = {}
        if (!t.transactional && t.pref) {
          headers['List-Unsubscribe'] = `<${oneClickLink(r.id, t.pref)}>`
          headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click'
        }
        const res = await sendEmail({
          to: a.emailTo ?? r.email,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          replyTo: ctx.replyTo,
          headers,
          ...(a.attachments ? { attachments: a.attachments } : {}),
        }).catch((e: unknown) => ({ success: false as const, error: e instanceof Error ? e.message : 'send failed' }))
        await settle(id, res.success ? 'SENT' : 'FAILED', res.success ? null : res.error, rendered.subject)
        out.email = res.success ? 'sent' : 'failed'
      }
    }
  }
  return out
}

/** Tally helper for sweep reports. */
export function tally(into: Record<string, number>, type: string, r: NotifyResult) {
  for (const [ch, o] of [['email', r.email], ['inapp', r.inApp]] as const) {
    if (o === 'sent' || o === 'dry_run' || o === 'failed') {
      const k = `${type}.${ch}.${o}`
      into[k] = (into[k] ?? 0) + 1
    }
  }
}
