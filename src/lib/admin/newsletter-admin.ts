import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { toCsv } from '@/lib/csv'

/**
 * Newsletter list for the owner (/admin/newsletter). Signups come from the
 * footer form (POST /api/newsletter); the double opt-in link sets
 * `confirmed`, the unsubscribe link sets `unsubscribed`.
 *
 *   confirmed     confirmed && !unsubscribed — will receive mail
 *   pending       !confirmed && !unsubscribed — never clicked the confirm link
 *   unsubscribed  unsubscribed (whatever `confirmed` says)
 */
export const SUBSCRIBER_STATUSES = ['confirmed', 'pending', 'unsubscribed'] as const
export type SubscriberStatus = (typeof SUBSCRIBER_STATUSES)[number]

export function parseSubscriberStatus(raw: unknown): SubscriberStatus | null {
  return SUBSCRIBER_STATUSES.includes(raw as SubscriberStatus) ? (raw as SubscriberStatus) : null
}

export function subscriberStatus(s: { confirmed: boolean; unsubscribed: boolean }): SubscriberStatus {
  if (s.unsubscribed) return 'unsubscribed'
  return s.confirmed ? 'confirmed' : 'pending'
}

export function subscriberWhere(f: { q?: string | null; status?: SubscriberStatus | null }): Prisma.NewsletterSubscriberWhereInput {
  const where: Prisma.NewsletterSubscriberWhereInput = {}
  if (f.status === 'unsubscribed') where.unsubscribed = true
  else if (f.status === 'confirmed') Object.assign(where, { unsubscribed: false, confirmed: true })
  else if (f.status === 'pending') Object.assign(where, { unsubscribed: false, confirmed: false })
  const q = f.q?.trim()
  if (q) {
    where.OR = [
      { email: { contains: q, mode: 'insensitive' } },
      { name: { contains: q, mode: 'insensitive' } },
      { source: { contains: q, mode: 'insensitive' } },
    ]
  }
  return where
}

export async function subscriberCounts() {
  const [total, confirmed, pending, unsubscribed, last30] = await Promise.all([
    prisma.newsletterSubscriber.count(),
    prisma.newsletterSubscriber.count({ where: { confirmed: true, unsubscribed: false } }),
    prisma.newsletterSubscriber.count({ where: { confirmed: false, unsubscribed: false } }),
    prisma.newsletterSubscriber.count({ where: { unsubscribed: true } }),
    prisma.newsletterSubscriber.count({ where: { createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
  ])
  return { total, confirmed, pending, unsubscribed, last30 }
}

export const SUBSCRIBER_PAGE_SIZE = 100

export async function listSubscribers(f: { q?: string | null; status?: SubscriberStatus | null; page?: number }) {
  const where = subscriberWhere(f)
  const page = Math.max(1, f.page ?? 1)
  const [rows, matching] = await Promise.all([
    prisma.newsletterSubscriber.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: SUBSCRIBER_PAGE_SIZE,
      skip: (page - 1) * SUBSCRIBER_PAGE_SIZE,
      select: { id: true, email: true, name: true, source: true, confirmed: true, unsubscribed: true, tags: true, createdAt: true },
    }),
    prisma.newsletterSubscriber.count({ where }),
  ])
  return { rows, matching, page, pages: Math.max(1, Math.ceil(matching / SUBSCRIBER_PAGE_SIZE)) }
}

export const SUBSCRIBER_CSV_HEADERS = ['email', 'name', 'status', 'source', 'tags', 'subscribed_at']

export async function subscribersCsv(f: { q?: string | null; status?: SubscriberStatus | null }) {
  const rows = await prisma.newsletterSubscriber.findMany({ where: subscriberWhere(f), orderBy: { createdAt: 'desc' } })
  return toCsv(
    rows.map((r) => ({
      email: r.email,
      name: r.name ?? '',
      status: subscriberStatus(r),
      source: r.source ?? '',
      tags: r.tags.join('; '),
      subscribed_at: r.createdAt.toISOString(),
    })),
    SUBSCRIBER_CSV_HEADERS,
  )
}

/**
 * Admin unsubscribe / resubscribe. Resubscribing never marks the address
 * confirmed — a pending address stays pending until the person clicks their
 * own confirm link. Always audit-logged.
 */
export async function setSubscriberSubscribed(
  id: string,
  subscribed: boolean,
  admin: { id: string; email: string | null },
) {
  const existing = await prisma.newsletterSubscriber.findUnique({ where: { id } })
  if (!existing) return null
  const updated = await prisma.newsletterSubscriber.update({ where: { id }, data: { unsubscribed: !subscribed } })
  await logAudit({
    userId: admin.id,
    userEmail: admin.email,
    action: subscribed ? 'newsletter.resubscribe' : 'newsletter.unsubscribe',
    entityType: 'NewsletterSubscriber',
    entityId: id,
    metadata: { email: existing.email, from: subscriberStatus(existing), to: subscriberStatus(updated) },
  })
  return updated
}
