import type { NotificationType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import {
  defaultEnabled,
  getNotificationDef,
  toggleSettingKey,
  type NotificationDef,
  type NotificationKey,
  type NotifyChannel,
} from './catalog'
import { getSiteConfig, ownerAlertEmail } from '@/lib/site-settings'

/**
 * Store notification engine.
 *
 *   notifyEmail()  one email for one event, to anyone
 *   notifyAdmin()  one owner alert for one event: the admin bell and/or an
 *                  email to ADMIN_EMAIL
 *
 * Every call carries a dedupeKey naming the EVENT (an order id, a refund id,
 * "<orderId>:<status>"…). NotificationLog has a unique (key, dedupeKey), so a
 * retried request, a double click or a cron that runs twice can never send the
 * same notification twice. A FAILED send stays in the log with the provider's
 * error and is retried by the next trigger of the same event, at most
 * MAX_ATTEMPTS times; each failure also raises an "Email failed" bell alert.
 *
 * Nothing here throws. Callers may await it or fire-and-forget it; a broken
 * email provider or database must never break checkout, mark-paid or a cron.
 */

export type NotifyOutcome =
  | 'sent'
  | 'duplicate'
  | 'disabled'
  | 'opted_out'
  | 'no_recipient'
  | 'failed'

export interface NotifyResult {
  outcome: NotifyOutcome
  error?: string
}

export interface EmailContent {
  subject: string
  html: string
  text?: string
}

export const MAX_ATTEMPTS = 3
const INAPP_SUFFIX = '#inapp'

// ─── switches ────────────────────────────────────────────────────────────────

/** Is this notification channel switched on? (SiteSetting notify.<key>.<channel>) */
export async function isNotificationEnabled(key: NotificationKey | string, channel: NotifyChannel): Promise<boolean> {
  const def = getNotificationDef(key)
  if (!def) return false
  try {
    const row = await prisma.siteSetting.findUnique({ where: { key: toggleSettingKey(key, channel) } })
    if (!row) return defaultEnabled(def, channel)
    return row.value !== 'off'
  } catch (err) {
    console.error(`[notify] could not read switch for ${key}.${channel}; using default`, err)
    return defaultEnabled(def, channel)
  }
}

/** All switches at once, for the settings page. */
export async function getNotificationToggles(): Promise<Record<string, boolean>> {
  const { NOTIFICATIONS } = await import('./catalog')
  const rows = await prisma.siteSetting.findMany({ where: { key: { startsWith: 'notify.' } } })
  const stored = new Map(rows.map((r) => [r.key, r.value]))
  const out: Record<string, boolean> = {}
  for (const n of NOTIFICATIONS) {
    for (const ch of n.channels as readonly NotifyChannel[]) {
      const k = toggleSettingKey(n.key, ch)
      const v = stored.get(k)
      out[k] = v === undefined ? defaultEnabled(n as NotificationDef, ch) : v !== 'off'
    }
  }
  return out
}

// ─── customer marketing preferences ─────────────────────────────────────────

async function resolveUserId(to: string, userId?: string | null): Promise<string | null> {
  if (userId) return userId
  try {
    const u = await prisma.user.findUnique({ where: { email: to.toLowerCase() }, select: { id: true } })
    return u?.id ?? null
  } catch {
    return null
  }
}

/** Has this customer opted out of this marketing notification? */
async function optedOut(def: NotificationDef, userId: string | null): Promise<boolean> {
  if (def.kind !== 'marketing' || !userId) return false
  const prefs = await prisma.communicationPreference.findUnique({ where: { userId } })
  if (!prefs) return false
  if (!prefs.marketingEmail) return true
  return !!def.prefCategory && (prefs.emailOptOuts ?? []).includes(def.prefCategory)
}

// ─── the exactly-once claim ─────────────────────────────────────────────────

type Claim = { id: string; attempts: number } | null

/**
 * Claim (key, dedupeKey). Returns the log row to update, or null when this
 * event was already sent / is being sent / has used its retries.
 */
async function claim(key: string, dedupeKey: string, data: { channel: string; recipient: string; userId: string | null; subject: string | null }): Promise<Claim> {
  // INSERT … ON CONFLICT DO NOTHING: exactly one caller creates the row,
  // without relying on a unique-violation error.
  const created = await prisma.notificationLog.createMany({
    data: [{ key, dedupeKey, status: 'SENDING', attempts: 1, ...data }],
    skipDuplicates: true,
  })
  if (created.count === 1) {
    const row = await prisma.notificationLog.findUnique({
      where: { key_dedupeKey: { key, dedupeKey } },
      select: { id: true, attempts: true },
    })
    return row
  }
  // Already logged. Only a FAILED row with tries left may be re-claimed, and
  // the conditional update means two concurrent retries can't both win.
  const existing = await prisma.notificationLog.findUnique({ where: { key_dedupeKey: { key, dedupeKey } } })
  if (!existing || existing.status !== 'FAILED' || existing.attempts >= MAX_ATTEMPTS) return null
  const won = await prisma.notificationLog.updateMany({
    where: { id: existing.id, status: 'FAILED', attempts: existing.attempts },
    data: { status: 'SENDING', attempts: { increment: 1 }, recipient: data.recipient, subject: data.subject },
  })
  return won.count === 1 ? { id: existing.id, attempts: existing.attempts + 1 } : null
}

// ─── email ──────────────────────────────────────────────────────────────────

export interface NotifyEmailArgs {
  key: NotificationKey
  /** Names the event. Same key + dedupeKey = never sent twice. */
  dedupeKey: string
  to: string | null | undefined
  /** The rendered template, or a function that renders it (only called when the email will really be sent). */
  content: EmailContent | (() => EmailContent | Promise<EmailContent>)
  userId?: string | null
  replyTo?: string
  tags?: Array<{ name: string; value: string }>
}

export async function notifyEmail(args: NotifyEmailArgs): Promise<NotifyResult> {
  const { key, dedupeKey } = args
  try {
    const def = getNotificationDef(key)
    if (!def || !def.channels.includes('email')) {
      console.error(`[notify] unknown email notification ${key}`)
      return { outcome: 'disabled' }
    }
    const to = args.to?.trim()
    if (!to) return { outcome: 'no_recipient' }
    if (!(await isNotificationEnabled(key, 'email'))) return { outcome: 'disabled' }

    const userId = def.audience === 'admin' ? null : await resolveUserId(to, args.userId)
    if (await optedOut(def, userId)) return { outcome: 'opted_out' }

    // Fresh Settings values (site name, contact, address) for the template shell.
    await getSiteConfig().catch(() => undefined)
    const content = typeof args.content === 'function' ? await args.content() : args.content
    const row = await claim(key, dedupeKey, { channel: 'EMAIL', recipient: to, userId, subject: content.subject })
    if (!row) return { outcome: 'duplicate' }

    let result: Awaited<ReturnType<typeof sendEmail>>
    try {
      result = await sendEmail({
        to,
        subject: content.subject,
        html: content.html,
        text: content.text,
        replyTo: args.replyTo,
        tags: [...(args.tags ?? []), { name: 'notification', value: key.replace(/[^a-zA-Z0-9_-]/g, '_') }],
      })
    } catch (err) {
      result = { success: false, error: err instanceof Error ? err.message : String(err) }
    }

    if (result.success) {
      await prisma.notificationLog
        .update({ where: { id: row.id }, data: { status: 'SENT', error: null, providerId: result.id ?? null } })
        .catch((err) => console.error('[notify] could not mark sent', err))
      return { outcome: 'sent' }
    }

    console.error(`[notify] ${key} to ${to} failed (attempt ${row.attempts}/${MAX_ATTEMPTS}): ${result.error}`)
    await prisma.notificationLog
      .update({ where: { id: row.id }, data: { status: 'FAILED', error: result.error.slice(0, 2000) } })
      .catch((err) => console.error('[notify] could not mark failed', err))
    if (key !== 'admin.email_failed') {
      await notifyAdmin({
        key: 'admin.email_failed',
        dedupeKey: `${row.id}:${row.attempts}`,
        inapp: {
          type: 'EMAIL_FAILED',
          title: `Email failed: ${def.label} to ${to}`,
          body: `Attempt ${row.attempts} of ${MAX_ATTEMPTS}. ${result.error}`.slice(0, 1000),
          entityType: 'NotificationLog',
          entityId: row.id,
          link: '/admin/notifications/settings#log',
        },
      })
    }
    return { outcome: 'failed', error: result.error }
  } catch (err) {
    console.error(`[notify] ${key}/${dedupeKey} crashed:`, err)
    return { outcome: 'failed', error: err instanceof Error ? err.message : String(err) }
  }
}

// ─── owner alerts ───────────────────────────────────────────────────────────

export interface NotifyAdminArgs {
  key: NotificationKey
  dedupeKey: string
  inapp?: {
    type: NotificationType
    title: string
    body: string
    link?: string
    entityType?: string
    entityId?: string
  }
  email?: EmailContent | (() => EmailContent | Promise<EmailContent>) | null
  replyTo?: string
}

/** Where owner alert emails go: admin → Settings → Alerts & contacts, then ADMIN_EMAIL. */
export async function adminEmailAddress(): Promise<string | null> {
  return ownerAlertEmail()
}

export async function notifyAdmin(args: NotifyAdminArgs): Promise<{ inapp: NotifyOutcome; email: NotifyOutcome }> {
  const out: { inapp: NotifyOutcome; email: NotifyOutcome } = { inapp: 'disabled', email: 'disabled' }
  const def = getNotificationDef(args.key)
  if (!def) {
    console.error(`[notify] unknown admin notification ${args.key}`)
    return out
  }

  if (args.inapp && def.channels.includes('inapp')) {
    try {
      if (await isNotificationEnabled(args.key, 'inapp')) {
        const row = await claim(`${args.key}${INAPP_SUFFIX}`, args.dedupeKey, {
          channel: 'INAPP',
          recipient: 'admin',
          userId: null,
          subject: args.inapp.title,
        })
        if (!row) out.inapp = 'duplicate'
        else {
          try {
            await prisma.adminNotification.create({
              data: {
                type: args.inapp.type,
                title: args.inapp.title.slice(0, 300),
                body: args.inapp.body,
                link: args.inapp.link,
                entityType: args.inapp.entityType,
                entityId: args.inapp.entityId,
                readBy: [],
              },
            })
            await prisma.notificationLog.update({ where: { id: row.id }, data: { status: 'SENT' } })
            out.inapp = 'sent'
          } catch (err) {
            await prisma.notificationLog
              .update({ where: { id: row.id }, data: { status: 'FAILED', error: String(err).slice(0, 2000) } })
              .catch(() => {})
            throw err
          }
        }
      }
    } catch (err) {
      console.error(`[notify] in-app ${args.key}/${args.dedupeKey} failed:`, err)
      out.inapp = 'failed'
    }
  }

  if (args.email && def.channels.includes('email')) {
    const r = await notifyEmail({
      key: args.key,
      dedupeKey: args.dedupeKey,
      to: await adminEmailAddress(),
      content: args.email,
      replyTo: args.replyTo,
    })
    out.email = r.outcome
  }
  return out
}

/** Fire-and-forget helper: never rejects, never blocks the caller. */
export function later(work: () => Promise<unknown>): void {
  void (async () => {
    try {
      await work()
    } catch (err) {
      console.error('[notify] background notification failed:', err)
    }
  })()
}
